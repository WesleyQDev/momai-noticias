import { beforeEach, describe, expect, it, vi } from 'vitest'

const hoisted = vi.hoisted(() => ({
  sdk: {
    locale: 'pt-BR',
    media: undefined as { proxyUrl?: (remoteUrl: string) => string } | undefined
  }
}))

vi.mock('momai:sdk', () => ({ default: hoisted.sdk }))

import { renderToStaticMarkup } from 'react-dom/server'
import StoryCard from '../src/widgets/components/StoryCard'
import { ChatBriefingCard } from '../src/components/ChatBriefingCard'
import { ChatNewsCard } from '../src/components/ChatNewsCard'
import type { BriefingResponse, NewsArticle } from '../src/services/types'

const RAW_IMAGE = 'https://example.com/wp-content/uploads/2024/foto-340x191.jpg'
const UPGRADED_IMAGE = 'https://example.com/wp-content/uploads/2024/foto.jpg'

function proxyUrl(remoteUrl: string): string {
  return `http://127.0.0.1:8050/media/image-proxy?url=${encodeURIComponent(remoteUrl)}`
}

function article(id: string, overrides: Partial<NewsArticle> = {}): NewsArticle {
  return {
    id,
    title: `Titulo ${id}`,
    url: `https://exemplo.com/${id}`,
    summary: 'Resumo',
    publishedAt: Date.now(),
    categories: [],
    canonicalTopics: ['geral'],
    sourceId: `fonte-${id}`,
    sourceName: 'Fonte',
    language: 'pt-BR',
    ...overrides
  }
}

describe('proxied image urls in rendered cards', () => {
  beforeEach(() => {
    hoisted.sdk.media = { proxyUrl }
  })

  it('renders the proxied src in StoryCard when the host exposes proxyUrl', () => {
    const markup = renderToStaticMarkup(
      <StoryCard
        story={{ id: 'story-1', title: 'Noticia', source: 'Fonte', image: RAW_IMAGE, publishedAt: Date.now() }}
        mode="row"
        thumbWidth={99}
      />
    )

    expect(markup).toContain(proxyUrl(UPGRADED_IMAGE))
    expect(markup).not.toContain(RAW_IMAGE)
  })

  it('renders the upgraded raw src in StoryCard when proxyUrl is absent (old host)', () => {
    hoisted.sdk.media = undefined
    const markup = renderToStaticMarkup(
      <StoryCard
        story={{ id: 'story-1', title: 'Noticia', source: 'Fonte', image: RAW_IMAGE, publishedAt: Date.now() }}
        mode="row"
        thumbWidth={99}
      />
    )

    expect(markup).toContain(UPGRADED_IMAGE)
    expect(markup).not.toContain('image-proxy')
  })

  it('renders the proxied src in ChatBriefingCard when the host exposes proxyUrl', () => {
    const data: BriefingResponse = {
      ok: true,
      generatedAt: Date.now(),
      briefing: [
        {
          topic: 'tecnologia',
          topicLabel: 'Tecnologia',
          articles: [article('a1', { image: RAW_IMAGE })]
        }
      ]
    }

    const markup = renderToStaticMarkup(<ChatBriefingCard data={data} />)

    expect(markup).toContain(proxyUrl(UPGRADED_IMAGE))
    expect(markup).not.toContain(RAW_IMAGE)
  })

  it('renders the upgraded raw src in ChatBriefingCard when proxyUrl is absent (old host)', () => {
    hoisted.sdk.media = undefined
    const data: BriefingResponse = {
      ok: true,
      generatedAt: Date.now(),
      briefing: [
        {
          topic: 'tecnologia',
          topicLabel: 'Tecnologia',
          articles: [article('a1', { image: RAW_IMAGE })]
        }
      ]
    }

    const markup = renderToStaticMarkup(<ChatBriefingCard data={data} />)

    expect(markup).toContain(UPGRADED_IMAGE)
    expect(markup).not.toContain('image-proxy')
  })

  it('renders the proxied src in ChatNewsCard when the host exposes proxyUrl', () => {
    const markup = renderToStaticMarkup(
      <ChatNewsCard data={{ articles: [article('n1', { image: RAW_IMAGE })] }} />
    )

    expect(markup).toContain(proxyUrl(UPGRADED_IMAGE))
    expect(markup).not.toContain(RAW_IMAGE)
  })
})
