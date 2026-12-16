// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getFeedMock, eventState } = vi.hoisted(() => ({
  getFeedMock: vi.fn(),
  eventState: { current: null as { onEvent?: (event: any) => void } | null }
}))

vi.mock('momai:events', () => ({
  useExtensionEvents: (options: { onEvent?: (event: any) => void }) => {
    eventState.current = options
  }
}))

vi.mock('../src/services/api', () => ({
  newsApi: {
    getFeed: getFeedMock
  }
}))

import { act, renderHook } from '@testing-library/react'
import { useFeedPagination, type PageResult } from '../src/hooks/useFeedPagination'
import type { NewsArticle } from '../src/services/types'

function article(id: string): NewsArticle {
  return {
    id,
    title: `Titulo ${id}`,
    url: `https://example.com/${id}`,
    summary: 'Resumo',
    publishedAt: Date.now(),
    categories: [],
    canonicalTopics: ['geral'],
    sourceId: 'fonte',
    sourceName: 'Fonte',
    language: 'pt-BR'
  }
}

describe('useFeedPagination', () => {
  beforeEach(() => {
    getFeedMock.mockReset()
    eventState.current = null
  })

  it('loads the first page with the expected session arguments', async () => {
    getFeedMock.mockResolvedValueOnce({
      ok: true,
      articles: [article('a1')],
      total: 31,
      cursor: 'cursor-1',
      offset: 0,
      syncing: false
    })

    const { result } = renderHook(() => useFeedPagination())
    let pageResult: PageResult | undefined
    await act(async () => {
      pageResult = await result.current.loadFirstPage({ topic: 'tecnologia' })
    })

    expect(pageResult?.ok).toBe(true)
    expect(getFeedMock).toHaveBeenCalledWith(
      expect.objectContaining({
        topic: 'tecnologia',
        limit: 15,
        session: true,
        offset: 0
      })
    )
    expect(result.current.articles.map((a) => a.id)).toEqual(['a1'])
    expect(result.current.page).toBe(1)
    expect(result.current.total).toBe(31)
    expect(result.current.pageCount).toBe(3)
    expect(result.current.isLoadingPage).toBe(false)
  })

  it('loads subsequent pages with the stored cursor and offset', async () => {
    getFeedMock.mockResolvedValueOnce({
      ok: true,
      articles: [article('a1')],
      total: 31,
      cursor: 'cursor-1',
      offset: 0,
      syncing: false
    })
    getFeedMock.mockResolvedValueOnce({
      ok: true,
      articles: [article('b1')],
      total: 31,
      cursor: 'cursor-1',
      offset: 15,
      syncing: false
    })

    const { result } = renderHook(() => useFeedPagination())
    await act(async () => {
      await result.current.loadFirstPage()
    })
    let pageResult: PageResult | undefined
    await act(async () => {
      pageResult = await result.current.goToPage(2)
    })

    expect(pageResult?.ok).toBe(true)
    expect(getFeedMock).toHaveBeenCalledTimes(2)
    expect(getFeedMock.mock.calls[1][0]).toEqual(
      expect.objectContaining({
        limit: 15,
        session: true,
        cursor: 'cursor-1',
        offset: 15
      })
    )
    expect(result.current.page).toBe(2)
    expect(result.current.articles.map((a) => a.id)).toEqual(['b1'])
  })

  it('replaces the feed with static search results', async () => {
    const { result } = renderHook(() => useFeedPagination())

    await act(async () => {
      result.current.setStatic([article('s1'), article('s2')], 7)
    })

    expect(result.current.articles.map((a) => a.id)).toEqual(['s1', 's2'])
    expect(result.current.total).toBe(7)
    expect(result.current.page).toBe(1)
    expect(result.current.pageCount).toBe(1)
    expect(getFeedMock).not.toHaveBeenCalled()
  })

  it('returns the error and clears the loading flag when the request fails', async () => {
    getFeedMock.mockResolvedValueOnce({ ok: false, error: 'boom' })
    const { result } = renderHook(() => useFeedPagination())

    let pageResult: PageResult | undefined
    await act(async () => {
      pageResult = await result.current.loadFirstPage()
    })

    expect(pageResult).toEqual({ ok: false, error: 'boom' })
    expect(result.current.isLoadingPage).toBe(false)
    expect(result.current.articles).toEqual([])
  })

  it('debounces feed update events and follows syncing responses', async () => {
    vi.useFakeTimers()
    try {
      getFeedMock.mockResolvedValueOnce({
        ok: true,
        articles: [article('a1')],
        total: 1,
        cursor: 'cursor-1',
        offset: 0,
        syncing: false
      })

      const { result } = renderHook(() => useFeedPagination())
      await act(async () => {
        await result.current.loadFirstPage()
      })
      expect(eventState.current?.onEvent).toBeTypeOf('function')

      getFeedMock.mockResolvedValueOnce({
        ok: true,
        articles: [article('a2')],
        total: 1,
        cursor: 'cursor-1',
        offset: 0,
        syncing: false
      })
      await act(async () => {
        eventState.current?.onEvent?.({ eventType: 'news_feed_updated' })
      })
      expect(getFeedMock).toHaveBeenCalledTimes(1)

      await act(async () => {
        await vi.advanceTimersByTimeAsync(400)
      })
      expect(getFeedMock).toHaveBeenCalledTimes(2)
      expect(result.current.articles.map((a) => a.id)).toEqual(['a2'])

      getFeedMock.mockResolvedValueOnce({
        ok: true,
        articles: [article('a3')],
        total: 1,
        cursor: 'cursor-1',
        offset: 0,
        syncing: true
      })
      getFeedMock.mockResolvedValueOnce({
        ok: true,
        articles: [article('a4')],
        total: 1,
        cursor: 'cursor-1',
        offset: 0,
        syncing: false
      })
      await act(async () => {
        eventState.current?.onEvent?.({ eventType: 'news_feed_updated' })
        await vi.advanceTimersByTimeAsync(400)
      })
      expect(getFeedMock).toHaveBeenCalledTimes(3)
      expect(result.current.syncing).toBe(true)

      await act(async () => {
        await vi.advanceTimersByTimeAsync(2500)
      })
      expect(result.current.syncing).toBe(false)
      expect(getFeedMock).toHaveBeenCalledTimes(4)
      expect(result.current.articles.map((a) => a.id)).toEqual(['a4'])
    } finally {
      vi.useRealTimers()
    }
  })

  // Known bug handled by T-FEED (UI-02): goToPage does not bump the request
  // sequence and abandoned requests can leave loading flags stuck.
  it.todo('ignores stale goToPage responses and clears abandoned loading flags (UI-02)')
})
