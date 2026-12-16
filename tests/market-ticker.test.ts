import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  extractTickerArticles,
  buildTickerFeed,
  fetchMarketQuotes,
  fetchMarketQuotesSnapshot,
  resetMarketCacheForTesting,
  summarizePollHeadline,
  type MarketQuote
} from '../src/services/market-ticker'
import type { NewsArticle } from '../src/services/types'

describe('market-ticker service', () => {
  beforeEach(() => {
    resetMarketCacheForTesting()
    vi.restoreAllMocks()
  })

  const mockArticles: NewsArticle[] = [
    {
      id: 'art-1',
      title: 'Datafolha: Nunes tem 51% e Boulos tem 40% na disputa pela prefeitura',
      url: 'https://noticias.example/pesquisa',
      summary: 'Datafolha divulga números atualizados da disputa.',
      publishedAt: Date.now() - 3600000,
      categories: ['politica'],
      canonicalTopics: ['politica'],
      sourceId: 'g1',
      sourceName: 'G1',
      language: 'pt-BR'
    },
    {
      id: 'art-2',
      title: 'Urgente: Banco Central eleva taxa Selic para controlar inflação',
      url: 'https://noticias.example/selic',
      summary: 'Copom decide ajuste na taxa básica de juros.',
      publishedAt: Date.now() - 1800000,
      categories: ['economia'],
      canonicalTopics: ['economia'],
      sourceId: 'folha',
      sourceName: 'Folha',
      language: 'pt-BR'
    },
    {
      id: 'art-3',
      title: 'Telescópio James Webb descobre galáxia mais distante já observada',
      url: 'https://noticias.example/astronomia',
      summary: 'Astrônomos comemoram avanço na observação espacial.',
      publishedAt: Date.now() - 7200000,
      categories: ['ciencia'],
      canonicalTopics: ['ciencia'],
      sourceId: 'bbc',
      sourceName: 'BBC Brasil',
      language: 'pt-BR'
    }
  ]

  it('extracts election poll articles with a localizable label key and summarized values', () => {
    const items = extractTickerArticles(mockArticles)
    const pollItem = items.find((i) => i.type === 'poll')
    expect(pollItem).toBeDefined()
    expect(pollItem?.labelKey).toBe('app.ticker.poll')
    expect(pollItem?.label).toBeUndefined()
    expect(pollItem?.text).toBe('DATAFOLHA: NUNES 51% X BOULOS 40%')
    expect(pollItem?.articleId).toBe('art-1')
  })

  it('summarizes various poll headline formats down to institute and percentages', () => {
    const poll1: NewsArticle = {
      id: 'p1',
      title: 'Pesquisa Quaest aponta 48% a 42% no segundo turno',
      url: '',
      summary: '',
      publishedAt: Date.now(),
      categories: [],
      canonicalTopics: ['politica'],
      sourceId: 'uol',
      sourceName: 'UOL',
      language: 'pt-BR'
    }
    expect(summarizePollHeadline(poll1)).toBe('QUAEST: 48% X 42%')

    const poll2: NewsArticle = {
      id: 'p2',
      title: 'Paraná Pesquisas em Curitiba mostra candidato com 54% dos votos válidos',
      url: '',
      summary: '',
      publishedAt: Date.now(),
      categories: [],
      canonicalTopics: ['politica'],
      sourceId: 'g1',
      sourceName: 'G1',
      language: 'pt-BR'
    }
    expect(summarizePollHeadline(poll2)).toBe('PARANÁ PESQUISAS: 54%')
  })

  it('extracts urgent articles with a localizable breaking label key', () => {
    const items = extractTickerArticles(mockArticles)
    const urgentItem = items.find((i) => i.type === 'urgent_news')
    expect(urgentItem).toBeDefined()
    expect(urgentItem?.labelKey).toBe('app.ticker.urgent')
    expect(urgentItem?.label).toBeUndefined()
    expect(urgentItem?.text).toContain('Selic')
    expect(urgentItem?.articleId).toBe('art-2')
  })

  it('extracts general headlines when no urgent articles match', () => {
    const plainArticle: NewsArticle = {
      id: 'plain-1',
      title: 'Festival gastronômico reúne chefs no parque da cidade',
      url: 'https://noticias.example/festival',
      summary: 'Evento acontece no próximo final de semana.',
      publishedAt: Date.now(),
      categories: ['cultura'],
      canonicalTopics: ['cultura'],
      sourceId: 'uol',
      sourceName: 'UOL',
      language: 'pt-BR'
    }

    const items = extractTickerArticles([plainArticle])
    expect(items).toHaveLength(1)
    expect(items[0].type).toBe('headline')
    expect(items[0].labelKey).toBe('app.ticker.headline')
    expect(items[0].label).toBeUndefined()
  })

  it('builds an alternating feed of quotes and news items', () => {
    const quotes: MarketQuote[] = [
      {
        symbol: 'USDBRL',
        labelKey: 'app.ticker.quotes.usdbrl',
        price: 'R$ 5,68',
        changePercent: 0.35,
        direction: 'up'
      },
      {
        symbol: 'IBOVESPA',
        labelKey: 'app.ticker.quotes.ibovespa',
        price: '131.250 pts',
        changePercent: -0.42,
        direction: 'down'
      }
    ]

    const newsItems = extractTickerArticles(mockArticles)
    const feed = buildTickerFeed(quotes, newsItems)

    expect(feed.length).toBeGreaterThanOrEqual(4)
    // First item is quote
    expect(feed[0].type).toBe('quote')
    expect(feed[0].symbol).toBe('USDBRL')
    expect(feed[0].labelKey).toBe('app.ticker.quotes.usdbrl')
    expect(feed[0].label).toBeUndefined()
    // Second item is news
    expect(feed[1].type).not.toBe('quote')
    // Third item is quote
    expect(feed[2].type).toBe('quote')
    expect(feed[2].symbol).toBe('IBOVESPA')
    expect(feed[2].labelKey).toBe('app.ticker.quotes.ibovespa')
  })

  it('fetches market quotes with graceful fallback when network fails', async () => {
    const failingFetch = vi.fn().mockRejectedValue(new Error('offline'))
    vi.stubGlobal('fetch', failingFetch)

    const quotes = await fetchMarketQuotes(100)

    expect(quotes).toEqual([])
    expect(failingFetch).toHaveBeenCalledTimes(2)
  })

  it('parses AwesomeAPI JSON payload correctly when fetch returns data', async () => {
    const mockFetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('awesomeapi')) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              USDBRL: { bid: '5.682', pctChange: '0.45' },
              EURBRL: { bid: '6.120', pctChange: '-0.20' }
            })
        })
      }
      return Promise.reject(new Error('Network error'))
    })

    vi.stubGlobal('fetch', mockFetch)

    const quotes = await fetchMarketQuotes(500)
    expect(quotes.length).toBeGreaterThanOrEqual(2)
    const dollar = quotes.find((q) => q.symbol === 'USDBRL')
    expect(dollar).toBeDefined()
    expect(dollar?.labelKey).toBe('app.ticker.quotes.usdbrl')
    expect(dollar?.price).toBe('R$ 5,68')
    expect(dollar?.changePercent).toBe(0.45)
    expect(dollar?.direction).toBe('up')
  })

  it('skips non-finite quote fields instead of rendering NaN', async () => {
    const mockFetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('awesomeapi')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            USDBRL: { bid: 'abc', pctChange: 'oops' },
            EURBRL: { bid: '6.10', pctChange: 'not-a-number' },
            BTCBRL: { bid: '0', pctChange: '1' }
          })
        })
      }
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({
          results: [{ regularMarketPrice: 'NaN', regularMarketChangePercent: 'NaN' }]
        })
      })
    })
    vi.stubGlobal('fetch', mockFetch)

    const quotes = await fetchMarketQuotes(500)
    expect(quotes.map((q) => q.symbol)).toEqual(['EURBRL'])
    expect(quotes[0].price).toBe('R$ 6,10')
    expect(quotes[0].changePercent).toBe(0)
    expect(quotes[0].direction).toBe('neutral')
    expect(quotes.every((q) => Number.isFinite(q.changePercent))).toBe(true)
  })

  it('reports stale expired cache with its real timestamp when providers fail', async () => {
    vi.useFakeTimers()
    try {
      const base = new Date('2026-01-01T00:00:00.000Z').getTime()
      vi.setSystemTime(base)
      const workingFetch = vi.fn().mockImplementation((url: string) => {
        if (url.includes('awesomeapi')) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ USDBRL: { bid: '5.5', pctChange: '0.5' } })
          })
        }
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ results: [] }) })
      })
      vi.stubGlobal('fetch', workingFetch)

      const fresh = await fetchMarketQuotesSnapshot(500)
      expect(fresh.stale).toBe(false)
      expect(fresh.updatedAt).toBe(base)
      expect(fresh.quotes).toHaveLength(1)

      vi.setSystemTime(base + 6 * 60 * 1000)
      const failingFetch = vi.fn().mockRejectedValue(new Error('providers down'))
      vi.stubGlobal('fetch', failingFetch)
      const stale = await fetchMarketQuotesSnapshot(500)
      expect(stale.stale).toBe(true)
      expect(stale.updatedAt).toBe(base)
      expect(stale.quotes).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('sanitizes non-finite change percentages in ticker feed values', () => {
    const feed = buildTickerFeed([
      {
        symbol: 'USDBRL',
        labelKey: 'app.ticker.quotes.usdbrl',
        price: 'R$ 5,00',
        changePercent: Number.NaN,
        direction: 'neutral'
      } as MarketQuote
    ], [])
    expect(feed[0].value).toBe('R$ 5,00 (0.00%)')
    expect(String(feed[0].value)).not.toContain('NaN')
  })
})
