// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { NewsFeed } from '../src/components/NewsFeed'
import type { NewsArticle } from '../src/services/types'

function article(id: string, title: string): NewsArticle {
  return {
    id,
    title,
    url: `https://example.com/${id}`,
    summary: `Resumo ${id}`,
    publishedAt: Date.now(),
    categories: [],
    canonicalTopics: ['geral'],
    sourceId: 'fonte',
    sourceName: 'Fonte',
    language: 'pt-BR'
  }
}

const articles = [
  article('a1', 'Manchete sem imagem 1'),
  article('a2', 'Manchete sem imagem 2'),
  article('a3', 'Manchete sem imagem 3')
]

describe('NewsFeed without images', () => {
  it('renders imageless articles and keeps click navigation working', () => {
    const onArticleClick = vi.fn()
    const { container } = render(
      <NewsFeed
        articles={articles}
        savedArticleIds={new Set()}
        feedback={{}}
        isLoading={false}
        isSearching={false}
        searchQuery=""
        onToggleSave={() => {}}
        onFeedback={() => {}}
        onArticleClick={onArticleClick}
        onRefresh={() => {}}
        total={articles.length}
      />
    )

    expect(container.querySelectorAll('img')).toHaveLength(0)
    expect(screen.getAllByText(articles[0].title).length).toBeGreaterThan(0)
    expect(screen.getAllByText(articles[1].title).length).toBeGreaterThan(0)
    expect(screen.getAllByText(articles[2].title).length).toBeGreaterThan(0)

    const leadTitle = screen.getAllByRole('heading', { name: articles[0].title })[0]
    fireEvent.click(leadTitle)
    expect(onArticleClick).toHaveBeenCalledWith(articles[0])

    onArticleClick.mockClear()
    const readAlsoItem = screen.getAllByRole('button', { name: new RegExp(articles[1].title) })[0]
    fireEvent.click(readAlsoItem)
    expect(onArticleClick).toHaveBeenCalledWith(articles[1])
  })

  // Known bug handled by T-FEED (UI-10): with no images in the feed, the main
  // list is derived only from articles with an image and becomes empty, while
  // the lead is repeated in "Leia também".
  it.todo('keeps imageless articles in the main list and out of read-also (UI-10)')
})
