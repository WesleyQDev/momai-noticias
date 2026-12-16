import { describe, expect, it } from 'vitest'
import { isExtensionEventType } from '../src/services/extension-events'
import {
  addSavedArticleIds,
  applyFeedbackValue,
  isArticleSaved,
  nextFeedbackValue,
  prependSavedArticle,
  removeSavedArticle,
  removeSavedArticleIds
} from '../src/services/article-state'
import {
  feedRequestKey,
  isFeedRequestCurrent,
  normalizeFeedTopic
} from '../src/services/feed-request'
import { panelDayKey, resolvePanelFeedResult } from '../src/services/panel-state'
import type { NewsArticle, SavedArticle } from '../src/services/types'

function article(id: string, overrides: Partial<NewsArticle> = {}): NewsArticle {
  return {
    id,
    title: `Titulo ${id}`,
    url: `https://exemplo.com/${id}`,
    summary: 'Resumo',
    publishedAt: Date.now(),
    categories: [],
    canonicalTopics: ['geral'],
    sourceId: 'fonte',
    sourceName: 'Fonte',
    language: 'pt-BR',
    ...overrides
  }
}

describe('extension events contract', () => {
  it('accepts only events whose eventType matches the expected type', () => {
    expect(isExtensionEventType({ eventType: 'news_article_saved', data: {} }, 'news_article_saved')).toBe(true)
    expect(isExtensionEventType({ eventType: 'news_feed_updated' }, 'news_article_saved')).toBe(false)
    expect(isExtensionEventType({ eventType: 'widget_activated' }, 'news_feed_updated')).toBe(false)
    expect(isExtensionEventType(null, 'news_article_saved')).toBe(false)
    expect(isExtensionEventType('news_article_saved', 'news_article_saved')).toBe(false)
  })
})

describe('saved article state helpers', () => {
  it('dedupes prepends by id or url', () => {
    const first = article('a1')
    const initial = prependSavedArticle([], first, 100)
    expect(initial).toHaveLength(1)
    expect(initial[0].savedAt).toBe(100)

    const duplicateById = prependSavedArticle(initial, { ...first, url: 'https://outro.com' }, 200)
    expect(duplicateById).toBe(initial)

    const duplicateByUrl = prependSavedArticle(
      initial,
      article('outro-id', { url: first.url }),
      300
    )
    expect(duplicateByUrl).toBe(initial)

    const second = prependSavedArticle(initial, article('a2'), 400)
    expect(second.map((item) => item.id)).toEqual(['a2', 'a1'])
  })

  it('tracks and removes saved ids and list entries by id or url', () => {
    const item = article('a1')
    let ids = addSavedArticleIds(new Set<string>(), item)
    expect(isArticleSaved(ids, item)).toBe(true)
    expect(isArticleSaved(ids, { ...item, id: 'other' })).toBe(true)

    const list: SavedArticle[] = [{ ...item, savedAt: 1 }]
    expect(removeSavedArticle(list, { ...item, id: 'other' })).toEqual([])

    ids = removeSavedArticleIds(ids, { ...item, id: 'other', url: 'https://outro.com' })
    expect(isArticleSaved(ids, item)).toBe(true)
    ids = removeSavedArticleIds(ids, item)
    expect(isArticleSaved(ids, item)).toBe(false)
  })
})

describe('feedback state helpers', () => {
  it('toggles like/dislike and clears on repeated choice', () => {
    expect(nextFeedbackValue(undefined, 'like')).toBe('like')
    expect(nextFeedbackValue('like', 'like')).toBeNull()
    expect(nextFeedbackValue('like', 'dislike')).toBe('dislike')
  })

  it('applies optimistic values and rolls back functionally', () => {
    const initial = { a1: 'like' as const }
    const optimistic = applyFeedbackValue(initial, 'a1', 'dislike')
    expect(optimistic).toEqual({ a1: 'dislike' })
    expect(initial).toEqual({ a1: 'like' })

    const rolledBack = applyFeedbackValue(optimistic, 'a1', 'like')
    expect(rolledBack).toEqual({ a1: 'like' })

    const cleared = applyFeedbackValue(rolledBack, 'a1', null)
    expect(cleared).toEqual({})
  })
})

describe('feed request snapshot helpers', () => {
  it('keys requests by normalized topic and trimmed query', () => {
    expect(feedRequestKey('paravoce', '  eleicao  ')).toBe('paravoce\u0000eleicao')
    expect(feedRequestKey('paravoce', '')).not.toBe(feedRequestKey('tecnologia', ''))
    expect(normalizeFeedTopic('paravoce')).toBeUndefined()
    expect(normalizeFeedTopic('geral')).toBeUndefined()
    expect(normalizeFeedTopic('tecnologia')).toBe('tecnologia')
  })

  it('rejects stale tokens, topics and queries', () => {
    expect(isFeedRequestCurrent(2, 2, 'tecnologia', 'tecnologia', 'ia', ' ia ')).toBe(true)
    expect(isFeedRequestCurrent(1, 2, 'tecnologia', 'tecnologia', 'ia', 'ia')).toBe(false)
    expect(isFeedRequestCurrent(2, 2, 'tecnologia', 'economia', 'ia', 'ia')).toBe(false)
    expect(isFeedRequestCurrent(2, 2, 'tecnologia', 'tecnologia', 'ia', 'outra')).toBe(false)
  })
})

describe('panel feed helpers', () => {
  it('derives a stable UTC day key for the panel seed', () => {
    expect(panelDayKey(new Date('2026-12-16T23:59:59.000Z'))).toBe('2026-12-16')
  })

  it('distinguishes feed errors from an empty successful response', () => {
    const empty = resolvePanelFeedResult({ ok: true, articles: [] }, 'fallback')
    expect(empty).toEqual({ ok: true, articles: [], error: null })

    const failed = resolvePanelFeedResult({ ok: false, error: 'offline' }, 'fallback')
    expect(failed).toEqual({ ok: false, articles: [], error: 'offline' })

    const fallback = resolvePanelFeedResult(undefined, 'fallback')
    expect(fallback).toEqual({ ok: false, articles: [], error: 'fallback' })
  })
})
