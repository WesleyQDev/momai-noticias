import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_FEED_XML_BYTES } from '../src/services/feed-parser'
import type { FeedSource } from '../src/services/types'

const dns = vi.hoisted(() => ({
  lookup: vi.fn(async (_host: string) => [{ address: '93.184.216.34', family: 4 }])
}))

vi.mock('node:dns/promises', () => ({ lookup: dns.lookup }))

const fetchMock = vi.fn()
let runtime: typeof import('../runtime')

function redirect(location: string): Response {
  return new Response(null, { status: 302, headers: { location } })
}

function html(body: string): Response {
  return new Response(body, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })
}

function feedSource(feed: string): FeedSource {
  return {
    id: 'custom-test',
    title: 'Custom',
    homepage: 'https://example.com',
    feed,
    language: 'pt-BR',
    topics: ['geral']
  }
}

beforeAll(async () => {
  vi.stubGlobal('fetch', fetchMock)
  runtime = await import('../runtime')
})

beforeEach(() => {
  fetchMock.mockReset()
  dns.lookup.mockReset()
  dns.lookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }])
})

afterEach(() => {
  vi.useRealTimers()
})

describe('runtime safe network fetching', () => {
  it('blocks private targets, credentials and DNS-resolved private hosts before fetch', async () => {
    for (const url of [
      'http://127.0.0.1:8050/feed',
      'http://localhost/feed',
      'http://[::1]/feed',
      'http://169.254.169.254/latest/meta-data',
      'http://100.64.0.1/feed',
      'http://printer.local/feed'
    ]) {
      const result = await runtime.discoverFeedUrl(url)
      expect(result.ok).toBe(false)
      expect(result.errorCode).toBe('private_url')
    }
    expect(fetchMock).not.toHaveBeenCalled()

    const credentials = await runtime.discoverFeedUrl('https://user:pass@example.com/')
    expect(credentials.ok).toBe(false)
    expect(credentials.errorCode).toBe('invalid_url')
    expect(fetchMock).not.toHaveBeenCalled()

    dns.lookup.mockImplementationOnce(async () => [{ address: '10.0.0.5', family: 4 }])
    const resolvedPrivate = await runtime.discoverFeedUrl('https://private-alias.example/')
    expect(resolvedPrivate.ok).toBe(false)
    expect(resolvedPrivate.errorCode).toBe('private_url')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('validates every redirect hop manually and blocks redirects to private hosts', async () => {
    fetchMock.mockResolvedValueOnce(redirect('http://127.0.0.1:8050/secret'))
    const result = await runtime.discoverFeedUrl('https://example.com/')
    expect(result.ok).toBe(false)
    expect(result.errorCode).toBe('private_url')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ redirect: 'manual' })

    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(redirect('https://user:pass@example.com/feed'))
    const credentialRedirect = await runtime.discoverFeedUrl('https://example.com/')
    expect(credentialRedirect.ok).toBe(false)
    expect(credentialRedirect.errorCode).toBe('invalid_url')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('stops after the redirect hop limit', async () => {
    let calls = 0
    fetchMock.mockImplementation(async () => {
      calls++
      return redirect(`https://example.com/hop-${calls}`)
    })
    const result = await runtime.discoverFeedUrl('https://example.com/')
    expect(result.ok).toBe(false)
    expect(result.errorCode).toBe('discovery_failed')
    expect(calls).toBe(6)
  })

  it('follows a valid redirect and revalidates extracted feed URLs', async () => {
    fetchMock
      .mockResolvedValueOnce(redirect('https://news.example.com/home'))
      .mockResolvedValueOnce(
        html(`
          <link rel="alternate" type="application/rss+xml" title="Feed privado" href="https://private-feed.example/rss.xml">
          <link rel="alternate" type="application/rss+xml" title="Feed público" href="/rss.xml">
        `)
      )
    dns.lookup.mockImplementation(async (host: string) =>
      host === 'private-feed.example'
        ? [{ address: '192.168.1.20', family: 4 }]
        : [{ address: '93.184.216.34', family: 4 }]
    )

    const result = await runtime.discoverFeedUrl('https://news.example.com/start')
    expect(result).toEqual({
      ok: true,
      feeds: [{ url: 'https://news.example.com/rss.xml', title: 'Feed público' }]
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('keeps the timeout active while consuming a slow response body', async () => {
    vi.useFakeTimers()
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
      const signal = init?.signal as AbortSignal
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          signal.addEventListener(
            'abort',
            () => controller.error(new DOMException('Aborted', 'AbortError')),
            { once: true }
          )
        }
      })
      return new Response(stream, {
        status: 200,
        headers: { 'content-type': 'text/html' }
      })
    })

    const promise = runtime.discoverFeedUrl('https://slow-body.example/')
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(8100)
    const result = await promise
    expect(result.ok).toBe(false)
    expect(result.errorCode).toBe('discovery_timeout')
  })
})

describe('fetchSingleFeed safety and limits', () => {
  it('blocks private feed URLs and redirects to private hosts', async () => {
    const privateFeed = await runtime.fetchSingleFeed(feedSource('http://127.0.0.1:8050/feed'))
    expect(privateFeed).toEqual([])
    expect(fetchMock).not.toHaveBeenCalled()

    fetchMock.mockResolvedValueOnce(redirect('http://10.0.0.1/feed'))
    const redirected = await runtime.fetchSingleFeed(feedSource('https://example.com/feed'))
    expect(redirected).toEqual([])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ redirect: 'manual' })
  })

  it('follows a safe redirect and parses the feed', async () => {
    const rss = `<?xml version="1.0"?><rss version="2.0"><channel><title>Fonte</title>
      <item><title>Notícia segura</title><link>https://example.com/noticia</link><guid>safe-1</guid></item>
    </channel></rss>`
    fetchMock
      .mockResolvedValueOnce(redirect('https://feeds.example.com/rss.xml'))
      .mockResolvedValueOnce(
        new Response(rss, { status: 200, headers: { 'content-type': 'application/rss+xml' } })
      )

    const articles = await runtime.fetchSingleFeed(feedSource('https://example.com/feed.xml'))
    expect(articles).toHaveLength(1)
    expect(articles[0].title).toBe('Notícia segura')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('treats HTTP 304 Not Modified as a cached feed instead of a broken redirect', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      fetchMock.mockResolvedValueOnce(
        new Response(null, { status: 304, headers: { etag: '"feed-v1"' } })
      )

      const articles = await runtime.fetchSingleFeed(feedSource('https://example.com/cached.xml'))
      expect(articles).toEqual([])
      expect(errorSpy).not.toHaveBeenCalledWith(
        expect.stringContaining('Failed to fetch feed'),
        expect.anything()
      )
    } finally {
      errorSpy.mockRestore()
    }
  })

  it('rejects feeds larger than the byte limit', async () => {
    const oversized = new Uint8Array(MAX_FEED_XML_BYTES + 1)
    oversized.fill(0x61)
    fetchMock.mockResolvedValueOnce(new Response(oversized, { status: 200 }))
    const articles = await runtime.fetchSingleFeed(feedSource('https://example.com/huge.xml'))
    expect(articles).toEqual([])
  })
})

describe('fetchOgImage hardening', () => {
  it('drops non-web OG image values instead of falling back to raw data', async () => {
    fetchMock.mockResolvedValueOnce(html('<meta property="og:image" content="javascript:alert(1)">'))
    expect(await runtime.fetchOgImage('https://example.com/og-js')).toBeUndefined()

    fetchMock.mockResolvedValueOnce(html('<meta property="og:image" content="data:image/png;base64,AAAA">'))
    expect(await runtime.fetchOgImage('https://example.com/og-data')).toBeUndefined()
  })

  it('resolves relative and protocol-relative OG images against the final URL', async () => {
    fetchMock
      .mockResolvedValueOnce(redirect('https://site.example.com/article/1'))
      .mockResolvedValueOnce(html('<meta property="og:image" content="//cdn.example.com/foto.jpg">'))
    expect(await runtime.fetchOgImage('https://example.com/og-relative-redirect')).toBe(
      'https://cdn.example.com/foto.jpg'
    )

    fetchMock.mockResolvedValueOnce(html('<meta property="og:image" content="/img/foto.jpg">'))
    expect(await runtime.fetchOgImage('https://example.com/og-relative')).toBe(
      'https://example.com/img/foto.jpg'
    )
  })

  it('rejects private OG image targets and redirects to private hosts', async () => {
    fetchMock.mockResolvedValueOnce(html('<meta property="og:image" content="http://127.0.0.1/foto.jpg">'))
    expect(await runtime.fetchOgImage('https://example.com/og-private-image')).toBeUndefined()

    fetchMock.mockResolvedValueOnce(redirect('http://192.168.0.5/page'))
    expect(await runtime.fetchOgImage('https://example.com/og-private-redirect')).toBeUndefined()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe('readLimitedText', () => {
  it('truncates streamed and fallback responses at the byte limit', async () => {
    const streamed = new Response('abcdef', { status: 200 })
    expect(await runtime.readLimitedText(streamed, 3)).toBe('abc')

    const fallback = { text: async () => 'abcdef' } as unknown as Response
    expect(await runtime.readLimitedText(fallback, 4)).toBe('abcd')
  })

  it('does not keep reading a body after the limit is reached', async () => {
    let pulls = 0
    let canceled = false
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls++
        controller.enqueue(new TextEncoder().encode('x'.repeat(16)))
        if (pulls > 50) controller.close()
      },
      cancel() {
        canceled = true
      }
    })
    const response = new Response(stream, { status: 200 })
    expect(await runtime.readLimitedText(response, 10)).toBe('xxxxxxxxxx')
    expect(canceled).toBe(true)
    expect(pulls).toBeLessThan(10)
  })
})
