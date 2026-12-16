// Integration tests for the worker tool handlers. The host is emulated over
// the same IPC protocol (process.send / 'message' storage-response) so the
// tests exercise the real runtime without filesystem or network access.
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

let host: RuntimeTestHost
let runtime: any

beforeEach(async () => {
  vi.resetModules()
  host = createRuntimeTestHost()
  host.install()
  host.setStorage('news_user_profile', makeProfile())
  runtime = await import('../runtime')
  host.runtime = runtime
})

afterEach(() => {
  host.restore()
})

describe('runtime tool handlers', () => {
  it('serves the cached feed and searches it without network', async () => {
    host.seed('feed_cache', article())

    const feed = await runtime.executeTool('get_feed', { limit: 10 })
    expect(feed.ok).toBe(true)
    expect(feed.articles.map((a: NewsArticle) => a.id)).toContain('art-1')

    const search = await runtime.executeTool('search_news', { query: 'chips' })
    expect(search.ok).toBe(true)
    expect(search.articles.map((a: NewsArticle) => a.id)).toContain('art-1')
  })

  it('saves, lists and removes an article', async () => {
    host.seed('feed_cache', article())

    const saved = await runtime.executeTool('save_article', { articleId: 'art-1' })
    expect(saved.ok).toBe(true)

    const list = await runtime.executeTool('list_saved_articles')
    expect(list.articles.map((a: NewsArticle) => a.id)).toContain('art-1')

    const removed = await runtime.executeTool('remove_saved_article', { articleId: 'art-1' })
    expect(removed.ok).toBe(true)
    const after = await runtime.executeTool('list_saved_articles')
    expect(after.articles).toHaveLength(0)
  })

  it('rejects saving an unknown article', async () => {
    const res = await runtime.executeTool('save_article', { articleId: 'missing' })
    expect(res.ok).toBe(false)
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

  it('stores article feedback and clears it when the reaction is removed', async () => {
    const initial = await runtime.executeTool('get_feed_feedback')
    expect(initial).toEqual({ ok: true, feedback: {} })

    const liked = await runtime.executeTool('set_article_feedback', {
      articleId: 'art-1',
      type: 'like'
    })
    expect(liked.ok).toBe(true)
    expect(liked.type).toBe('like')
    expect(liked.previous).toBeNull()

    const stored = await runtime.executeTool('get_feed_feedback')
    expect(stored.feedback).toEqual({ 'art-1': 'like' })

    const cleared = await runtime.executeTool('set_article_feedback', {
      articleId: 'art-1',
      type: null
    })
    expect(cleared.ok).toBe(true)
    expect(cleared.previous).toBe('like')

    const after = await runtime.executeTool('get_feed_feedback')
    expect(after.feedback).toEqual({})
  })

  it('records seen articles and interaction affinity', async () => {
    const res = await runtime.executeTool('record_interaction', {
      type: 'click',
      articleId: 'art-1',
      sourceId: 'tecnoblog',
      topics: ['tecnologia'],
      title: 'Nova tecnologia de chips'
    })
    expect(res).toEqual({ ok: true })

    expect(host.getStorage('news_seen_articles')).toContain('art-1')

    const { profile } = await runtime.executeTool('get_profile')
    expect(profile.affinityBySource.tecnoblog).toBeGreaterThan(0)
    expect(profile.affinityByTopic.tecnologia).toBeGreaterThan(0)
    const termValues = Object.values(profile.affinityByTerm) as number[]
    expect(termValues.some((value) => value > 0)).toBe(true)
  })

  it('lists curated and custom sources with followed and blocked flags', async () => {
    const first = {
      id: 'custom-1',
      title: 'Meu Feed',
      homepage: 'https://example.com',
      feed: 'https://example.com/feed',
      language: 'pt-BR',
      topics: ['geral'],
      isCustom: true
    }
    const second = {
      ...first,
      id: 'custom-2',
      title: 'Outro Feed',
      homepage: 'https://outro.example',
      feed: 'https://outro.example/feed'
    }
    host.setStorage(
      'news_user_profile',
      makeProfile({
        languages: ['pt-BR'],
        customSources: [first as any, second as any],
        followedSources: ['custom-1'],
        blockedSources: ['custom-2']
      })
    )

    const all = await runtime.executeTool('list_sources')
    expect(all.ok).toBe(true)
    expect(all.sources.length).toBeGreaterThan(2)

    const filtered = await runtime.executeTool('list_sources', { language: 'pt-BR' })
    expect(filtered.sources.every((source: any) => source.language === 'pt-BR')).toBe(true)
    const one = filtered.sources.find((source: any) => source.id === 'custom-1')
    const two = filtered.sources.find((source: any) => source.id === 'custom-2')
    expect(one.isFollowed).toBe(true)
    expect(one.isBlocked).toBe(false)
    expect(two.isFollowed).toBe(false)
    expect(two.isBlocked).toBe(true)
  })

  it('preserves an explicitly empty followedSources list after onboarding', async () => {
    host.setStorage(
      'news_user_profile',
      makeProfile({ onboardingCompleted: true, followedSources: [], languages: ['pt-BR'] })
    )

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
    host.seed('feed_cache', article())
    host.setStorage(
      'news_user_profile',
      makeProfile({ interests: ['tecnologia'] })
    )

    const res = await runtime.executeTool('get_briefing', { limitPerTopic: 2 })
    expect(res.ok).toBe(true)
    expect(res.briefing.length).toBeGreaterThan(0)
  })

  it('prunes old articles from the cache and keeps fresh ones', async () => {
    const old = article({ id: 'old-1', publishedAt: Date.now() - 10 * 24 * 60 * 60 * 1000 })
    const fresh = article({ id: 'fresh-1', publishedAt: Date.now() })
    host.seed('feed_cache', old)
    host.seed('feed_cache', fresh)

    const res = await runtime.executeTool('prune_cache', { retentionDays: 3 })
    expect(res.ok).toBe(true)
    expect(host.getItem('feed_cache', 'old-1')).toBeUndefined()
    expect(host.getItem('feed_cache', 'fresh-1')).toBeDefined()
  })

  it('clears the cache and reports cache stats', async () => {
    const profile = makeProfile({ lastSyncAt: Date.now() })
    host.setStorage('news_user_profile', profile)
    host.seed('feed_cache', article())
    host.seed('saved_articles', { ...article({ id: 'saved-1' }), savedAt: Date.now() })

    // Loading the feed populates the in-memory cache first.
    await runtime.executeTool('get_feed', { limit: 10 })

    const before = await runtime.executeTool('get_cache_stats')
    expect(before).toEqual({
      ok: true,
      cachedCount: 1,
      savedCount: 1,
      retentionDays: 3,
      autoSyncIntervalMinutes: 15,
      lastSyncAt: profile.lastSyncAt
    })

    const cleared = await runtime.executeTool('clear_cache')
    expect(cleared.ok).toBe(true)
    expect(cleared.clearedCount).toBe(1)
    expect(host.tableSize('feed_cache')).toBe(0)
    expect(host.tableSize('saved_articles')).toBe(1)

    const after = await runtime.executeTool('get_cache_stats')
    expect(after.cachedCount).toBe(0)
    expect(after.savedCount).toBe(1)
  })

  it('returns ticker data with polls when configured', async () => {
    host.setStorage('news_user_profile', makeProfile({ tickerTypes: ['polls'] }))
    const pollArt = article({
      id: 'poll-1',
      title: 'Datafolha: pesquisa eleitoral aponta disputa acirrada',
      publishedAt: Date.now()
    })
    host.seed('feed_cache', pollArt)

    const res = await runtime.executeTool('get_ticker_data')
    expect(res.ok).toBe(true)
    expect(Array.isArray(res.items)).toBe(true)
    const hasPoll = res.items.some((i: any) => i.label === 'PESQUISA')
    expect(hasPoll).toBe(true)
    expect(fetch).not.toHaveBeenCalled()
  })
})
