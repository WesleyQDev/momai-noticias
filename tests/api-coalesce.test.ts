import { describe, expect, it, vi, beforeEach } from 'vitest'

const postMock = vi.fn()

vi.mock('momai:sdk', () => ({
  default: {
    api: {
      post: (...args: any[]) => postMock(...args)
    }
  }
}))

import { newsApi, executeCommand } from '../src/services/api'

describe('newsApi read command coalescing', () => {
  beforeEach(() => {
    postMock.mockReset()
  })

  it('coalesces concurrent listSavedArticles calls into a single in-flight request', async () => {
    let resolveFn!: (value: any) => void
    postMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFn = resolve
        })
    )

    const p1 = newsApi.listSavedArticles()
    const p2 = newsApi.listSavedArticles()
    const p3 = newsApi.listSavedArticles()

    expect(postMock).toHaveBeenCalledTimes(1)

    resolveFn({ data: { ok: true, articles: [{ id: 'a1' }], total: 1 } })
    const [r1, r2, r3] = await Promise.all([p1, p2, p3])

    expect(r1).toEqual({ ok: true, articles: [{ id: 'a1' }], total: 1 })
    expect(r2).toEqual(r1)
    expect(r3).toEqual(r1)

    // After settlement, a subsequent call issues a fresh request.
    postMock.mockResolvedValueOnce({ data: { ok: true, articles: [], total: 0 } })
    const r4 = await newsApi.listSavedArticles()
    expect(postMock).toHaveBeenCalledTimes(2)
    expect(r4).toEqual({ ok: true, articles: [], total: 0 })
  })

  it('does not coalesce write commands like saveArticle', async () => {
    postMock.mockResolvedValue({ data: { ok: true, saved: true } })

    await Promise.all([newsApi.saveArticle('a1'), newsApi.saveArticle('a1')])
    expect(postMock).toHaveBeenCalledTimes(2)
  })

  it('uses a deep canonical key regardless of nested property order', async () => {
    let resolveFn!: (value: any) => void
    postMock.mockImplementationOnce(() => new Promise((resolve) => {
      resolveFn = resolve
    }))
    const p1 = executeCommand('list_sources', { filter: { b: 1, a: { y: 2, x: 1 } } })
    const p2 = executeCommand('list_sources', { filter: { a: { x: 1, y: 2 }, b: 1 } })

    expect(postMock).toHaveBeenCalledTimes(1)
    resolveFn({ data: { ok: true, sources: [] } })
    await Promise.all([p1, p2])
    expect(postMock).toHaveBeenCalledTimes(1)
  })

  it('returns isolated clones to each coalesced caller and passes an abort signal', async () => {
    let resolveFn!: (value: any) => void
    postMock.mockImplementationOnce(() => new Promise((resolve) => {
      resolveFn = resolve
    }))
    const p1 = newsApi.listSavedArticles()
    const p2 = newsApi.listSavedArticles()
    expect(postMock).toHaveBeenCalledTimes(1)
    expect(postMock.mock.calls[0][2]).toEqual({ signal: expect.anything() })

    resolveFn({ data: { ok: true, articles: [{ id: 'a1', nested: { value: 1 } }], total: 1 } })
    const [r1, r2] = await Promise.all([p1, p2]) as any[]
    expect(r1).toEqual(r2)
    expect(r1).not.toBe(r2)
    expect(r1.articles).not.toBe(r2.articles)
    r1.articles[0].nested.value = 99
    expect(r2.articles[0].nested.value).toBe(1)
  })

  it('aborts and resolves with a timeout error when the host request hangs', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let signal: AbortSignal | undefined
    postMock.mockImplementationOnce((_url: string, _data: any, config: any) => {
      signal = config?.signal
      return new Promise(() => {})
    })
    const result = await executeCommand('list_saved_articles', {}, 15)
    expect(result).toMatchObject({ ok: false, error: 'Request timed out' })
    expect(signal?.aborted).toBe(true)
  })
})

