import { describe, expect, it, vi } from 'vitest'

vi.mock('momai:sdk', () => ({ default: { locale: 'pt-BR' } }))

vi.mock('../src/services/api', () => ({
  newsApi: {
    getTickerData: vi.fn().mockResolvedValue({ ok: true, items: [] })
  }
}))

import type { ComponentType } from 'react'
import { NewsLead } from '../src/components/NewsLead'
import { NewsListItem } from '../src/components/NewsListItem'
import { NewsTickerBar } from '../src/components/NewsTickerBar'
import { SavedArticlesView } from '../src/components/SavedArticlesView'

const MEMO_TYPE = Symbol.for('react.memo')

function isMemoized(component: unknown): boolean {
  return (
    typeof component === 'object' &&
    component !== null &&
    (component as { $$typeof?: symbol }).$$typeof === MEMO_TYPE
  )
}

describe('UI memoization guards (UI-18)', () => {
  // Without a DOM renderer in this suite, the memo wrapper itself is the
  // regression guard: dropping it silently reintroduces full-list
  // reconciliation on every unrelated parent re-render (e.g. search typing).
  it('memoizes the article rows, lead, saved view and ticker bar', () => {
    expect(isMemoized(NewsLead)).toBe(true)
    expect(isMemoized(NewsListItem)).toBe(true)
    expect(isMemoized(SavedArticlesView)).toBe(true)
    expect(isMemoized(NewsTickerBar)).toBe(true)
  })

  it('memoized components remain usable as components', () => {
    for (const component of [NewsLead, NewsListItem, NewsTickerBar, SavedArticlesView]) {
      expect(typeof component).toBe('object')
      expect(component).not.toBeNull()
    }
    expect(typeof (NewsLead as ComponentType<unknown>)).toBe('object')
  })
})
