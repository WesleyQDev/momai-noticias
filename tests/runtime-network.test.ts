// Network-facing worker integration tests. Every scenario stubs fetch so the
// runtime exercises real status/URL handling without touching the network.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NewsArticle } from '../src/services/types'
import { createRuntimeTestHost, makeProfile, type RuntimeTestHost } from './helpers/runtime-harness'

function article(overrides: Partial<NewsArticle> = {}): NewsArticle {
  return {
    id: 'art-1',
    title: 'Nova tecnologia de chips chega ao mercado',
    url: 'https://example.com/art-1',
    summary: 'Resumo da notícia sobre chips',
    image: 'https://example.com/art-1.jpg',
    publishedAt: Date.now(),
    categories: [],
    canonicalTopics: ['tecnologia'],
    sourceId: 'tecnoblog',
    sourceName: 'Tecnoblog',
    language: 'pt-BR',
    ...overrides
  }
}

const RSS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Feed de Teste</title>
    <item>
      <title>Nova matéria sobre tecnologia</title>
      <link>https://feed.example/post-1</link>
      <description>Resumo da matéria de teste</description>
      <pubDate>Wed, 16 Dec 2026 12:00:00 GMT</pubDate>
      <guid>https://feed.example/post-1</guid>
    </item>
  </channel>
</rss>`

const DISCOVERY_HTML = `<!DOCTYPE html>
<html>
  <head>
    <title>Meu Blog</title>
    <link rel="alternate" type="application/rss+xml" title="Meu Blog RSS" href="/feed.xml">
  </head>
  <body>Olá</body>
</html>`

function customSource(overrides: Record<string, any> = {}) {
  return {
    id: 'custom-feed',
    title: 'Custom Feed',
    homepage: 'https://feed.example',
    feed: 'https://feed.example/rss.xml',
    language: 'xx',
    topics: ['geral'],
    isCustom: true,
    enabled: true,
    ...overrides
  }
}

let host: RuntimeTestHost
let runtime: any

beforeEach(async () => {
  vi.useRealTimers()
  vi.resetModules()
  host = createRuntimeTestHost()
  host.install()
  host.setStorage('news_user_profile', makeProfile())
  runtime = await import('../runtime')
  host.runtime = runtime
})

afterEach(() => {
  vi.useRealTimers()
  host.restore()
})

describe('discover_feed', () => {
  it('discovers a feed from an HTML alternate link', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(DISCOVERY_HTML, { status: 200, headers: { 'content-type': 'text/html' } })
    )
    vi.stubGlobal('fetch', fetchMock)

    const res = await runtime.executeTool('discover_feed', { url: 'https://myblog.example' })

    expect(res.ok).toBe(true)
    expect(res.feeds).toEqual([{ url: 'https://myblog.example/feed.xml', title: 'Meu Blog RSS' }])
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('accepts a direct XML/RSS URL without probing alternate paths', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(RSS_XML, { status: 200, headers: { 'content-type': 'application/rss+xml' } })
    )
    vi.stubGlobal('fetch', fetchMock)

    const res = await runtime.executeTool('discover_feed', { url: 'https://myblog.example/feed.xml' })

    expect(res.ok).toBe(true)
    expect(res.feeds?.[0]?.url).toBe('https://myblog.example/feed.xml')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('blocks private network targets before fetching', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const res = await runtime.executeTool('discover_feed', { url: 'http://127.0.0.1:8050/feed' })

    expect(res.ok).toBe(false)
    expect(res.errorCode).toBe('private_url')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('never treats a redirect to a private address as a discovered feed', async () => {
    const fetchMock = vi.fn(async () => Response.redirect('http://127.0.0.1/secret', 302))
    vi.stubGlobal('fetch', fetchMock)

    const res = await runtime.executeTool('discover_feed', { url: 'https://redirect.example' })

    expect(res.ok).toBe(false)
    expect(res.feeds).toBeUndefined()
  })

  it('fails gracefully when the request is aborted by the discovery timeout', async () => {
    vi.useFakeTimers()
    const fetchMock = vi.fn(
      (_url: any, init?: any) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'))
          })
        })
    )
    vi.stubGlobal('fetch', fetchMock)

    const pending = runtime.executeTool('discover_feed', { url: 'https://slow.example' })
    await vi.advanceTimersByTimeAsync(10)
    expect(fetchMock).toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(8000)
    const res = await pending

    expect(res.ok).toBe(false)
    expect(res.errorCode).toBe('discovery_failed')
  })

  it('returns feed_not_found after probing common paths without a feed', async () => {
    const fetchMock = vi.fn(async (input: any) => {
      const url = String(input)
      if (url === 'https://empty.example') {
        return new Response('<html><head><title>Sem feed</title></head></html>', {
          status: 200,
          headers: { 'content-type': 'text/html' }
        })
      }
      return new Response('not found', { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const res = await runtime.executeTool('discover_feed', { url: 'https://empty.example' })

    expect(res.ok).toBe(false)
    expect(res.errorCode).toBe('feed_not_found')
    expect(fetchMock.mock.calls.length).toBeGreaterThan(1)
  })
})

describe('add_custom_source', () => {
  it('discovers, saves, follows and performs the initial feed fetch', async () => {
    const fetchMock = vi.fn(async (input: any) => {
      const url = String(input)
      if (url === 'https://myblog.example') {
        return new Response(DISCOVERY_HTML, { status: 200, headers: { 'content-type': 'text/html' } })
      }
      if (url === 'https://myblog.example/feed.xml') {
        return new Response(RSS_XML, {
          status: 200,
          headers: { 'content-type': 'application/rss+xml', etag: '"v1"' }
        })
      }
      throw new Error(`unexpected fetch ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    const res = await runtime.executeTool('add_custom_source', {
      url: 'https://myblog.example',
      title: 'Meu Blog',
      language: 'pt-BR'
    })

    expect(res.ok).toBe(true)
    expect(res.fetchedCount).toBe(1)
    expect(res.source).toMatchObject({
      title: 'Meu Blog',
      homepage: 'https://myblog.example',
      feed: 'https://myblog.example/feed.xml',
      language: 'pt-BR',
      isCustom: true
    })

    const storedProfile = host.getStorage('news_user_profile')
    expect(storedProfile.followedSources).toContain(res.source.id)
    expect(storedProfile.customSources.map((s: any) => s.id)).toEqual([res.source.id])
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('re-follows an existing custom source instead of duplicating it', async () => {
    const existing = customSource({
      id: 'custom-existing',
      title: 'Já Cadastrada',
      homepage: 'https://existing.example',
      feed: 'https://existing.example/feed.xml',
      language: 'pt-BR'
    })
    host.setStorage(
      'news_user_profile',
      makeProfile({ languages: ['pt-BR'], customSources: [existing as any], followedSources: [] })
    )

    const fetchMock = vi.fn(async (input: any) => {
      const url = String(input)
      if (url === 'https://existing.example') {
        return new Response(
          '<html><head><link rel="alternate" type="application/rss+xml" href="https://existing.example/feed.xml"></head></html>',
          { status: 200, headers: { 'content-type': 'text/html' } }
        )
      }
      throw new Error(`unexpected fetch ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    const res = await runtime.executeTool('add_custom_source', { url: 'https://existing.example' })

    expect(res.ok).toBe(true)
    expect(res.source.id).toBe('custom-existing')
    const storedProfile = host.getStorage('news_user_profile')
    expect(storedProfile.customSources).toHaveLength(1)
    expect(storedProfile.followedSources).toContain('custom-existing')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('rejects private URLs and empty input', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const privateRes = await runtime.executeTool('add_custom_source', {
      url: 'http://192.168.0.10/feed'
    })
    expect(privateRes.ok).toBe(false)
    expect(privateRes.errorCode).toBe('private_url')
    expect(fetchMock).not.toHaveBeenCalled()

    const emptyRes = await runtime.executeTool('add_custom_source', { url: '   ' })
    expect(emptyRes.ok).toBe(false)
  })
})

describe('refresh_feeds networking scenarios', () => {
  beforeEach(() => {
    host.setStorage(
      'news_user_profile',
      makeProfile({
        languages: ['xx'],
        customSources: [customSource() as any],
        followedSources: ['custom-feed']
      })
    )
  })

  it('fetches a feed, persists its articles and handles a 304 on the next sync', async () => {
    let call = 0
    const fetchMock = vi.fn(async (_input: any, _init?: any) => {
      call += 1
      if (call === 1) {
        return new Response(RSS_XML, {
          status: 200,
          headers: {
            'content-type': 'application/rss+xml',
            etag: '"etag-1"',
            'last-modified': 'Wed, 16 Dec 2026 12:00:00 GMT'
          }
        })
      }
      return new Response(null, { status: 304 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const first = await runtime.executeTool('refresh_feeds')
    expect(first.ok).toBe(true)
    expect(first.totalArticles).toBe(1)
    expect(host.tableSize('feed_cache')).toBe(1)
    expect(host.getStorage('news_user_profile').lastSyncAt).toBeGreaterThan(0)

    const second = await runtime.executeTool('refresh_feeds')
    expect(second.ok).toBe(true)
    expect(second.totalArticles).toBe(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const secondInit = fetchMock.mock.calls[1][1] as any
    expect(secondInit.headers['If-None-Match']).toBe('"etag-1"')
    expect(secondInit.headers['If-Modified-Since']).toBe('Wed, 16 Dec 2026 12:00:00 GMT')
  })

  it('handles 429 responses without throwing or persisting partial data', async () => {
    const fetchMock = vi.fn(async () => new Response('rate limited', { status: 429 }))
    vi.stubGlobal('fetch', fetchMock)

    const res = await runtime.executeTool('refresh_feeds')

    expect(res.ok).toBe(true)
    expect(res.totalArticles).toBe(0)
    expect(host.tableSize('feed_cache')).toBe(0)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('aborts a stalled feed fetch when the timeout fires', async () => {
    vi.useFakeTimers()
    const fetchMock = vi.fn(
      (_url: any, init?: any) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'))
          })
        })
    )
    vi.stubGlobal('fetch', fetchMock)

    const pending = runtime.executeTool('refresh_feeds')
    await vi.advanceTimersByTimeAsync(10)
    expect(fetchMock).toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(15000)
    const res = await pending

    expect(res.ok).toBe(true)
    expect(res.totalArticles).toBe(0)
  })
})

describe('check_article_embed', () => {
  it('blocks private network URLs without fetching', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const res = await runtime.executeTool('check_article_embed', {
      url: 'http://127.0.0.1:8050/internal'
    })

    expect(res).toEqual({ ok: true, embeddable: false, reason: 'private_network' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('allows a public article URL and rejects an empty URL', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response('<html><body>ok</body></html>', {
          status: 200,
          headers: { 'content-type': 'text/html' }
        })
      )
    )

    const res = await runtime.executeTool('check_article_embed', {
      url: 'https://news.example/article'
    })
    expect(res.ok).toBe(true)
    expect(res.embeddable).toBe(true)

    const empty = await runtime.executeTool('check_article_embed', { url: '' })
    expect(empty.ok).toBe(false)
  })
})

describe('OpenGraph image fetching limits', () => {
  it('reads only the beginning of a large HTML body and cancels the stream', async () => {
    host.seed(
      'feed_cache',
      article({ id: 'og-large', url: 'https://news.example/large', image: undefined })
    )

    let pulls = 0
    let cancelled = false
    const encoder = new TextEncoder()
    const head = encoder.encode(
      '<html><head><meta property="og:image" content="https://cdn.example/hero.jpg"></head><body>' +
        'a'.repeat(64 * 1024)
    )
    const tail = encoder.encode('b'.repeat(64 * 1024))

    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1
        if (pulls > 50) {
          controller.close()
          return
        }
        controller.enqueue(pulls === 1 ? head : tail)
      },
      cancel() {
        cancelled = true
      }
    })
    const fetchMock = vi.fn(async () =>
      new Response(stream, { status: 200, headers: { 'content-type': 'text/html' } })
    )
    vi.stubGlobal('fetch', fetchMock)

    const res = await runtime.executeTool('get_feed', { limit: 10 })
    const first = res.articles[0] as NewsArticle
    await vi.waitFor(
      () => {
        expect(first.image).toBe('https://cdn.example/hero.jpg')
        expect(cancelled).toBe(true)
      },
      { timeout: 1000 }
    )
    expect(pulls).toBeLessThan(10)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('does not fetch OpenGraph images for private article URLs', async () => {
    host.seed(
      'feed_cache',
      article({ id: 'og-private', url: 'http://127.0.0.1/private', image: undefined })
    )
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const res = await runtime.executeTool('get_feed', { limit: 10 })
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(res.articles).toHaveLength(1)
    expect(res.articles[0].image).toBeUndefined()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('network hardening gaps tracked by other threads', () => {
  // T-NET (BE-01/BE-05/BE-06): redirects are currently left to fetch's
  // automatic follow, timeouts are cleared before reading bodies and the
  // feed/discovery paths lack response byte limits.
  it.todo('validates every redirect hop and blocks private targets (BE-01)')
  it.todo('keeps the timeout active while reading the response body (BE-05)')
  it.todo('caps feed and discovery response sizes before buffering (BE-06)')
})
