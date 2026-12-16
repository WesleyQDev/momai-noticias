import { describe, expect, it, vi } from 'vitest'

vi.mock('momai:sdk', () => ({
  default: {
    locale: 'pt-BR'
  }
}))

import { renderToStaticMarkup } from 'react-dom/server'
import { NewsFeed } from '../src/components/NewsFeed'
import { NewsHeader } from '../src/components/NewsHeader'
import { NewsReadAlso } from '../src/components/NewsReadAlso'
import type { NewsArticle } from '../src/services/types'

const article: NewsArticle = {
  id: 'a1',
  title: 'Título de teste',
  summary: 'Resumo',
  url: 'https://momai.dev/news/a1',
  publishedAt: Date.now(),
  categories: [],
  canonicalTopics: ['tecnologia'],
  sourceId: 'src',
  sourceName: 'Fonte',
  language: 'pt-BR'
}

describe('NewsFeed live regions and busy state', () => {
  it('announces the loading skeleton with role=status and aria-busy', () => {
    const html = renderToStaticMarkup(
      <NewsFeed
        articles={[]}
        savedArticleIds={new Set()}
        feedback={{}}
        isLoading={true}
        isSearching={false}
        searchQuery=""
        onToggleSave={() => {}}
        onFeedback={() => {}}
        onArticleClick={() => {}}
        onRefresh={() => {}}
      />
    )

    expect(html).toContain('role="status"')
    expect(html).toContain('aria-live="polite"')
    expect(html).toContain('aria-busy="true"')
    expect(html).toContain('Carregando as principais notícias...')
  })

  it('announces empty results as a polite status', () => {
    const html = renderToStaticMarkup(
      <NewsFeed
        articles={[]}
        savedArticleIds={new Set()}
        feedback={{}}
        isLoading={false}
        isSearching={true}
        searchQuery="nada"
        onToggleSave={() => {}}
        onFeedback={() => {}}
        onArticleClick={() => {}}
        onRefresh={() => {}}
      />
    )

    expect(html).toContain('role="status"')
    expect(html).toContain('aria-live="polite"')
  })

  it('announces feed syncing and loading more with live status regions', () => {
    const html = renderToStaticMarkup(
      <NewsFeed
        articles={[article]}
        savedArticleIds={new Set()}
        feedback={{}}
        isLoading={false}
        isSearching={false}
        searchQuery=""
        onToggleSave={() => {}}
        onFeedback={() => {}}
        onArticleClick={() => {}}
        onRefresh={() => {}}
        isSyncing={true}
        isLoadingPage={true}
        onPageChange={() => {}}
      />
    )

    expect(html).toContain('Buscando notícias novas...')
    expect(html).toContain('Carregando mais notícias...')
    expect(html).toContain('role="status"')
  })
})

describe('NewsHeader accessible controls', () => {
  it('labels search, clear, refresh, saved and settings controls with states', () => {
    const html = renderToStaticMarkup(
      <NewsHeader
        searchQuery="tecnologia"
        onSearchChange={() => {}}
        activeTab="saved"
        onTabChange={() => {}}
        onRefresh={() => {}}
        isRefreshing={true}
        onOpenSettings={() => {}}
        savedCount={3}
      />
    )

    expect(html).toContain('role="search"')
    expect(html).toContain('aria-label="Buscar notícias, artigos ou temas..."')
    expect(html).toContain('aria-label="Limpar busca"')
    expect(html).toContain('aria-label="Atualizando notícias..."')
    expect(html).toContain('aria-busy="true"')
    expect(html).toContain('aria-label="Salvos (3)"')
    expect(html).toContain('aria-current="page"')
    expect(html).toContain('aria-label="Fontes e Preferências"')
    expect(html).toContain('data-settings-trigger')
    expect(html).toContain('role="status"')
  })

  it('marks the active section with aria-current', () => {
    const html = renderToStaticMarkup(
      <NewsHeader
        searchQuery=""
        onSearchChange={() => {}}
        activeTab="tecnologia"
        onTabChange={() => {}}
        onRefresh={() => {}}
        isRefreshing={false}
        onOpenSettings={() => {}}
        savedCount={0}
      />
    )

    expect(html).toContain('<nav aria-label="Notícias"')
    expect(html).toContain('aria-current="page"')
    expect(html).toContain('Tecnologia')
  })
})

describe('NewsReadAlso keyboard links', () => {
  it('renders real buttons with focus ring and focus-return markers', () => {
    const html = renderToStaticMarkup(
      <NewsReadAlso articles={[article]} onArticleClick={() => {}} />
    )

    expect(html).toContain('type="button"')
    expect(html).toContain('data-article-trigger="a1"')
    expect(html).toContain('focus-visible:ring-2')
    expect(html).toContain('Título de teste')
  })
})
