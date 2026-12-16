import { describe, expect, it, vi } from 'vitest'

vi.mock('momai:sdk', () => ({ default: { locale: 'pt-BR' } }))

import ptBR from '../locales/pt-BR.json'
import {
  translate,
  translateErrorCode,
  translateDirectResponseCode,
  translateQuoteLabel,
  getQuoteLabelKey
} from '../src/services/i18n'

const LOCALES = ['pt-BR', 'en-US', 'es', 'fr', 'de', 'it'] as const

function translator(locale: string) {
  return (key: string, params: Record<string, unknown> = {}) => translate(key, params, locale)
}

describe('translate interpolation', () => {
  it('keeps dollar replacement patterns from parameter values literal', () => {
    const value = "$& $$ $' $` $1 {title}"
    expect(translate('app.totalArticles', { count: value }, 'en-US')).toBe(`${value} news`)
    expect(translate('runtime.searchResults', { count: '$&', query: "$'" }, 'en-US')).toBe(
      'Found $& news item(s) about "$\'":'
    )
  })

  it('replaces parameter names literally even when they contain regex symbols', () => {
    const dictionary = ptBR as Record<string, unknown>
    dictionary.__regexParamTest = 'Left {a+b} and {x.y} and {a+b}'
    try {
      expect(
        translate('__regexParamTest', { 'a+b': '$&', 'x.y': '$$' }, 'pt-BR')
      ).toBe('Left $& and $$ and $&')
    } finally {
      delete dictionary.__regexParamTest
    }
  })
})

describe('localizable runtime codes', () => {
  it('translates every error code in all six locales', () => {
    const codes = [
      'private_url',
      'source_http_error',
      'feed_not_found',
      'discovery_failed',
      'url_required',
      'query_required',
      'article_id_required',
      'article_not_found',
      'unknown_tool',
      'headlines_unavailable'
    ]
    for (const locale of LOCALES) {
      const t = translator(locale)
      for (const code of codes) {
        const text = translateErrorCode(code, t)
        expect(text, `${locale}:${code}`).toBeTruthy()
        expect(text, `${locale}:${code}`).not.toBe(code)
        expect(text, `${locale}:${code}`).not.toContain('{')
      }
    }
    expect(translateErrorCode('private_url', translator('en-US'))).toBe(
      'Local network addresses are not allowed.'
    )
    expect(translateErrorCode('private_url', translator('es'))).not.toBe(
      translateErrorCode('private_url', translator('en-US'))
    )
  })

  it('translates every direct response code with its params in all six locales', () => {
    const cases: Array<[string, Record<string, string | number>]> = [
      ['feed_empty', {}],
      ['feed_results', { count: 3 }],
      ['search_empty', { query: 'AI' }],
      ['search_results', { count: 2, query: 'AI' }],
      ['briefing_results', { count: 4 }],
      ['source_exists', { title: 'Example' }],
      ['source_added', { title: 'Example' }],
      ['article_saved', { title: 'Example' }],
      ['article_removed', {}],
      ['cache_cleared', { count: 2 }]
    ]
    for (const locale of LOCALES) {
      const t = translator(locale)
      for (const [code, params] of cases) {
        const text = translateDirectResponseCode(code, t, params)
        expect(text, `${locale}:${code}`).toBeTruthy()
        expect(text, `${locale}:${code}`).not.toBe(code)
        expect(text, `${locale}:${code}`).not.toContain('{')
        expect(text, `${locale}:${code}`).not.toContain('}')
      }
    }
    expect(translateDirectResponseCode('unknown_code', translator('en-US'))).toBe('')
  })
})

describe('ticker quote labels', () => {
  it('resolves symbol and dotted key identifiers through the active locale', () => {
    const expectedDollar: Record<string, string> = {
      'pt-BR': 'Dólar',
      'en-US': 'Dollar',
      es: 'Dólar',
      fr: 'Dollar',
      de: 'Dollar',
      it: 'Dollaro'
    }
    for (const locale of LOCALES) {
      const t = translator(locale)
      expect(translateQuoteLabel('USDBRL', t), locale).toBe(expectedDollar[locale])
      expect(translateQuoteLabel('app.ticker.quotes.usdbrl', t), locale).toBe(expectedDollar[locale])
      expect(translateQuoteLabel('EURBRL', t), locale).toBe('Euro')
      expect(translateQuoteLabel('BTCBRL', t), locale).toBe('Bitcoin')
      expect(translateQuoteLabel('IBOVESPA', t), locale).toBe('Ibovespa')
    }
    expect(getQuoteLabelKey(' usdbrl ')).toBe('app.ticker.quotes.usdbrl')
    expect(getQuoteLabelKey('app.ticker.quotes.usdbrl')).toBe('app.ticker.quotes.usdbrl')
  })

  it('keeps a legacy label as a safe fallback when no dictionary key exists', () => {
    expect(translateQuoteLabel('DÓLAR', translator('pt-BR'))).toBe('DÓLAR')
    expect(translateQuoteLabel('', translator('pt-BR'))).toBe('')
  })
})
