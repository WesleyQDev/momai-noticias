import { describe, expect, it, vi } from 'vitest'

vi.mock('momai:sdk', () => ({
  default: {
    locale: 'pt-BR',
    api: {
      post: vi.fn()
    }
  }
}))

vi.mock('../src/services/api', () => ({
  newsApi: {
    getTickerData: vi.fn()
  }
}))

import { renderToStaticMarkup } from 'react-dom/server'
import { NewsTickerBar, NewsTickerMarquee } from '../src/components/NewsTickerBar'
import type { TickerItem } from '../src/services/types'

const ITEMS: TickerItem[] = [
  {
    id: 'quote-USDBRL',
    type: 'quote',
    label: 'DÓLAR',
    text: 'DÓLAR',
    value: 'R$ 5,68 (+0,35%)',
    direction: 'up'
  },
  {
    id: 'poll-art-1',
    type: 'poll',
    label: 'PESQUISA',
    text: 'Datafolha aponta empate técnico na disputa',
    article: {
      id: 'art-1',
      title: 'Datafolha aponta empate técnico na disputa',
      url: 'https://example.com/poll'
    }
  },
  {
    id: 'urgent-art-2',
    type: 'urgent_news',
    label: 'URGENTE',
    text: 'Banco Central anuncia nova taxa de juros',
    article: {
      id: 'art-2',
      title: 'Banco Central anuncia nova taxa de juros',
      url: 'https://example.com/urgent'
    }
  }
] as TickerItem[]

describe('NewsTickerBar component', () => {
  it('renders nothing while the initial data has not loaded yet', () => {
    expect(renderToStaticMarkup(<NewsTickerBar />)).toBe('')
  })
})

describe('NewsTickerMarquee accessibility', () => {
  const html = renderToStaticMarkup(
    <NewsTickerMarquee items={ITEMS} onArticleClick={() => {}} onQuoteClick={() => {}} />
  )

  it('keeps a region label and visible focus rings instead of suppressing focus', () => {
    expect(html).toContain('role="region"')
    expect(html).toContain('aria-label="Faixa de cotações e notícias urgentes"')
    expect(html).toContain('focus-visible:ring-2')
    expect(html).not.toContain('focus:outline-none')
    expect(html).not.toContain('focus:ring-0')
  })

  it('renders the aria-hidden copy track without any focusable buttons', () => {
    const copyStart = html.indexOf('class="ticker-copy-track')
    expect(copyStart).toBeGreaterThan(-1)
    const copyMarkup = html.slice(copyStart)
    expect(copyMarkup).toContain('aria-hidden="true"')
    expect(copyMarkup).not.toContain('<button')
    expect(copyMarkup).not.toContain('tabindex')
  })

  it('pauses on keyboard focus and really stops animation/scrolls under reduced motion', () => {
    expect(html).toContain('.group:focus-within .animate-ticker-marquee')
    expect(html).toContain('animation-play-state: paused')
    expect(html).toContain('@media (prefers-reduced-motion: reduce)')
    expect(html).toContain('animation: none')
    expect(html).toContain('overflow-x: auto')
    expect(html).toContain('.ticker-copy-track')
  })
})
