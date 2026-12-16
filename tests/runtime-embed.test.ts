import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const fetchMock = vi.fn()

function response(status = 200, headers: Record<string, string> = {}): Response {
  return new Response(null, { status, headers })
}

let runtime: any
const originalProcessSend = process.send

beforeAll(async () => {
  // The worker uses process.send for host storage IPC; in the test runner that
  // channel belongs to vitest, so emulate the host over the same protocol.
  ;(process as any).send = (msg: any) => {
    if (msg?.type === 'storage-request' && typeof runtime?.handleStorageResponse === 'function') {
      const [area, method] = String(msg.method).split('.')
      let value: any = null
      if (area === 'storage') value = method === 'get' ? null : undefined
      else if (area === 'collections') value = method === 'list' || method === 'count' ? [] : undefined
      runtime.handleStorageResponse({
        type: 'storage-response',
        requestId: msg.requestId,
        result: { ok: true, value: method === 'count' ? 0 : value }
      })
    }
    return true
  }
  vi.stubGlobal('fetch', fetchMock)
  runtime = await import('../runtime')
})

afterAll(() => {
  vi.unstubAllGlobals()
  ;(process as any).send = originalProcessSend
})

beforeEach(() => {
  fetchMock.mockReset()
})

describe('check_article_embed runtime policy', () => {
  it('blocks private and invalid URLs without fetching', async () => {
    const privateRes = await runtime.executeTool('check_article_embed', {
      url: 'http://127.0.0.1/internal'
    })
    expect(privateRes).toMatchObject({ ok: true, embeddable: false, reason: 'private_network' })
    expect(fetchMock).not.toHaveBeenCalled()

    const credentialsRes = await runtime.executeTool('check_article_embed', {
      url: 'https://user:pass@example.com/story'
    })
    expect(credentialsRes).toMatchObject({ ok: true, embeddable: false, reason: 'invalid_url' })
    expect(fetchMock).not.toHaveBeenCalled()

    const schemeRes = await runtime.executeTool('check_article_embed', {
      url: 'javascript:alert(1)'
    })
    expect(schemeRes).toMatchObject({ ok: true, embeddable: false, reason: 'invalid_url' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('allows embedding when the response has no blocking headers and caches the result', async () => {
    fetchMock.mockResolvedValue(response(200))

    const first = await runtime.executeTool('check_article_embed', {
      url: 'https://allowed.example.com/story'
    })
    expect(first).toEqual({ ok: true, embeddable: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toBe('https://allowed.example.com/story')
    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      method: 'HEAD',
      redirect: 'manual'
    })

    const second = await runtime.executeTool('check_article_embed', {
      url: 'https://allowed.example.com/story'
    })
    expect(second).toEqual({ ok: true, embeddable: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('blocks X-Frame-Options deny and CSP frame-ancestors policies', async () => {
    fetchMock.mockResolvedValueOnce(response(200, { 'x-frame-options': 'DENY' }))
    const xfo = await runtime.executeTool('check_article_embed', {
      url: 'https://xfo.example.com/story'
    })
    expect(xfo.ok).toBe(true)
    expect(xfo.embeddable).toBe(false)
    expect(xfo.reason).toContain('x-frame-options')

    fetchMock.mockResolvedValueOnce(
      response(200, { 'content-security-policy': "default-src 'self'; frame-ancestors 'none'" })
    )
    const csp = await runtime.executeTool('check_article_embed', {
      url: 'https://csp.example.com/story'
    })
    expect(csp.ok).toBe(true)
    expect(csp.embeddable).toBe(false)
    expect(csp.reason).toContain('frame-ancestors')
  })

  it('falls back to GET when HEAD is not allowed', async () => {
    fetchMock.mockResolvedValueOnce(response(405)).mockResolvedValueOnce(response(200))

    const res = await runtime.executeTool('check_article_embed', {
      url: 'https://no-head.example.com/story'
    })
    expect(res).toEqual({ ok: true, embeddable: true })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'HEAD' })
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: 'GET' })
  })

  it('follows public redirects but blocks redirects to private hosts', async () => {
    fetchMock
      .mockResolvedValueOnce(response(302, { location: '/final' }))
      .mockResolvedValueOnce(response(200))
    const allowed = await runtime.executeTool('check_article_embed', {
      url: 'https://redirect.example.com/start'
    })
    expect(allowed).toEqual({ ok: true, embeddable: true })
    expect(fetchMock.mock.calls[1][0]).toBe('https://redirect.example.com/final')

    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(
      response(302, { location: 'http://169.254.169.254/latest/meta-data/' })
    )
    const blocked = await runtime.executeTool('check_article_embed', {
      url: 'https://redirect-private.example.com/start'
    })
    expect(blocked).toMatchObject({ ok: true, embeddable: false, reason: 'private_network' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('treats network errors, HTTP failures and timeouts as blocked', async () => {
    fetchMock.mockRejectedValueOnce(new Error('network down'))
    const networkError = await runtime.executeTool('check_article_embed', {
      url: 'https://down.example.com/story'
    })
    expect(networkError).toMatchObject({ ok: true, embeddable: false, reason: 'unreachable' })

    fetchMock.mockResolvedValueOnce(response(404))
    const httpError = await runtime.executeTool('check_article_embed', {
      url: 'https://missing.example.com/story'
    })
    expect(httpError).toMatchObject({ ok: true, embeddable: false, reason: 'http_404' })

    vi.useFakeTimers()
    try {
      fetchMock.mockImplementationOnce((_url: string, init: RequestInit) => {
        return new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new Error('aborted')))
        })
      })
      const pending = runtime.executeTool('check_article_embed', {
        url: 'https://timeout.example.com/story'
      })
      await vi.advanceTimersByTimeAsync(8000)
      const timeout = await pending
      expect(timeout).toMatchObject({ ok: true, embeddable: false, reason: 'timeout' })
    } finally {
      vi.useRealTimers()
    }
  })
})
