import { describe, expect, it, vi } from 'vitest'

vi.mock('momai:sdk', () => ({ default: { locale: 'pt-BR' } }))

import { renderToStaticMarkup } from 'react-dom/server'
import { SavedArticlesView, SAVED_ARTICLES_PAGE_SIZE } from '../src/components/SavedArticlesView'
import type { SavedArticle } from '../src/services/types'

function savedArticle(id: string): SavedArticle {
  return {
    id,
    title: `Titulo salvo ${id}`,
    url: `https://exemplo.com/${id}`,
    summary: 'Resumo',
    publishedAt: Date.now(),
    categories: [],
    canonicalTopics: ['geral'],
    sourceId: 'fonte',
    sourceName: 'Fonte',
    language: 'pt-BR',
    savedAt: Date.now()
  }
}

function countOccurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1
}

describe('SavedArticlesView incremental rendering (UI-18)', () => {
  it('renders only the first window when there are more saved articles than one page', () => {
    const total = SAVED_ARTICLES_PAGE_SIZE + 5
    const articles = Array.from({ length: total }, (_, i) => savedArticle(`s${i}`))

    const markup = renderToStaticMarkup(
      <SavedArticlesView articles={articles} onRemoveSaved={() => {}} onArticleClick={() => {}} />
    )

    expect(countOccurrences(markup, 'Titulo salvo s')).toBeGreaterThan(0)
    expect(markup).toContain('Titulo salvo s0')
    expect(markup).toContain(`Titulo salvo s${SAVED_ARTICLES_PAGE_SIZE - 1}`)
    expect(markup).not.toContain(`Titulo salvo s${SAVED_ARTICLES_PAGE_SIZE}`)
    // Full total stays visible in the header, and a "view more" control appears.
    expect(markup).toContain(`${total} notícias`)
    expect(markup).toContain('Ver mais notícias')
  })

  it('renders everything without the control when the list fits one page', () => {
    const articles = [savedArticle('a'), savedArticle('b')]

    const markup = renderToStaticMarkup(
      <SavedArticlesView articles={articles} onRemoveSaved={() => {}} onArticleClick={() => {}} />
    )

    expect(markup).toContain('Titulo salvo a')
    expect(markup).toContain('Titulo salvo b')
    expect(markup).not.toContain('Ver mais notícias')
  })

  it('keeps the empty state when nothing is saved', () => {
    const markup = renderToStaticMarkup(
      <SavedArticlesView articles={[]} onRemoveSaved={() => {}} onArticleClick={() => {}} />
    )

    expect(markup).toContain('Você ainda não tem notícias salvas')
  })
})
