import { beforeEach, describe, expect, it, vi } from 'vitest'

const shareState = vi.hoisted(() => ({
  enabled: true,
  open: vi.fn().mockResolvedValue({ shared: true })
}))

vi.mock('momai:sdk', () => ({
  default: {
    locale: 'pt-BR',
    get share() {
      return shareState.enabled ? { open: shareState.open, close: vi.fn() } : undefined
    }
  }
}))

import { renderToStaticMarkup } from 'react-dom/server'
import { NewsLead } from '../src/components/NewsLead'
import { NewsListItem } from '../src/components/NewsListItem'
import { ArticleReaderView } from '../src/components/ArticleReaderView'
import { ChatNewsCard } from '../src/components/ChatNewsCard'
import StoryCard from '../src/widgets/components/StoryCard'
import type { NewsArticle } from '../src/services/types'

const article: NewsArticle = {
  id: 'test-1',
  title: 'Novidades no MomAI',
  summary: 'Resumo sobre a nova funcionalidade',
  url: 'https://momai.dev/news/1',
  image: 'https://example.com/photo.jpg',
  publishedAt: Date.now(),
  categories: [],
  canonicalTopics: ['tecnologia'],
  sourceId: 'momai-blog',
  sourceName: 'MomAI Blog',
  language: 'pt-BR'
}

function getButtonTag(html: string, label: string): string {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = html.match(new RegExp(`<button[^>]*aria-label="${escaped}"[^>]*>`))
  if (!match) throw new Error(`button not found: ${label}`)
  return match[0]
}

describe('ArticleActions shared component', () => {
  beforeEach(() => {
    shareState.enabled = true
    shareState.open.mockReset()
    shareState.open.mockResolvedValue({ shared: true })
  })

  it('exposes aria-label and aria-pressed for like, dislike and save states', () => {
    const html = renderToStaticMarkup(
      <NewsLead
        article={article}
        isSaved={true}
        feedback="like"
        onToggleSave={() => {}}
        onArticleClick={() => {}}
      />
    )

    expect(getButtonTag(html, 'Gostei')).toContain('aria-pressed="true"')
    expect(getButtonTag(html, 'Não gostei')).toContain('aria-pressed="false"')
    expect(getButtonTag(html, 'Remover dos salvos')).toContain('aria-pressed="true"')
    expect(getButtonTag(html, 'Copiar link')).not.toContain('aria-pressed')
  })

  it('renders unpressed states when there is no feedback and the article is not saved', () => {
    const html = renderToStaticMarkup(
      <NewsListItem
        article={article}
        isSaved={false}
        onToggleSave={() => {}}
        onArticleClick={() => {}}
      />
    )

    expect(getButtonTag(html, 'Gostei')).toContain('aria-pressed="false"')
    expect(getButtonTag(html, 'Não gostei')).toContain('aria-pressed="false"')
    expect(getButtonTag(html, 'Salvar')).toContain('aria-pressed="false"')
    expect(html).toContain('aria-label="Compartilhar"')
  })

  it('shares the same actions in the reader view', () => {
    const html = renderToStaticMarkup(
      <ArticleReaderView
        article={article}
        isSaved={true}
        feedback="dislike"
        onToggleSave={() => {}}
        onBack={() => {}}
      />
    )

    expect(getButtonTag(html, 'Gostei')).toContain('aria-pressed="false"')
    expect(getButtonTag(html, 'Não gostei')).toContain('aria-pressed="true"')
    expect(getButtonTag(html, 'Remover dos salvos')).toContain('aria-pressed="true"')
    expect(html).toContain('aria-label="Compartilhar"')
  })

  it('hides share actions when the host has no share bridge', () => {
    shareState.enabled = false

    const leadHtml = renderToStaticMarkup(
      <NewsLead article={article} isSaved={false} onToggleSave={() => {}} onArticleClick={() => {}} />
    )
    const chatHtml = renderToStaticMarkup(<ChatNewsCard data={{ articles: [article] }} />)

    expect(leadHtml).not.toContain('aria-label="Compartilhar"')
    expect(chatHtml).not.toContain('aria-label="Compartilhar"')
  })
})

describe('keyboard article opening', () => {
  it('opens lead and list items from a real focusable overlay button', () => {
    const leadHtml = renderToStaticMarkup(
      <NewsLead article={article} isSaved={false} onToggleSave={() => {}} onArticleClick={() => {}} />
    )
    const listHtml = renderToStaticMarkup(
      <NewsListItem article={article} isSaved={false} onToggleSave={() => {}} onArticleClick={() => {}} />
    )

    for (const html of [leadHtml, listHtml]) {
      const trigger = getButtonTag(html, article.title)
      expect(trigger).toContain('type="button"')
      expect(trigger).toContain('data-article-trigger="test-1"')
      expect(trigger).toContain('absolute inset-0')
      expect(trigger).toContain('focus-visible:ring-2')
    }
  })

  it('reveals list actions on hover and keyboard focus-within instead of display:none', () => {
    const html = renderToStaticMarkup(
      <NewsListItem article={article} isSaved={false} onToggleSave={() => {}} onArticleClick={() => {}} />
    )

    expect(html).toContain('sm:group-hover:opacity-100')
    expect(html).toContain('sm:group-focus-within:opacity-100')
    expect(html).not.toContain('hidden group-hover:flex')
  })

  it('makes clickable StoryCard operable by keyboard and adds a focus ring', () => {
    const story = {
      id: 'story-1',
      title: 'EUA e China propõem regras de segurança para IA',
      source: 'INFOMONEY',
      image: 'https://example.com/photo.jpg',
      publishedAt: Date.now() - 2 * 60 * 60 * 1000
    }

    const interactive = renderToStaticMarkup(
      <StoryCard story={story} mode="row" thumbWidth={99} onClick={() => {}} />
    )
    const staticCard = renderToStaticMarkup(
      <StoryCard story={story} mode="row" thumbWidth={99} />
    )

    expect(interactive).toContain('role="button"')
    expect(interactive).toContain('tabindex="0"')
    expect(interactive).toContain('focus-visible:ring-2')
    expect(staticCard).not.toContain('role="button"')
    expect(staticCard).not.toContain('tabindex="0"')
  })
})
