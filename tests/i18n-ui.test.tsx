import { afterEach, describe, expect, it, vi } from 'vitest'

const hoisted = vi.hoisted(() => ({
  sdk: { locale: 'pt-BR', media: undefined as { proxyUrl?: (remoteUrl: string) => string } | undefined }
}))

vi.mock('momai:sdk', () => ({ default: hoisted.sdk }))

import { renderToStaticMarkup } from 'react-dom/server'
import { ChatBriefingCard } from '../src/components/ChatBriefingCard'
import type { BriefingResponse, NewsArticle } from '../src/services/types'

function article(id: string): NewsArticle {
  return {
    id,
    title: `Titulo ${id}`,
    url: `https://exemplo.com/${id}`,
    summary: 'Resumo',
    publishedAt: Date.now(),
    categories: [],
    canonicalTopics: ['tecnologia'],
    sourceId: 'fonte-1',
    sourceName: 'Fonte',
    language: 'pt-BR'
  }
}

afterEach(() => {
  hoisted.sdk.locale = 'pt-BR'
})

describe('ChatBriefingCard localization', () => {
  it('formats the briefing date and topic label with the extension locale', () => {
    const generatedAt = Date.UTC(2026, 11, 14, 12, 0, 0)
    const data: BriefingResponse = {
      ok: true,
      generatedAt,
      directResponseCode: 'briefing_results',
      directResponseParams: { count: 1 },
      briefing: [
        {
          topic: 'tecnologia',
          articles: [article('a1')]
        }
      ]
    }

    hoisted.sdk.locale = 'en-US'
    const english = renderToStaticMarkup(<ChatBriefingCard data={data} />)
    expect(english).toContain(new Date(generatedAt).toLocaleDateString('en-US'))
    expect(english).toContain('Technology')
    expect(english).not.toContain('Tecnologia')

    hoisted.sdk.locale = 'pt-BR'
    const portuguese = renderToStaticMarkup(<ChatBriefingCard data={data} />)
    expect(portuguese).toContain(new Date(generatedAt).toLocaleDateString('pt-BR'))
    expect(portuguese).toContain('Tecnologia')

    hoisted.sdk.locale = 'es'
    const spanish = renderToStaticMarkup(<ChatBriefingCard data={data} />)
    expect(spanish).toContain('Tecnología')
  })

  it('falls back to a legacy topicLabel only when the topic key is unknown', () => {
    const data: BriefingResponse = {
      ok: true,
      generatedAt: Date.now(),
      briefing: [
        {
          topic: 'custom' as any,
          topicLabel: 'Legacy label',
          articles: [article('a2')]
        }
      ]
    }
    const markup = renderToStaticMarkup(<ChatBriefingCard data={data} />)
    expect(markup).toContain('Legacy label')
  })
})
