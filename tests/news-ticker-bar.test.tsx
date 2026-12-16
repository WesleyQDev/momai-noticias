// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getTickerDataMock } = vi.hoisted(() => ({
  getTickerDataMock: vi.fn()
}))

vi.mock('../src/services/api', () => ({
  newsApi: {
    getTickerData: getTickerDataMock
  }
}))

import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NewsTickerBar } from '../src/components/NewsTickerBar'
import type { NewsArticle } from '../src/services/types'

const articles: Record<string, NewsArticle> = {
  poll: {
    id: 'art-1',
    title: 'Datafolha aponta empate técnico na disputa',
    url: 'https://example.com/poll',
    summary: 'Pesquisa eleitoral',
    publishedAt: Date.now(),
    categories: [],
    canonicalTopics: ['politica'],
    sourceId: 'folha',
    sourceName: 'Folha',
    language: 'pt-BR'
  },
  urgent: {
    id: 'art-2',
    title: 'Banco Central anuncia nova taxa de juros',
    url: 'https://example.com/urgent',
    summary: 'Decisão do Copom',
    publishedAt: Date.now(),
    categories: [],
    canonicalTopics: ['economia'],
    sourceId: 'g1',
    sourceName: 'G1',
    language: 'pt-BR'
  }
}

const tickerItems = [
  {
    id: 'quote-USDBRL',
    type: 'quote' as const,
    label: 'DÓLAR',
    text: 'DÓLAR',
    value: 'R$ 5,68 (+0,35%)',
    direction: 'up' as const
  },
  {
    id: 'poll-art-1',
    type: 'poll' as const,
    label: 'PESQUISA',
    text: 'Datafolha aponta empate técnico na disputa',
    article: articles.poll
  },
  {
    id: 'urgent-art-2',
    type: 'urgent_news' as const,
    label: 'URGENTE',
    text: 'Banco Central anuncia nova taxa de juros',
    article: articles.urgent
  }
]

describe('NewsTickerBar component', () => {
  beforeEach(() => {
    getTickerDataMock.mockReset()
  })

  it('renders loaded items and handles quote and article clicks', async () => {
    getTickerDataMock.mockResolvedValue({ ok: true, items: tickerItems })
    const onArticleClick = vi.fn()
    const onQuoteClick = vi.fn()

    const { container } = render(
      <NewsTickerBar onArticleClick={onArticleClick} onQuoteClick={onQuoteClick} />
    )

    expect(container.innerHTML).toBe('')
    const region = await screen.findByRole('region', {
      name: 'Faixa de cotações e notícias urgentes'
    })
    expect(region.textContent).toContain('R$ 5,68')
    expect(region.textContent).toContain('Datafolha aponta empate técnico na disputa')
    expect(region.textContent).toContain('Banco Central anuncia nova taxa de juros')

    const quoteButton = screen.getAllByText('DÓLAR')[0].closest('button')
    expect(quoteButton).not.toBeNull()
    fireEvent.click(quoteButton as HTMLButtonElement)
    expect(onQuoteClick).toHaveBeenCalledWith('DÓLAR')

    const urgentButton = screen
      .getAllByText('Banco Central anuncia nova taxa de juros')[0]
      .closest('button')
    expect(urgentButton).not.toBeNull()
    fireEvent.click(urgentButton as HTMLButtonElement)
    expect(onArticleClick).toHaveBeenCalledWith(articles.urgent)
  })

  it('renders nothing when ticker data fails or returns no items', async () => {
    getTickerDataMock.mockResolvedValue({ ok: false, items: [] })

    const { container } = render(<NewsTickerBar />)

    await waitFor(() => expect(getTickerDataMock).toHaveBeenCalledTimes(1))
    expect(container.innerHTML).toBe('')
  })
})
