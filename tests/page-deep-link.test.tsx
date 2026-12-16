// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { newsApiMock } = vi.hoisted(() => ({
  newsApiMock: {
    getFeed: vi.fn(),
    searchNews: vi.fn(),
    listSources: vi.fn(),
    addCustomSource: vi.fn(),
    discoverFeed: vi.fn(),
    checkArticleEmbed: vi.fn(),
    saveArticle: vi.fn(),
    removeSavedArticle: vi.fn(),
    listSavedArticles: vi.fn(),
    getProfile: vi.fn(),
    updateProfile: vi.fn(),
    recordInteraction: vi.fn(),
    getFeedFeedback: vi.fn(),
    setArticleFeedback: vi.fn(),
    refreshFeeds: vi.fn(),
    getTickerData: vi.fn()
  }
}))

vi.mock('../src/services/api', () => ({
  newsApi: newsApiMock
}))

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NewsPage } from '../src/page'
import { DEFAULT_USER_PROFILE, type NewsArticle } from '../src/services/types'

function article(id: string, title: string): NewsArticle {
  return {
    id,
    title,
    url: `https://example.com/${id}`,
    summary: `Resumo ${id}`,
    image: 'https://example.com/photo.jpg',
    publishedAt: Date.now(),
    categories: [],
    canonicalTopics: ['tecnologia'],
    sourceId: 'tecnoblog',
    sourceName: 'Tecnoblog',
    language: 'pt-BR'
  }
}

const feedArticle = article('feed-1', 'Manchete do feed inicial')

beforeEach(() => {
  for (const mock of Object.values(newsApiMock)) mock.mockReset()
  newsApiMock.getProfile.mockResolvedValue({
    ok: true,
    profile: {
      ...DEFAULT_USER_PROFILE,
      onboardingCompleted: true,
      languages: ['pt-BR'],
      followedSources: ['g1-geral', 'tecnoblog']
    }
  })
  newsApiMock.listSources.mockResolvedValue({ ok: true, sources: [] })
  newsApiMock.listSavedArticles.mockResolvedValue({ ok: true, articles: [], total: 0 })
  newsApiMock.getFeedFeedback.mockResolvedValue({ ok: true, feedback: {} })
  newsApiMock.getTickerData.mockResolvedValue({ ok: true, items: [], updatedAt: Date.now() })
  newsApiMock.getFeed.mockResolvedValue({
    ok: true,
    articles: [feedArticle],
    total: 1,
    cursor: 'cursor-feed',
    offset: 0,
    syncing: false
  })
  newsApiMock.searchNews.mockResolvedValue({ ok: true, articles: [], total: 0 })
  newsApiMock.refreshFeeds.mockResolvedValue({ ok: true, totalArticles: 1 })
  newsApiMock.recordInteraction.mockResolvedValue({ ok: true })
  newsApiMock.setArticleFeedback.mockResolvedValue({ ok: true })
  newsApiMock.checkArticleEmbed.mockResolvedValue({ ok: true, embeddable: true })
})

describe('NewsPage deep links and events', () => {
  it('opens a pending article from sessionStorage and closes it with Escape', async () => {
    const pending = article('pending-1', 'Matéria aberta por deep link')
    sessionStorage.setItem('momai_noticias_pending_article', JSON.stringify(pending))

    render(<NewsPage />)

    expect(await screen.findByText(pending.title)).toBeTruthy()
    expect(sessionStorage.getItem('momai_noticias_pending_article')).toBeNull()
    expect(newsApiMock.getFeed).toHaveBeenCalled()

    fireEvent.keyDown(window, { key: 'Escape' })

    await waitFor(() => expect(screen.queryByText(pending.title)).toBeNull())
    expect(await screen.findByText(feedArticle.title)).toBeTruthy()
  })

  it('opens an article dispatched through momai_noticias_open_article', async () => {
    render(<NewsPage />)
    expect(await screen.findByText(feedArticle.title)).toBeTruthy()

    const opened = article('event-1', 'Matéria aberta por evento')
    act(() => {
      window.dispatchEvent(
        new CustomEvent('momai_noticias_open_article', { detail: { article: opened } })
      )
    })

    expect(await screen.findByText(opened.title)).toBeTruthy()
  })

  it('opens and closes the reader from sidebar navigation events', async () => {
    render(<NewsPage />)
    expect(await screen.findByText(feedArticle.title)).toBeTruthy()

    const sidebarArticle = article('sidebar-1', 'Matéria aberta pela sidebar')
    act(() => {
      window.dispatchEvent(
        new CustomEvent('momai:sidebar-click', {
          detail: {
            path: '/extensions/momai-noticias',
            state: { article: sidebarArticle }
          }
        })
      )
    })
    expect(await screen.findByText(sidebarArticle.title)).toBeTruthy()

    act(() => {
      window.dispatchEvent(
        new CustomEvent('momai:sidebar-click', {
          detail: { path: '/extensions/momai-noticias' }
        })
      )
    })
    await waitFor(() => expect(screen.queryByText(sidebarArticle.title)).toBeNull())
    expect(await screen.findByText(feedArticle.title)).toBeTruthy()
  })
})
