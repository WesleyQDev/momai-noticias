import { describe, expect, it, vi } from 'vitest'

vi.mock('momai:sdk', () => ({
  default: {
    locale: 'pt-BR',
    api: { post: vi.fn() }
  }
}))

vi.mock('../src/services/api', () => ({
  newsApi: {
    getTickerData: vi.fn().mockResolvedValue({ ok: true, items: [] })
  }
}))

import { renderToStaticMarkup } from 'react-dom/server'
import { NewsFeed, partitionNewsFeed } from '../src/components/NewsFeed'
import { NewsHeader } from '../src/components/NewsHeader'
import type { NewsArticle } from '../src/services/types'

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

describe('NewsFeed layout without images', () => {
  it('keeps the rest of the feed in the main list and never repeats the lead', () => {
    const items = [article('a1'), article('a2'), article('a3')]
    const layout = partitionNewsFeed(items, true)

    expect(layout.lead?.id).toBe('a1')
    expect(layout.listArticles.map((item) => item.id)).toEqual(['a2', 'a3'])
    expect(layout.readAlso.map((item) => item.id)).toEqual(['a2', 'a3'])
    expect(layout.readAlso.some((item) => item.id === 'a1')).toBe(false)
  })

  it('prefers the first illustrated article as lead when one exists', () => {
    const items = [article('a1'), article('a2', { image: 'https://exemplo.com/foto.jpg' }), article('a3')]
    const layout = partitionNewsFeed(items, true)

    expect(layout.lead?.id).toBe('a2')
    expect(layout.listArticles.map((item) => item.id)).toEqual(['a1', 'a3'])
    expect(layout.readAlso.map((item) => item.id)).toEqual(['a1', 'a3'])
  })

  it('renders the list and the lead once in markup when no article has an image', () => {
    const items = [article('a1'), article('a2'), article('a3')]
    const markup = renderToStaticMarkup(
      <NewsFeed
        articles={items}
        savedArticleIds={new Set()}
        feedback={{}}
        isLoading={false}
        isSearching={false}
        searchQuery=""
        onToggleSave={() => {}}
        onFeedback={() => {}}
        onArticleClick={() => {}}
        onRefresh={() => {}}
        total={items.length}
      />
    )

    expect((markup.match(/<article/g) || []).length).toBe(3)
    expect((markup.match(/>Titulo a1</g) || []).length).toBe(1)
  })
})

describe('NewsHeader refresh on saved tab', () => {
  it('disables refresh while the saved tab is active', () => {
    const baseProps = {
      searchQuery: '',
      onSearchChange: () => {},
      onTabChange: () => {},
      onRefresh: () => {},
      isRefreshing: false,
      onOpenSettings: () => {},
      savedCount: 2
    }

    const savedMarkup = renderToStaticMarkup(<NewsHeader {...baseProps} activeTab="saved" />)
    const feedMarkup = renderToStaticMarkup(<NewsHeader {...baseProps} activeTab="paravoce" />)

    expect(savedMarkup).toContain('disabled=""')
    expect(feedMarkup).not.toContain('disabled=""')
  })
})
