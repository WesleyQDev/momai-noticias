// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const hoisted = vi.hoisted(() => ({
  sdk: { locale: 'pt-BR' as string | undefined }
}))

vi.mock('momai:sdk', () => ({ default: hoisted.sdk }))

import {
  formatRelativeTime,
  getAppLocale,
  translate,
  translateErrorCode
} from '../src/services/i18n'

describe('i18n translate', () => {
  it('resolves labels in every supported locale', () => {
    expect(translate('app.title', {}, 'pt-BR')).toBe('Notícias')
    expect(translate('app.title', {}, 'en-US')).toBe('News')
    expect(translate('app.title', {}, 'es')).toBe('Noticias')
    expect(translate('app.title', {}, 'fr')).toBe('Actualités')
    expect(translate('app.title', {}, 'de')).toBe('Nachrichten')
    expect(translate('app.title', {}, 'it')).toBe('Notizie')
  })

  it('interpolates named placeholders', () => {
    expect(translate('app.pageOf', { page: 2, pages: 5 }, 'pt-BR')).toBe('Página 2 de 5')
    expect(translate('time.minutesAgo', { count: 12 }, 'en-US')).toBe('12m ago')
  })

  it('returns the key for missing entries and falls back to pt-BR for unknown locales', () => {
    expect(translate('missing.key.path', {}, 'pt-BR')).toBe('missing.key.path')
    expect(translate('app.title', {}, 'xx-unknown')).toBe('Notícias')
  })

  // Known bug handled by T-I18N (BE-24): String(val) interprets $&, $$, $' etc.
  it.todo('does not interpret $ replacement patterns in interpolated values (BE-24)')
})

describe('i18n locale detection and helpers', () => {
  beforeEach(() => {
    hoisted.sdk.locale = 'pt-BR'
    delete (window as any).__MOMAI_LOCALE__
    window.localStorage.clear()
    document.documentElement.lang = ''
  })

  it('reads the locale from the host override, storage or SDK', () => {
    ;(window as any).__MOMAI_LOCALE__ = 'fr'
    expect(getAppLocale()).toBe('fr')

    delete (window as any).__MOMAI_LOCALE__
    window.localStorage.setItem('momai_locale', 'de-DE')
    expect(getAppLocale()).toBe('de')

    window.localStorage.clear()
    hoisted.sdk.locale = 'en-US'
    expect(getAppLocale()).toBe('en-US')
  })

  it('maps language prefixes and rejects unknown locales safely', () => {
    hoisted.sdk.locale = 'en-GB'
    expect(getAppLocale()).toBe('en-US')

    hoisted.sdk.locale = 'pt-PT'
    expect(getAppLocale()).toBe('pt-BR')

    hoisted.sdk.locale = 'fr-CA'
    expect(getAppLocale()).toBe('fr')

    hoisted.sdk.locale = 'ja-JP'
    expect(getAppLocale()).toBe('pt-BR')
  })

  it('translates runtime error codes', () => {
    const t = (key: string) => translate(key, {}, 'pt-BR')
    expect(translateErrorCode('private_url', t)).toContain('rede local')
    expect(translateErrorCode('source_http_error', t)).toContain('acessar')
    expect(translateErrorCode('anything_else', t)).toContain('feed RSS')
  })

  it('formats relative times from the current clock', () => {
    const now = 1_700_000_000_000
    vi.spyOn(Date, 'now').mockReturnValue(now)
    const t = vi.fn((key: string) => key)

    expect(formatRelativeTime(0, t)).toBe('')
    expect(formatRelativeTime(now - 2 * 60 * 1000, t)).toBe('time.justNow')
    expect(formatRelativeTime(now - 10 * 60 * 1000, t)).toBe('time.minutesAgo')
    expect(t).toHaveBeenLastCalledWith('time.minutesAgo', { count: 10 })
    expect(formatRelativeTime(now - 3 * 3600 * 1000, t)).toBe('time.hoursAgo')
    expect(formatRelativeTime(now - 2 * 86400 * 1000, t)).toBe('time.daysAgo')
    vi.restoreAllMocks()
  })
})
