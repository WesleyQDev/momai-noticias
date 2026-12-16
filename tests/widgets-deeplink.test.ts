import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('momai:sdk', () => ({
  default: { locale: 'pt-BR' },
  getSDK: () => ({ locale: 'pt-BR' }),
  useExtensionVisibility: () => true
}))
vi.mock('momai:events', () => ({ useExtensionEvents: () => {} }))

import {
  matchesHeadlineWidgetAction,
  openStoryInApp
} from '../src/widgets/headlines'
import {
  clearPendingArticle,
  consumePendingArticle,
  openArticleFromDeepLink
} from '../src/page'
import type { NewsArticle } from '../src/services/types'
import type { HeadlineRow } from '../src/widgets/services/headlineItems'

const PENDING_KEY = 'momai_noticias_pending_article'

function makeStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial))
  return {
    values,
    storage: {
      getItem: vi.fn((key: string) => values.get(key) ?? null),
      removeItem: vi.fn((key: string) => {
        values.delete(key)
      }),
      setItem: vi.fn((key: string, value: string) => {
        values.set(key, value)
      })
    }
  }
}

function article(id = 'a1'): NewsArticle {
  return {
    id,
    title: `Title ${id}`,
    url: `https://example.com/${id}`,
    summary: 'Summary',
    publishedAt: 10,
    categories: [],
    canonicalTopics: ['geral'],
    sourceId: 'source',
    sourceName: 'Source',
    language: 'pt-BR'
  }
}

describe('headlines widget action matching', () => {
  it('requires the action id to be view_news', () => {
    const target = { instanceId: 'inst-1', widgetId: 'headlines' }
    expect(matchesHeadlineWidgetAction({ actionId: 'other', instanceId: 'inst-1' }, target)).toBe(false)
    expect(matchesHeadlineWidgetAction(undefined, target)).toBe(false)
  })

  it('matches only the addressed instance even for the generic headlines widget id', () => {
    const target = { instanceId: 'inst-1', widgetId: 'headlines' }
    const otherTarget = { instanceId: 'inst-2', widgetId: 'headlines' }

    const action = { actionId: 'view_news', instanceId: 'inst-1', widgetId: 'headlines' }
    expect(matchesHeadlineWidgetAction(action, target)).toBe(true)
    expect(matchesHeadlineWidgetAction(action, otherTarget)).toBe(false)
  })

  it('accepts legacy widget ids for the same instance but rejects another widget', () => {
    const target = { instanceId: 'inst-1', widgetId: 'momai-noticias-headlines-widget' }
    expect(
      matchesHeadlineWidgetAction(
        { actionId: 'view_news', instanceId: 'inst-1', widgetId: 'headlines' },
        target
      )
    ).toBe(true)
    expect(
      matchesHeadlineWidgetAction(
        { actionId: 'view_news', instanceId: 'inst-1', widgetId: 'weather' },
        target
      )
    ).toBe(false)
  })

  it('matches by widget id when the action has no instance id', () => {
    expect(
      matchesHeadlineWidgetAction(
        { actionId: 'view_news', widgetId: 'headlines' },
        { instanceId: 'inst-1', widgetId: 'momai-noticias-headlines-widget' }
      )
    ).toBe(true)
    expect(
      matchesHeadlineWidgetAction(
        { actionId: 'view_news', widgetId: 'weather' },
        { instanceId: 'inst-1', widgetId: 'headlines' }
      )
    ).toBe(false)
  })
})

describe('headlines widget deep links', () => {
  const originalWindow = globalThis.window
  const originalSessionStorage = globalThis.sessionStorage
  const originalCustomEvent = globalThis.CustomEvent

  beforeEach(() => {
    const dispatchEvent = vi.fn()
    vi.stubGlobal('window', { dispatchEvent })
    vi.stubGlobal(
      'CustomEvent',
      class CustomEvent<T = unknown> {
        type: string
        detail: T
        constructor(type: string, init?: { detail?: T }) {
          this.type = type
          this.detail = init?.detail as T
        }
      }
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    if (originalWindow === undefined) delete (globalThis as any).window
    else globalThis.window = originalWindow
    if (originalSessionStorage === undefined) delete (globalThis as any).sessionStorage
    else globalThis.sessionStorage = originalSessionStorage
    if (originalCustomEvent === undefined) delete (globalThis as any).CustomEvent
    else globalThis.CustomEvent = originalCustomEvent
  })

  it('stores only the pending article and dispatches the deep link events', () => {
    const { storage, values } = makeStorage()
    vi.stubGlobal('sessionStorage', storage)
    const story: HeadlineRow = {
      id: 'a1',
      title: 'Title a1',
      source: 'Source',
      url: 'https://example.com/a1',
      publishedAt: 10,
      article: article()
    }

    openStoryInApp(story)

    expect([...values.keys()]).toEqual([PENDING_KEY])
    expect(JSON.parse(values.get(PENDING_KEY) as string)).toEqual(article())
    expect(values.has('momai_noticias_last_active_story')).toBe(false)
    const events = (window.dispatchEvent as ReturnType<typeof vi.fn>).mock.calls.map(
      ([event]) => event
    )
    expect(events.map((event) => event.type)).toEqual([
      'momai_noticias_open_article',
      'momai_navigate'
    ])
    expect(events[0].detail.article).toEqual(article())
    expect(events[1].detail).toEqual({
      path: '/extensions/momai-noticias',
      state: { article: article() }
    })
  })

  it('consumes pending articles once and removes stale entries', () => {
    const { storage, values } = makeStorage({ [PENDING_KEY]: JSON.stringify(article('pending')) })

    expect(consumePendingArticle(storage)).toEqual(article('pending'))
    expect(values.has(PENDING_KEY)).toBe(false)
    expect(consumePendingArticle(storage)).toBeNull()
  })

  it('drops malformed pending payloads without throwing', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { storage, values } = makeStorage({ [PENDING_KEY]: '{not-json' })

    expect(consumePendingArticle(storage)).toBeNull()
    expect(values.has(PENDING_KEY)).toBe(false)
    expect(errorSpy).toHaveBeenCalled()
    errorSpy.mockRestore()
  })

  it('clears the pending key from page handlers and opens the event article', () => {
    const { storage, values } = makeStorage({ [PENDING_KEY]: JSON.stringify(article('stale')) })
    vi.stubGlobal('sessionStorage', storage)
    const opened = vi.fn()

    expect(openArticleFromDeepLink({ article: article('fresh') }, opened)).toBe(true)
    expect(opened).toHaveBeenCalledWith(article('fresh'))
    expect(values.has(PENDING_KEY)).toBe(false)

    clearPendingArticle(storage)
    expect(storage.removeItem).toHaveBeenCalled()
  })

  it('does not reopen stale pending content when an open event has no article', () => {
    const { storage, values } = makeStorage({ [PENDING_KEY]: JSON.stringify(article('stale')) })
    vi.stubGlobal('sessionStorage', storage)
    const opened = vi.fn()

    expect(openArticleFromDeepLink({}, opened)).toBe(false)
    expect(opened).not.toHaveBeenCalled()
    expect(values.has(PENDING_KEY)).toBe(false)
  })
})
