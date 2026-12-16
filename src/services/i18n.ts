// src/services/i18n.ts
import { useState, useEffect, useCallback } from 'react'
import sdk from 'momai:sdk'

import ptBR from '../../locales/pt-BR.json'
import enUS from '../../locales/en-US.json'
import es from '../../locales/es.json'
import fr from '../../locales/fr.json'
import de from '../../locales/de.json'
import it from '../../locales/it.json'

const DICTIONARIES: Record<string, any> = {
  'pt-BR': ptBR,
  'pt': ptBR,
  'en-US': enUS,
  'en': enUS,
  'es': es,
  'fr': fr,
  'de': de,
  'it': it
}

export function getAppLocale(): string {
  try {
    const globalWindow =
      typeof window !== 'undefined' ? (window as unknown as Record<string, any>) : undefined
    const storage = typeof localStorage !== 'undefined' ? localStorage : undefined
    const documentLang =
      typeof document !== 'undefined' ? document.documentElement?.lang : undefined
    const navigatorLang = typeof navigator !== 'undefined' ? navigator.language : undefined
    const raw =
      globalWindow?.__MOMAI_LOCALE__ ||
      storage?.getItem('momai_locale') ||
      sdk?.locale ||
      globalWindow?.MomAISDK?.locale ||
      documentLang ||
      navigatorLang ||
      'pt-BR'
    if (DICTIONARIES[raw]) return raw
    const prefix = String(raw).split('-')[0]
    if (prefix === 'en') return 'en-US'
    if (prefix === 'pt') return 'pt-BR'
    if (DICTIONARIES[prefix]) return prefix
  } catch {}
  return 'pt-BR'
}

export function translate(key: string, params: Record<string, any> = {}, lang?: string): string {
  const activeLang = lang || getAppLocale()
  const dict = DICTIONARIES[activeLang] || DICTIONARIES['pt-BR']

  const parts = key.split('.')
  let current: any = dict

  for (const p of parts) {
    if (current && typeof current === 'object' && p in current) {
      current = current[p]
    } else {
      // Fallback to pt-BR
      let fb: any = DICTIONARIES['pt-BR']
      for (const f of parts) {
        if (fb && typeof fb === 'object' && f in fb) {
          fb = fb[f]
        } else {
          return key
        }
      }
      current = fb
      break
    }
  }

  if (typeof current !== 'string') return key

  // Replace placeholders in one pass. The callback avoids interpreting `$&`,
  // `$$` and `$'` sequences from parameter values, and matching the whole
  // placeholder means parameter names never need to be injected into a RegExp.
  return current.replace(/\{([^{}]+)\}/g, (match, name: string) => {
    if (Object.prototype.hasOwnProperty.call(params, name)) {
      return String(params[name])
    }
    return match
  })
}

const ERROR_CODE_KEYS: Record<string, string> = {
  private_url: 'onboarding.customSourcePrivate',
  source_http_error: 'onboarding.customSourceHttpError',
  feed_not_found: 'onboarding.customSourceError',
  discovery_failed: 'onboarding.customSourceError',
  url_required: 'runtime.errors.urlRequired',
  query_required: 'runtime.errors.queryRequired',
  article_id_required: 'runtime.errors.articleIdRequired',
  article_not_found: 'runtime.errors.articleNotFound',
  unknown_tool: 'runtime.errors.unknownTool',
  headlines_unavailable: 'widget.headlines.error'
}

export function translateErrorCode(
  code: string | undefined,
  t: (key: string, params?: Record<string, any>) => string,
  params: Record<string, any> = {}
): string {
  const key = code ? ERROR_CODE_KEYS[code] : undefined
  if (key) return t(key, params)
  return t('onboarding.customSourceError', params)
}

const DIRECT_RESPONSE_KEYS: Record<string, string> = {
  feed_empty: 'runtime.feedEmpty',
  feed_results: 'runtime.feedResults',
  search_empty: 'runtime.searchEmpty',
  search_results: 'runtime.searchResults',
  briefing_results: 'runtime.briefingResults',
  source_exists: 'runtime.sourceExists',
  source_added: 'runtime.sourceAdded',
  article_saved: 'runtime.articleSaved',
  article_removed: 'runtime.articleRemoved',
  cache_cleared: 'runtime.cacheCleared'
}

export function translateDirectResponseCode(
  code: string | undefined,
  t: (key: string, params?: Record<string, any>) => string,
  params: Record<string, any> = {}
): string {
  const key = code ? DIRECT_RESPONSE_KEYS[code] : undefined
  if (!key) return ''
  const translated = t(key, params)
  return translated === key ? '' : translated
}

/**
 * Maps a localized ticker quote label/identifier back to its dictionary key.
 * Dotted keys are accepted as-is so items can carry their own `labelKey`.
 */
export function getQuoteLabelKey(quoteKey: string): string {
  const normalized = String(quoteKey || '').trim()
  if (!normalized) return ''
  return normalized.includes('.')
    ? normalized
    : `app.ticker.quotes.${normalized.toLowerCase()}`
}

export function translateQuoteLabel(
  quoteKey: string,
  t: (key: string, params?: Record<string, any>) => string
): string {
  const key = getQuoteLabelKey(quoteKey)
  if (!key) return ''
  const translated = t(key)
  return translated === key ? quoteKey : translated
}

export function useExtensionLocale() {
  const [locale, setLocale] = useState(getAppLocale)

  useEffect(() => {
    const handleLocaleChange = (e?: Event) => {
      const custom = (e as CustomEvent)?.detail?.locale
      if (custom && DICTIONARIES[custom]) {
        setLocale(custom)
      } else {
        setLocale(getAppLocale())
      }
    }
    window.addEventListener('momai:locale-changed', handleLocaleChange)
    window.addEventListener('momai_locale_changed', handleLocaleChange)
    window.addEventListener('languagechange', handleLocaleChange)
    return () => {
      window.removeEventListener('momai:locale-changed', handleLocaleChange)
      window.removeEventListener('momai_locale_changed', handleLocaleChange)
      window.removeEventListener('languagechange', handleLocaleChange)
    }
  }, [])

  const t = useCallback((key: string, params?: Record<string, any>) => {
    return translate(key, params, locale)
  }, [locale])

  return {
    locale,
    t
  }
}

export function formatRelativeTime(timestamp: number, t: (k: string, p?: any) => string): string {
  if (!timestamp) return ''
  const diffMs = Math.max(0, Date.now() - timestamp)
  const diffMinutes = Math.floor(diffMs / (1000 * 60))
  const diffHours = Math.floor(diffMinutes / 60)
  const diffDays = Math.floor(diffHours / 24)

  if (diffMinutes < 5) return t('time.justNow')
  if (diffMinutes < 60) return t('time.minutesAgo', { count: diffMinutes })
  if (diffHours < 24) return t('time.hoursAgo', { count: diffHours })
  return t('time.daysAgo', { count: diffDays })
}
