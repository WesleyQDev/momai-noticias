import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('momai:events', () => ({
  useExtensionEvents: () => {}
}))

vi.mock('../src/services/api', () => ({
  newsApi: {
    getFeed: vi.fn()
  }
}))

import { renderToStaticMarkup } from 'react-dom/server'
import { newsApi } from '../src/services/api'
import type { NewsArticle } from '../src/services/types'
import {
  MAX_PAGE_CACHE_ENTRIES,
  MAX_STATIC_ARTICLES,
  MAX_TOPIC_CACHE_ENTRIES,
  useFeedPagination,
  type PageResult
} from '../src/hooks/useFeedPagination'

function article(id: string): NewsArticle {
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
    language: 'pt-BR'
  }
}

type HookApi = ReturnType<typeof useFeedPagination>

let hookApi: HookApi

function Harness() {
  hookApi = useFeedPagination()
  return null
}

const getFeed = vi.mocked(newsApi.getFeed)

describe('useFeedPagination cache bounds (UI-18)', () => {
  beforeEach(() => {
    getFeed.mockReset()
    getFeed.mockImplementation(async (params: Parameters<typeof newsApi.getFeed>[0] = {}) => {
      const topic = params.topic || 'paravoce'
      const offset = params.offset || 0
      return {
        ok: true,
        articles: [article(`${topic}@${offset}`)],
        total: 100,
        cursor: `cursor-${topic}`,
        offset
      } as Awaited<ReturnType<typeof newsApi.getFeed>>
    })
    renderToStaticMarkup(<Harness />)
  })

  it('exposes finite cache bounds', () => {
    expect(MAX_TOPIC_CACHE_ENTRIES).toBeGreaterThan(0)
    expect(MAX_PAGE_CACHE_ENTRIES).toBeGreaterThanOrEqual(MAX_TOPIC_CACHE_ENTRIES)
    expect(MAX_STATIC_ARTICLES).toBeGreaterThan(0)
  })

  it('evicts the oldest topic together with its pages (LRU coherence)', async () => {
    const first: Array<() => Promise<PageResult>> = [
      () => hookApi.loadFirstPage({ topic: 'a' }),
      () => hookApi.goToPage(2),
      () => hookApi.goToPage(1)
    ]
    for (const step of first) await step()
    // a:1 fetched, a:2 fetched, a:1 served from the page cache.
    expect(getFeed).toHaveBeenCalledTimes(2)

    for (const topic of ['b', 'c', 'd', 'e']) {
      await hookApi.loadFirstPage({ topic })
    }
    // Four newer topics pushed 'a' out of the topic cache (bound is 4).
    expect(getFeed).toHaveBeenCalledTimes(6)

    // 'a' must refetch: its pages were evicted along with the topic entry,
    // so the page cache cannot resurrect the stale first page.
    await hookApi.loadFirstPage({ topic: 'a' })
    expect(getFeed).toHaveBeenCalledTimes(7)
  })
})
