// Integration tests for the worker tool handlers. The host is emulated over
// the same IPC protocol (process.send / 'message' storage-response) so the
// tests exercise the real runtime without filesystem or network access.
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { NewsArticle } from '../src/services/types'

const storage = new Map<string, any>()
const collections = new Map<string, Map<string, any>>()

function table(name: string): Map<string, any> {
  let t = collections.get(name)
  if (!t) {
    t = new Map()
    collections.set(name, t)
  }
  return t
}

function respond(msg: any): void {
  if (!msg || msg.type !== 'storage-request') return
  const [area, method] = String(msg.method).split('.')
  const args = Array.isArray(msg.args) ? msg.args : []
  let result: any
  try {
    if (area === 'storage') {
      if (method === 'get') result = { ok: true, value: storage.get(args[0]) ?? null }
      else if (method === 'set') {
        storage.set(args[0], args[1])
        result = { ok: true, value: undefined }
      } else result = { ok: true, value: undefined }
    } else if (area === 'collections') {
      const t = table(args[0])
      const filter = args[1]
      if (method === 'list') {
        let items = Array.from(t.values())
        const where = filter?.where
        if (where && typeof where === 'object') {
          items = items.filter((item) => Object.entries(where).every(([key, value]) => item?.[key] === value))
        } else if (filter && typeof filter === 'object' && filter.id !== undefined) {
          items = items.filter((item) => item?.id === filter.id)
        }
        if (typeof filter?.offset === 'number') items = items.slice(filter.offset)
        if (typeof filter?.limit === 'number') items = items.slice(0, filter.limit)
        result = { ok: true, value: items }
      } else if (method === 'upsertMany') {
        for (const item of args[1] || []) if (item?.id) t.set(item.id, item)
        result = { ok: true, value: undefined }
      } else if (method === 'upsert' || method === 'insert') {
        const item = method === 'upsert' ? args[2] : args[1]
        if (item?.id) t.set(item.id, item)
        result = { ok: true, value: undefined }
      } else if (method === 'remove') {
        const removeFilter = args[1] || {}
        for (const [key, item] of Array.from(t.entries())) {
          if (removeFilter.id === undefined || item?.id === removeFilter.id || key === removeFilter.id) {
            t.delete(key)
          }
        }
        result = { ok: true, value: undefined }
      } else if (method === 'clear') {
        t.clear()
        result = { ok: true, value: undefined }
      } else {
        result = { ok: true, value: [] }
      }
    } else {
      result = { ok: true, value: undefined }
    }
  } catch (err: any) {
    result = { ok: false, error: err?.message || String(err) }
  }
  runtime?.handleStorageResponse({ type: 'storage-response', requestId: msg.requestId, result })
}

function article(overrides: Partial<NewsArticle> = {}): NewsArticle {
  return {
    id: 'art-1',
    title: 'Nova tecnologia de chips chega ao mercado',
    url: 'https://example.com/art-1',
    summary: 'Resumo da notícia sobre chips',
    publishedAt: Date.now(),
    categories: [],
    canonicalTopics: ['tecnologia'],
    sourceId: 'tecnoblog',
    sourceName: 'Tecnoblog',
    language: 'pt-BR',
    ...overrides
  }
}

let runtime: any

beforeAll(async () => {
  // Minimal profile so background syncs only touch the one source the tests
  // use, keeping the suite network-free and quiet.
  storage.set('news_user_profile', {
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
    retentionDays: 3
  })
  ;(process as any).send = (msg: any) => {
    respond(msg)
    return true
  }
  vi.stubGlobal('fetch', vi.fn(async () => {
    throw new Error('network disabled in tests')
  }))
  runtime = await import('../runtime')
})

describe('runtime tool handlers', () => {
  it('serves the cached feed and searches it without network', async () => {
    table('feed_cache').set('art-1', article())

    const feed = await runtime.executeTool('get_feed', { limit: 10 })
    expect(feed.ok).toBe(true)
    expect(feed.articles.map((a: NewsArticle) => a.id)).toContain('art-1')
    expect(feed.directResponseCode).toBe('feed_results')
    expect(feed.directResponseParams).toMatchObject({ count: 1 })
    expect(typeof feed.directResponse).toBe('string')

    const search = await runtime.executeTool('search_news', { query: 'chips' })
    expect(search.ok).toBe(true)
    expect(search.articles.map((a: NewsArticle) => a.id)).toContain('art-1')
    expect(search.directResponseCode).toBe('search_results')
    expect(search.directResponseParams).toMatchObject({ count: 1, query: 'chips' })
    expect(typeof search.directResponse).toBe('string')
  })

  it('saves, lists and removes an article', async () => {
    const saved = await runtime.executeTool('save_article', { articleId: 'art-1' })
    expect(saved.ok).toBe(true)
    expect(saved.directResponseCode).toBe('article_saved')
    expect(saved.directResponseParams).toEqual({ title: 'Nova tecnologia de chips chega ao mercado' })
    expect(saved.directResponse).toBeUndefined()

    const list = await runtime.executeTool('list_saved_articles')
    expect(list.articles.map((a: NewsArticle) => a.id)).toContain('art-1')

    const removed = await runtime.executeTool('remove_saved_article', { articleId: 'art-1' })
    expect(removed.ok).toBe(true)
    expect(removed.directResponseCode).toBe('article_removed')
    expect(removed.directResponse).toBeUndefined()
    const after = await runtime.executeTool('list_saved_articles')
    expect(after.articles).toHaveLength(0)
  })

  it('rejects saving an unknown article', async () => {
    const res = await runtime.executeTool('save_article', { articleId: 'missing' })
    expect(res.ok).toBe(false)
    expect(res.errorCode).toBe('article_not_found')
    expect(res.error).toBeUndefined()
  })

  it('learns source, topic and term affinity from explicit feedback', async () => {
    const res = await runtime.executeTool('set_article_feedback', {
      articleId: 'art-1',
      type: 'like',
      sourceId: 'tecnoblog',
      topics: ['tecnologia'],
      title: 'Nova tecnologia de chips'
    })
    expect(res.ok).toBe(true)

    const { profile } = await runtime.executeTool('get_profile')
    expect(profile.affinityByTopic.tecnologia).toBeGreaterThan(0)
    expect(profile.affinityBySource.tecnoblog).toBeGreaterThan(0)
    expect(profile.affinityByTerm.tecnologia).toBeGreaterThan(0)
  })

  it('preserves an explicitly empty followedSources list after onboarding', async () => {
    const stored = storage.get('news_user_profile')
    storage.set('news_user_profile', {
      ...stored,
      onboardingCompleted: true,
      followedSources: [],
      languages: ['pt-BR']
    })

    const { profile } = await runtime.executeTool('get_profile')
    expect(profile.followedSources).toEqual([])
  })

  it('merges custom sources instead of overwriting them from a stale snapshot', async () => {
    const source = {
      id: 'custom-1',
      title: 'Meu Feed',
      homepage: 'https://example.com',
      feed: 'https://example.com/feed',
      language: 'pt-BR',
      topics: ['geral'],
      isCustom: true,
      enabled: true
    }

    const first = await runtime.executeTool('update_profile', { updates: { customSources: [source] } })
    expect(first.profile.customSources.map((s: any) => s.id)).toContain('custom-1')

    const stale = await runtime.executeTool('update_profile', { updates: { customSources: [] } })
    expect(stale.profile.customSources.map((s: any) => s.id)).toContain('custom-1')
  })

  it('builds a briefing from cached articles without network', async () => {
    const res = await runtime.executeTool('get_briefing', { limitPerTopic: 2 })
    expect(res.ok).toBe(true)
    expect(res.briefing.length).toBeGreaterThan(0)
    expect(res.directResponseCode).toBe('briefing_results')
    expect(res.directResponseParams).toMatchObject({ count: res.briefing.length })
    expect(typeof res.directResponse).toBe('string')
    for (const section of res.briefing) {
      expect('topicLabel' in section).toBe(false)
    }
  })

  it('prunes old articles from the cache and keeps fresh ones', async () => {
    const old = article({ id: 'old-1', publishedAt: Date.now() - 10 * 24 * 60 * 60 * 1000 })
    const fresh = article({ id: 'fresh-1', publishedAt: Date.now() })
    table('feed_cache').set(old.id, old)
    table('feed_cache').set(fresh.id, fresh)

    const res = await runtime.executeTool('prune_cache', { retentionDays: 3 })
    expect(res.ok).toBe(true)
    expect(table('feed_cache').has('old-1')).toBe(false)
    expect(table('feed_cache').has('fresh-1')).toBe(true)
  })

  it('returns ticker data with market quotes and urgent or poll news', async () => {
    const pollArt = article({
      id: 'poll-1',
      title: 'Datafolha: pesquisa eleitoral aponta disputa acirrada',
      publishedAt: Date.now()
    })
    table('feed_cache').set(pollArt.id, pollArt)

    const res = await runtime.executeTool('get_ticker_data')
    expect(res.ok).toBe(true)
    expect(Array.isArray(res.items)).toBe(true)
    const pollItem = res.items.find((i: any) => i.type === 'poll')
    expect(pollItem?.labelKey).toBe('app.ticker.poll')
    expect(pollItem?.label).toBeUndefined()
    expect(res.items.some((i: any) => i.label === 'PESQUISA')).toBe(false)
  })

  it('returns localizable error codes instead of hardcoded pt-BR messages', async () => {
    const search = await runtime.executeTool('search_news', {})
    expect(search).toMatchObject({ ok: false, errorCode: 'query_required' })
    expect(search.error).toBeUndefined()

    const save = await runtime.executeTool('save_article', {})
    expect(save).toMatchObject({ ok: false, errorCode: 'article_id_required' })

    const embed = await runtime.executeTool('check_article_embed', {})
    expect(embed).toMatchObject({ ok: false, errorCode: 'url_required' })

    const unknown = await runtime.executeTool('does_not_exist', {})
    expect(unknown).toMatchObject({
      ok: false,
      errorCode: 'unknown_tool',
      errorParams: { tool: 'does_not_exist' }
    })
    expect(unknown.error).toBeUndefined()

    const privateSource = await runtime.executeTool('add_custom_source', { url: 'http://127.0.0.1/feed' })
    expect(privateSource).toMatchObject({ ok: false, errorCode: 'private_url' })
    expect(privateSource.error).toBeUndefined()

    const emptySource = await runtime.executeTool('add_custom_source', { url: '' })
    expect(emptySource).toMatchObject({ ok: false, errorCode: 'url_required' })

    const failedDiscovery = await runtime.executeTool('add_custom_source', { url: 'https://example.com' })
    expect(failedDiscovery.ok).toBe(false)
    expect(failedDiscovery.errorCode).toBe('discovery_failed')
    expect(failedDiscovery.error).toBeUndefined()
  })

  it('returns a localizable code when clearing the cache', async () => {
    const res = await runtime.executeTool('clear_cache')
    expect(res.ok).toBe(true)
    expect(res.directResponseCode).toBe('cache_cleared')
    expect(res.directResponseParams).toMatchObject({ count: expect.any(Number) })
    expect(res.directResponse).toBeUndefined()
  })

  it('prunes undated and future-dated articles using their fetch time', async () => {
    const now = Date.now()
    const oldUndated = { ...article({ id: 'undated-old', publishedAt: 0 }), fetchedAt: now - 10 * 24 * 60 * 60 * 1000 }
    const freshUndated = { ...article({ id: 'undated-fresh', publishedAt: 0 }), fetchedAt: now - 60 * 60 * 1000 }
    const futureNoFetch = article({ id: 'future-no-fetch', publishedAt: now + 10 * 24 * 60 * 60 * 1000 })
    table('feed_cache').set(oldUndated.id, oldUndated)
    table('feed_cache').set(freshUndated.id, freshUndated)
    table('feed_cache').set(futureNoFetch.id, futureNoFetch)

    const res = await runtime.executeTool('prune_cache', { retentionDays: 3 })
    expect(res.ok).toBe(true)
    expect(table('feed_cache').has('undated-old')).toBe(false)
    expect(table('feed_cache').has('undated-fresh')).toBe(true)
    expect(table('feed_cache').has('future-no-fetch')).toBe(false)
  })

  it('validates update_profile with an allowlist, coercions and safe custom source URLs', async () => {
    const original = JSON.parse(JSON.stringify(storage.get('news_user_profile')))
    try {
      const coerced = await runtime.executeTool('update_profile', {
        updates: {
          retentionDays: 999,
          mutedKeywords: ['  ', ' eleição '],
          blockedSources: []
        }
      })
      expect(coerced.ok).toBe(true)
      expect(coerced.profile.retentionDays).toBe(30)
      expect(coerced.profile.mutedKeywords).toEqual(['eleição'])

      const unknown = await runtime.executeTool('update_profile', { updates: { admin: true } })
      expect(unknown.ok).toBe(false)
      const invalidType = await runtime.executeTool('update_profile', {
        updates: { blockedSources: 'tecnoblog' }
      })
      expect(invalidType.ok).toBe(false)
      const unsafeSource = await runtime.executeTool('update_profile', {
        updates: {
          customSources: [
            {
              id: 'local',
              title: 'Local',
              homepage: 'https://example.com',
              feed: 'http://127.0.0.1/feed',
              language: 'pt-BR',
              topics: ['geral']
            }
          ]
        }
      })
      expect(unsafeSource.ok).toBe(false)

      const { profile } = await runtime.executeTool('get_profile')
      expect(profile.admin).toBeUndefined()
      expect(profile.blockedSources).toEqual([])
      expect(profile.customSources.some((s: any) => s.id === 'local')).toBe(false)
    } finally {
      storage.set('news_user_profile', original)
    }
  })

  it('uses the cached article title instead of a caller-provided title for terms', async () => {
    const original = JSON.parse(JSON.stringify(storage.get('news_user_profile')))
    try {
      table('feed_cache').set('art-1', article())
      await runtime.executeTool('get_feed', { limit: 1 })
      const res = await runtime.executeTool('record_interaction', {
        type: 'save',
        articleId: 'art-1',
        sourceId: 'tecnoblog',
        topics: ['tecnologia'],
        title: 'Futebol campeonato brasileiro'
      })
      expect(res.ok).toBe(true)

      const { profile } = await runtime.executeTool('get_profile')
      expect(profile.affinityByTerm.futebol ?? 0).toBe(0)
      expect(profile.affinityByTerm.tecnologia).toBeGreaterThan(0)
    } finally {
      storage.set('news_user_profile', original)
    }
  })
})
