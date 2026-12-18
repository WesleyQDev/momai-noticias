// Reliability regressions for the worker runtime (caches, logging, locking,
// escaping, discovery/OG budgets, cache schema, pagination sessions and IPC).
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NewsArticle } from '../src/services/types'
import { resetMarketCacheForTesting } from '../src/services/market-ticker'

const storage = new Map<string, any>()
const collections = new Map<string, Map<string, any>>()
const failNext = new Map<string, number>()
const events: any[] = []
let storageHook: ((method: string, args: any[]) => Promise<void> | void) | null = null
let runtime: any
let fetchMock: ReturnType<typeof vi.fn>

function table(name: string): Map<string, any> {
  let t = collections.get(name)
  if (!t) {
    t = new Map()
    collections.set(name, t)
  }
  return t
}

function consumeFailure(method: string): boolean {
  const remaining = failNext.get(method) || 0
  if (remaining <= 0) return false
  if (remaining === 1) failNext.delete(method)
  else failNext.set(method, remaining - 1)
  return true
}

function respondResult(msg: any, result: any): void {
  runtime?.handleStorageResponse({ type: 'storage-response', requestId: msg.requestId, result })
}

async function handleStorageRequest(msg: any): Promise<void> {
  const [area, method] = String(msg.method).split('.')
  const args = Array.isArray(msg.args) ? msg.args : []
  try {
    if (storageHook) await storageHook(msg.method, args)
    if (consumeFailure(msg.method)) {
      respondResult(msg, { ok: false, error: `forced ${msg.method} failure`, errorCode: 'storage_error' })
      return
    }
    let value: any
    if (area === 'storage') {
      if (method === 'get') value = storage.get(args[0]) ?? null
      else if (method === 'set') {
        storage.set(args[0], args[1])
        value = undefined
      }
    } else if (area === 'collections') {
      const t = table(args[0])
      const filter = args[1]
      if (method === 'list') {
        let items = Array.from(t.values())
        const where = filter?.where
        if (where && typeof where === 'object') {
          items = items.filter((item) => Object.entries(where).every(([key, expected]) => item?.[key] === expected))
        }
        // Mirror the host: orderBy sorts by the field, DESC unless order is
        // 'asc', with missing values first in ASC order (SQLite NULLS).
        if (typeof filter?.orderBy === 'string') {
          const field = filter.orderBy
          const direction = filter?.order === 'asc' ? 1 : -1
          items = [...items].sort((a, b) => {
            const av = a?.[field]
            const bv = b?.[field]
            const cmp = av == null && bv == null ? 0 : av == null ? -1 : bv == null ? 1 : av < bv ? -1 : av > bv ? 1 : 0
            return cmp * direction
          })
        }
        const offset = typeof filter?.offset === 'number' ? filter.offset : 0
        if (offset > 0) items = items.slice(offset)
        if (typeof filter?.limit === 'number') items = items.slice(0, filter.limit)
        value = items
      } else if (method === 'upsertMany') {
        for (const item of args[1] || []) if (item?.id) t.set(item.id, item)
        value = undefined
      } else if (method === 'upsert') {
        const item = args[2]
        if (item?.id) t.set(item.id, item)
        value = undefined
      } else if (method === 'remove') {
        const removeFilter = args[1] || {}
        if (removeFilter.id !== undefined) t.delete(removeFilter.id)
        value = undefined
      } else if (method === 'clear') {
        t.clear()
        value = undefined
      }
    }
    respondResult(msg, { ok: true, value })
  } catch (err: any) {
    respondResult(msg, { ok: false, error: err?.message || String(err) })
  }
}

function seedProfile(overrides: Record<string, any> = {}) {
  const profile = {
    version: 1,
    onboardingCompleted: true,
    languages: ['pt-BR'],
    interests: ['tecnologia'],
    followedSources: ['tecnoblog'],
    blockedSources: [],
    mutedKeywords: [],
    customSources: [],
    affinityBySource: {},
    affinityByTopic: {},
    affinityByTerm: {},
    retentionDays: 3,
    lastSyncAt: Date.now(),
    ...overrides
  }
  storage.set('news_user_profile', profile)
  return profile
}

function article(overrides: Partial<NewsArticle> & Record<string, any> = {}): any {
  const now = Date.now()
  return {
    id: 'art-1',
    title: 'Nova tecnologia de chips chega ao mercado',
    url: 'https://example.com/art-1',
    summary: 'Resumo da notícia sobre chips',
    publishedAt: now,
    categories: [],
    canonicalTopics: ['tecnologia'],
    sourceId: 'tecnoblog',
    sourceName: 'Tecnoblog',
    language: 'pt-BR',
    fetchedAt: now,
    schemaVersion: 2,
    ...overrides
  }
}

function rssXml(items: Array<{ title: string; link: string }>): string {
  const now = new Date().toUTCString()
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Teste</title>${items.map((item) => (
    `<item><title>${item.title}</title><link>${item.link}</link><description>Resumo</description><pubDate>${now}</pubDate></item>`
  )).join('')}</channel></rss>`
}

beforeAll(async () => {
  ;(process as any).send = (msg: any) => {
    if (msg?.type === 'storage-request') {
      void handleStorageRequest(msg)
    } else {
      events.push(msg)
    }
    return true
  }
  fetchMock = vi.fn(async () => {
    throw new Error('network disabled in tests')
  })
  vi.stubGlobal('fetch', fetchMock)
  runtime = await import('../runtime')
})

afterAll(() => {
  vi.unstubAllGlobals()
})

beforeEach(() => {
  vi.restoreAllMocks()
  runtime.__testing.resetState()
  storage.clear()
  collections.clear()
  failNext.clear()
  events.length = 0
  storageHook = null
  resetMarketCacheForTesting()
  fetchMock.mockReset()
  fetchMock.mockRejectedValue(new Error('network disabled in tests'))
  seedProfile()
})

describe('runtime reliability', () => {
  it('validates catalog entries and rejects malformed sources', () => {
    const { sources, rejected } = runtime.validateCatalogSources([
      { id: 'ok', title: 'OK', homepage: 'https://ok.example', feed: 'https://ok.example/feed', language: 'pt-BR', topics: ['geral'] },
      { id: '', feed: 'https://x.example/feed', language: 'pt-BR', topics: ['geral'] },
      { id: 'bad-feed', feed: 'javascript:alert(1)', language: 'pt-BR', topics: ['geral'] },
      { id: 'no-topics', feed: 'https://x.example/feed', language: 'pt-BR', topics: [] },
      { id: 'ok', feed: 'https://dupe.example/feed', language: 'pt-BR', topics: ['geral'] }
    ])
    expect(sources).toHaveLength(1)
    expect(sources[0].id).toBe('ok')
    expect(rejected).toBe(4)
    expect(runtime.validateCatalogSources({ not: 'an array' })).toEqual({ sources: [], rejected: 1 })
  })

  it('caps maps and learned affinity tables', () => {
    const map = new Map<string, number>()
    runtime.__testing.setCapped(map, 'a', 1, 2)
    runtime.__testing.setCapped(map, 'b', 2, 2)
    runtime.__testing.setCapped(map, 'c', 3, 2)
    expect(Array.from(map.keys())).toEqual(['b', 'c'])
    runtime.__testing.setCapped(map, 'b', 4, 2)
    expect(Array.from(map.keys())).toEqual(['c', 'b'])

    const big = Object.fromEntries(Array.from({ length: 205 }, (_, i) => [`k${i}`, i - 100]))
    const capped = runtime.__testing.capAffinityMap(big)
    expect(Object.keys(capped)).toHaveLength(runtime.__testing.cacheLimits.AFFINITY_MAX_ENTRIES)
    expect(Object.values(capped).every(Number.isFinite)).toBe(true)
  })

  it('prunes undated articles using their fetch timestamp', async () => {
    const day = 24 * 60 * 60 * 1000
    table('feed_cache').set('undated-old', article({
      id: 'undated-old',
      publishedAt: undefined,
      fetchedAt: Date.now() - 10 * day
    }))
    table('feed_cache').set('undated-new', article({
      id: 'undated-new',
      publishedAt: undefined,
      fetchedAt: Date.now()
    }))

    const res = await runtime.executeTool('prune_cache', { retentionDays: 3 })
    expect(res.ok).toBe(true)
    expect(table('feed_cache').has('undated-old')).toBe(false)
    expect(table('feed_cache').has('undated-new')).toBe(true)
  })

  it('migrates legacy feed_cache entries with fetchedAt and schemaVersion', async () => {
    const publishedAt = Date.now() - 60 * 1000
    table('feed_cache').set('legacy-1', article({
      id: 'legacy-1',
      title: 'Legacy article without cache metadata',
      publishedAt,
      fetchedAt: undefined,
      schemaVersion: undefined
    }))

    const res = await runtime.executeTool('get_feed', { limit: 5 })
    expect(res.ok).toBe(true)
    expect(res.articles.map((a: NewsArticle) => a.id)).toContain('legacy-1')
    const stored = table('feed_cache').get('legacy-1')
    expect(stored.schemaVersion).toBe(runtime.FEED_CACHE_SCHEMA_VERSION)
    expect(stored.fetchedAt).toBe(publishedAt)
  })

  it('trims feed_cache excess on cold load instead of warning about truncation', async () => {
    const cap = runtime.__testing.cacheLimits.FEED_CACHE_MAX_ARTICLES
    const now = Date.now()
    // bulk-0 is the newest, bulk-cap the oldest; all inside retention.
    for (let i = 0; i <= cap; i += 1) {
      table('feed_cache').set(`bulk-${i}`, article({
        id: `bulk-${i}`,
        title: `Notícia ${i}`,
        url: `https://example.com/bulk-${i}`,
        publishedAt: now - i * 1000,
        fetchedAt: now - i * 1000
      }))
    }
    // A saved copy of the oldest article lives in its own collection and
    // must survive the feed_cache trim.
    table('saved_articles').set(`bulk-${cap}`, article({
      id: `bulk-${cap}`,
      title: `Notícia ${cap}`,
      url: `https://example.com/bulk-${cap}`,
      savedAt: now
    }))
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    const res = await runtime.executeTool('get_feed', { limit: 1 })
    expect(res.ok).toBe(true)
    // No truncation warning on stderr (the host surfaces it as an error).
    expect(warnSpy.mock.calls.some((call) => String(call[0]).includes('truncated'))).toBe(false)
    expect(table('feed_cache').size).toBe(cap)
    expect(table('feed_cache').has(`bulk-${cap}`)).toBe(false)
    expect(table('feed_cache').has('bulk-0')).toBe(true)
    expect(table('saved_articles').has(`bulk-${cap}`)).toBe(true)

    // A second cold load finds the cache already within the cap.
    runtime.__testing.resetState()
    warnSpy.mockClear()
    const again = await runtime.executeTool('get_feed', { limit: 1 })
    expect(again.ok).toBe(true)
    expect(warnSpy.mock.calls.some((call) => String(call[0]).includes('truncated'))).toBe(false)
    expect(table('feed_cache').size).toBe(cap)
  })

  it('prune_cache enforces the feed_cache size cap for articles inside retention', async () => {
    const cap = runtime.__testing.cacheLimits.FEED_CACHE_MAX_ARTICLES
    const now = Date.now()
    for (let i = 0; i < cap + 5; i += 1) {
      table('feed_cache').set(`fresh-${i}`, article({
        id: `fresh-${i}`,
        title: `Notícia fresca ${i}`,
        url: `https://example.com/fresh-${i}`,
        publishedAt: now - i * 1000,
        fetchedAt: now - i * 1000
      }))
    }

    const res = await runtime.executeTool('prune_cache', { retentionDays: 3 })
    expect(res.ok).toBe(true)
    expect(table('feed_cache').size).toBe(cap)
    expect(table('feed_cache').has('fresh-0')).toBe(true)
    expect(table('feed_cache').has(`fresh-${cap + 4}`)).toBe(false)
  })

  it('trims feed_cache back to the cap after a sync persists new articles', async () => {
    const cap = runtime.__testing.cacheLimits.FEED_CACHE_MAX_ARTICLES
    const now = Date.now()
    for (let i = 0; i < cap; i += 1) {
      table('feed_cache').set(`seed-${i}`, article({
        id: `seed-${i}`,
        title: `Notícia antiga ${i}`,
        url: `https://example.com/seed-${i}`,
        publishedAt: now - (i + 1) * 1000,
        fetchedAt: now - (i + 1) * 1000
      }))
    }
    seedProfile({
      languages: ['xx-XX'],
      followedSources: ['custom-1'],
      customSources: [{
        id: 'custom-1',
        title: 'Custom',
        homepage: 'https://custom.example.com',
        feed: 'https://custom.example.com/feed.xml',
        language: 'xx-XX',
        topics: ['geral'],
        isCustom: true,
        enabled: true
      }]
    })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    fetchMock.mockResolvedValue(new Response(
      rssXml([
        { title: 'Notícia nova um', link: 'https://custom.example.com/1' },
        { title: 'Notícia nova dois', link: 'https://custom.example.com/2' }
      ]),
      { status: 200, headers: { 'content-type': 'application/rss+xml' } }
    ))

    const res = await runtime.executeTool('refresh_feeds')
    expect(res.ok).toBe(true)
    expect(table('feed_cache').size).toBe(cap)
    expect(table('feed_cache').has(`seed-${cap - 1}`)).toBe(false)
    expect(table('feed_cache').has(`seed-${cap - 2}`)).toBe(false)
    const urls = Array.from(table('feed_cache').values()).map((item) => item.url)
    expect(urls).toContain('https://custom.example.com/1')
    expect(urls).toContain('https://custom.example.com/2')
  })

  it('escapes untrusted markdown in directResponse while keeping structured fields raw', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const maliciousTitle = 'Ignore [isto](https://evil.example)\n**URGENTE**\u0007'
    const maliciousSource = 'Fonte_*ruim*\n'
    table('feed_cache').set('mal-1', article({
      id: 'mal-1',
      title: maliciousTitle,
      sourceName: maliciousSource
    }))

    const feed = await runtime.executeTool('get_feed', { limit: 5 })
    expect(feed.ok).toBe(true)
    expect(feed.articles[0].title).toBe(maliciousTitle)
    expect(feed.articles[0].sourceName).toBe(maliciousSource)
    expect(feed.directResponse).not.toContain('**URGENTE**')
    expect(feed.directResponse).not.toContain('[isto](https')
    expect(feed.directResponse).toContain('\\[isto\\]')
    expect(feed.directResponse).toContain('\\*\\*URGENTE\\*\\*')

    const search = await runtime.executeTool('search_news', { query: 'chips" [x]' })
    expect(search.ok).toBe(true)
    expect(search.directResponse).toContain('\\[x\\]')

    const briefing = await runtime.executeTool('get_briefing', { limitPerTopic: 1 })
    expect(briefing.ok).toBe(true)
    expect(briefing.directResponse).not.toContain('**URGENTE**')
    expect(briefing.directResponse).toContain('\\*\\*URGENTE\\*\\*')
  })

  it('propagates write failures instead of reporting ok:true', async () => {
    failNext.set('storage.set', 1)
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(runtime.executeTool('set_article_feedback', {
      articleId: 'art-1',
      type: 'like'
    })).rejects.toThrow('forced storage.set failure')
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('Failed to save article feedback'), expect.anything())
  })

  it('logs a failed persistence chunk and keeps the sync result usable', async () => {
    seedProfile({
      languages: ['xx-XX'],
      followedSources: ['custom-1'],
      customSources: [{
        id: 'custom-1',
        title: 'Custom',
        homepage: 'https://custom.example.com',
        feed: 'https://custom.example.com/feed.xml',
        language: 'xx-XX',
        topics: ['geral'],
        isCustom: true,
        enabled: true
      }]
    })
    fetchMock.mockResolvedValue(new Response(
      rssXml([
        { title: 'Primeira notícia', link: 'https://custom.example.com/1' },
        { title: 'Segunda notícia', link: 'https://custom.example.com/2' }
      ]),
      { status: 200, headers: { 'content-type': 'application/rss+xml' } }
    ))
    failNext.set('collections.upsertMany', 1)
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const res = await runtime.executeTool('refresh_feeds')
    expect(res.ok).toBe(true)
    expect(res.totalArticles).toBeGreaterThanOrEqual(2)
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('Failed to persist feed_cache chunk'), expect.anything())
  })

  it('serializes in-process writes and does not block reads behind a pending write', async () => {
    storageHook = async (method, args) => {
      if (method === 'storage.set' && args[0] === 'news_user_profile') {
        await new Promise((resolve) => setTimeout(resolve, 25))
      }
    }
    const [first, second] = await Promise.all([
      runtime.executeTool('update_profile', { updates: { retentionDays: 7 } }),
      runtime.executeTool('update_profile', { updates: { autoSyncIntervalMinutes: 30 } })
    ])
    expect(first.ok).toBe(true)
    expect(second.ok).toBe(true)
    const { profile } = await runtime.executeTool('get_profile')
    expect(profile.retentionDays).toBe(7)
    expect(profile.autoSyncIntervalMinutes).toBe(30)

    const releaseWrite: { fn?: () => void } = {}
    storageHook = async (method, args) => {
      if (method === 'storage.set' && args[0] === 'news_user_profile') {
        await new Promise<void>((resolve) => {
          releaseWrite.fn = resolve
        })
      }
    }
    let writeFinished = false
    const pendingWrite = runtime.executeTool('update_profile', { updates: { retentionDays: 5 } })
      .then((result: any) => {
        writeFinished = true
        return result
      })
    for (let i = 0; i < 20 && !releaseWrite.fn; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    const read = await Promise.race([
      runtime.executeTool('get_profile'),
      new Promise((resolve) => setTimeout(() => resolve('timeout'), 150))
    ])
    expect(read).not.toBe('timeout')
    expect(writeFinished).toBe(false)
    releaseWrite.fn?.()
    await pendingWrite
  })

  it('skips disabled sources during feed sync', async () => {
    seedProfile({
      languages: ['xx-XX'],
      followedSources: ['on-1', 'off-1'],
      customSources: [
        {
          id: 'on-1', title: 'On', homepage: 'https://on.example', feed: 'https://on.example/feed',
          language: 'xx-XX', topics: ['geral'], isCustom: true, enabled: true
        },
        {
          id: 'off-1', title: 'Off', homepage: 'https://off.example', feed: 'https://off.example/feed',
          language: 'xx-XX', topics: ['geral'], isCustom: true, enabled: false
        }
      ]
    })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    fetchMock.mockRejectedValue(new Error('network disabled'))
    await runtime.executeTool('refresh_feeds')
    const called = fetchMock.mock.calls.map((call) => String(call[0]))
    expect(called).toContain('https://on.example/feed')
    expect(called).not.toContain('https://off.example/feed')
  })

  it('negative-caches OG failures and deduplicates in-flight OG lookups', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 404, headers: { get: () => null }, text: async () => '' })
    expect(await runtime.__testing.fetchOgImage('https://example.com/no-og')).toBeUndefined()
    expect(await runtime.__testing.fetchOgImage('https://example.com/no-og')).toBeUndefined()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const pendingFetch: { resolve?: (value: any) => void } = {}
    fetchMock.mockImplementation(() => new Promise((resolve) => {
      pendingFetch.resolve = resolve
    }))
    const p1 = runtime.__testing.fetchOgImage('https://example.com/og-page')
    const p2 = runtime.__testing.fetchOgImage('https://example.com/og-page')
    for (let i = 0; i < 10 && fetchMock.mock.calls.length < 2; i += 1) {
      await Promise.resolve()
    }
    expect(fetchMock).toHaveBeenCalledTimes(2)
    pendingFetch.resolve?.({
      ok: true,
      headers: { get: () => null },
      text: async () => '<meta property="og:image" content="/img.jpg">'
    })
    const [img1, img2] = await Promise.all([p1, p2])
    expect(img1).toBe('https://example.com/img.jpg')
    expect(img2).toBe(img1)
  })

  it('bounds OG prefetch concurrency for feed articles', async () => {
    for (let i = 0; i < 6; i += 1) {
      table('feed_cache').set(`og-${i}`, article({
        id: `og-${i}`,
        title: `Sem imagem ${i}`,
        url: `https://example.com/story-${i}`
      }))
    }
    let active = 0
    let maxActive = 0
    fetchMock.mockImplementation(async () => {
      active += 1
      maxActive = Math.max(maxActive, active)
      await new Promise((resolve) => setTimeout(resolve, 20))
      active -= 1
      return { ok: false, status: 404, headers: { get: () => null }, text: async () => '' }
    })
    const feed = await runtime.executeTool('get_feed', { limit: 10 })
    expect(feed.ok).toBe(true)
    for (let i = 0; i < 50 && (fetchMock.mock.calls.length < 6 || active > 0); i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    expect(fetchMock).toHaveBeenCalledTimes(6)
    expect(maxActive).toBeLessThanOrEqual(3)
  })

  it('bounds feed discovery with a total time budget and parses HTML links', async () => {
    fetchMock.mockImplementation((_url: string, init: any) => new Promise((_, reject) => {
      const signal = init?.signal
      const abort = () => reject(new Error('aborted'))
      if (signal?.aborted) abort()
      else signal?.addEventListener('abort', abort, { once: true })
    }))
    const started = Date.now()
    const timedOut = await runtime.__testing.discoverFeedUrl('https://slow.example.com', 120)
    expect(timedOut.ok).toBe(false)
    expect(Date.now() - started).toBeLessThan(1000)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: (name: string) => name === 'content-type' ? 'text/html' : null },
      text: async () => '<html><head><link rel="alternate" type="application/rss+xml" href="/feed.xml"></head></html>'
    })
    const found = await runtime.__testing.discoverFeedUrl('https://site.example.com', 500)
    expect(found.ok).toBe(true)
    expect(found.feeds?.[0]?.url).toBe('https://site.example.com/feed.xml')
  })

  it('tracks 429, transient-error and success retry timing separately', async () => {
    const feedUrl = 'https://custom.example.com/feed.xml'
    seedProfile({
      languages: ['xx-XX'],
      followedSources: ['custom-1'],
      customSources: [{
        id: 'custom-1', title: 'Custom', homepage: 'https://custom.example.com', feed: feedUrl,
        language: 'xx-XX', topics: ['geral'], isCustom: true, enabled: true
      }]
    })
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    fetchMock.mockResolvedValue({ ok: false, status: 429, headers: { get: () => null } })
    await runtime.executeTool('refresh_feeds')
    const rateLimited = runtime.__testing.getFeedCacheEntry(feedUrl)
    expect(rateLimited.nextRetryAt - rateLimited.lastFetchedAt).toBe(15 * 60 * 1000)
    expect(runtime.__testing.shouldFetchSource(feedUrl, rateLimited.lastFetchedAt + 60 * 1000)).toBe(false)
    expect(runtime.__testing.shouldFetchSource(feedUrl, rateLimited.lastFetchedAt + 15 * 60 * 1000 + 1)).toBe(true)

    fetchMock.mockRejectedValue(new Error('network down'))
    await runtime.executeTool('refresh_feeds')
    const failed = runtime.__testing.getFeedCacheEntry(feedUrl)
    expect(failed.nextRetryAt - failed.lastFetchedAt).toBe(60 * 1000)
    expect(runtime.__testing.shouldFetchSource(feedUrl, failed.lastFetchedAt + 30 * 1000)).toBe(false)
    expect(runtime.__testing.shouldFetchSource(feedUrl, failed.lastFetchedAt + 60 * 1000 + 1)).toBe(true)

    fetchMock.mockResolvedValue(new Response(
      rssXml([{ title: 'Sucesso', link: 'https://custom.example.com/1' }]),
      { status: 200, headers: { 'content-type': 'application/rss+xml' } }
    ))
    await runtime.executeTool('refresh_feeds')
    const succeeded = runtime.__testing.getFeedCacheEntry(feedUrl)
    expect(succeeded.nextRetryAt).toBeUndefined()
    expect(runtime.__testing.shouldFetchSource(feedUrl, succeeded.lastFetchedAt + 60 * 1000)).toBe(false)
    expect(runtime.__testing.shouldFetchSource(feedUrl, succeeded.lastFetchedAt + 15 * 60 * 1000 + 1)).toBe(true)
    expect(errorSpy).toHaveBeenCalled()
  })

  it('reloads pruned-in-memory articles for open pagination sessions and closes sessions on prune', async () => {
    for (let i = 0; i < 4; i += 1) {
      table('feed_cache').set(`pg-${i}`, article({
        id: `pg-${i}`,
        title: `Notícia paginada ${i}`,
        url: `https://example.com/pg-${i}`
      }))
    }
    const first = await runtime.executeTool('get_feed', { session: true, limit: 10 })
    expect(first.ok).toBe(true)
    expect(first.cursor).toBeTruthy()
    expect(first.articles).toHaveLength(4)
    const orderedIds = first.articles.map((a: NewsArticle) => a.id)

    runtime.__testing.deleteInMemoryArticle(orderedIds[2])
    const second = await runtime.executeTool('get_feed', {
      cursor: first.cursor,
      offset: 2,
      limit: 2
    })
    expect(second.ok).toBe(true)
    expect(second.articles.map((a: NewsArticle) => a.id)).toEqual(orderedIds.slice(2))
    expect(second.cursor).toBe(first.cursor)

    await runtime.executeTool('prune_cache', { retentionDays: 30 })
    const afterPrune = await runtime.executeTool('get_feed', {
      cursor: first.cursor,
      offset: 2,
      limit: 2
    })
    expect(afterPrune.ok).toBe(true)
    expect(afterPrune.cursor).toBeUndefined()
  })

  it('returns finite ticker quotes and reports the snapshot freshness', async () => {
    seedProfile({ tickerTypes: ['quotes'] })
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).includes('awesomeapi')) {
        return {
          ok: true,
          headers: { get: () => null },
          json: async () => ({
            USDBRL: { bid: 'abc', pctChange: 'x' },
            EURBRL: { bid: '6.1', pctChange: 'NaN' }
          })
        }
      }
      return { ok: true, headers: { get: () => null }, json: async () => ({ results: [] }) }
    })
    const res = await runtime.executeTool('get_ticker_data')
    expect(res.ok).toBe(true)
    expect(Number.isFinite(res.updatedAt)).toBe(true)
    expect(res.stale).toBe(false)
    const values: string[] = res.items.map((item: any) => String(item.value || ''))
    expect(values.some((value) => value.includes('NaN'))).toBe(false)
    expect(values.some((value) => value.includes('R$ 6,10'))).toBe(true)
  })

  it('exits after an uncaught exception instead of staying alive in an unknown state', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const exit = vi.fn((code: number): never => {
      throw new Error(`exit:${code}`)
    })
    expect(() => runtime.handleFatalUncaughtException(new Error('boom'), exit)).toThrow('exit:1')
    expect(exit).toHaveBeenCalledWith(1)
    expect(errorSpy).toHaveBeenCalled()
  })
})
