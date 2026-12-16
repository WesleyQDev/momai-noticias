import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const harness = vi.hoisted(() => {
  const slots: any[] = []
  let cursor = 0
  let pendingEffects: Array<{ index: number; fn: () => void | (() => void) }> = []
  const cleanups = new Map<number, (() => void) | undefined>()

  function depsChanged(prev: unknown[] | undefined, next: unknown[] | undefined): boolean {
    if (!prev || !next) return true
    if (prev.length !== next.length) return true
    return prev.some((value, index) => !Object.is(value, next[index]))
  }

  function useState<T>(initial: T | (() => T)) {
    const index = cursor++
    if (!(index in slots)) {
      const value = typeof initial === 'function' ? (initial as () => T)() : initial
      slots[index] = { value }
    }
    const slot = slots[index]
    const setState = (next: T | ((prev: T) => T)) => {
      slot.value = typeof next === 'function' ? (next as (prev: T) => T)(slot.value) : next
    }
    return [slot.value, setState] as const
  }

  function useRef<T>(initial: T) {
    const index = cursor++
    if (!(index in slots)) slots[index] = { current: initial }
    return slots[index] as { current: T }
  }

  function useCallback<T extends (...args: any[]) => any>(fn: T, deps?: unknown[]): T {
    const index = cursor++
    const slot = slots[index]
    if (!slot || depsChanged(slot.deps, deps)) {
      slots[index] = { fn, deps }
    }
    return slots[index].fn
  }

  function useEffect(fn: () => void | (() => void), deps?: unknown[]) {
    const index = cursor++
    const slot = slots[index]
    if (!slot || depsChanged(slot.deps, deps)) {
      slots[index] = { deps }
      pendingEffects.push({ index, fn })
    }
  }

  function beginRender() {
    cursor = 0
    pendingEffects = []
  }

  function flushEffects() {
    const effects = pendingEffects.splice(0)
    for (const effect of effects) {
      const previous = cleanups.get(effect.index)
      if (previous) previous()
      const cleanup = effect.fn()
      if (typeof cleanup === 'function') cleanups.set(effect.index, cleanup)
      else cleanups.delete(effect.index)
    }
  }

  function reset() {
    for (const cleanup of cleanups.values()) cleanup?.()
    cleanups.clear()
    slots.length = 0
    cursor = 0
    pendingEffects = []
  }

  return { beginRender, flushEffects, reset, useState, useRef, useCallback, useEffect }
})

vi.mock('react', () => ({
  useState: harness.useState,
  useRef: harness.useRef,
  useCallback: harness.useCallback,
  useEffect: harness.useEffect,
  memo: (component: any) => component,
  default: {}
}))

const i18nMock = vi.hoisted(() => ({
  value: null as { t: (key: string, params?: Record<string, any>) => string; locale: string } | null,
  t: (key: string, params: Record<string, any> = {}) => {
    let result = key
    for (const [name, val] of Object.entries(params)) {
      result = result.replace(new RegExp(`\\{${name}\\}`, 'g'), String(val))
    }
    return result
  }
}))

vi.mock('../src/services/i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/services/i18n')>()
  return {
    ...actual,
    useExtensionLocale: () => {
      if (!i18nMock.value) i18nMock.value = { t: i18nMock.t, locale: 'pt-BR' }
      return i18nMock.value
    }
  }
})

const sdkMock = vi.hoisted(() => ({
  sdk: {
    locale: 'pt-BR',
    api: { post: vi.fn() },
    registry: { registerRenderer: vi.fn(), getRenderer: vi.fn() }
  }
}))

vi.mock('momai:sdk', () => ({
  default: sdkMock.sdk,
  getSDK: () => sdkMock.sdk,
  useExtensionVisibility: () => true
}))

const eventMock = vi.hoisted(() => ({ options: [] as any[] }))
vi.mock('momai:events', () => ({
  useExtensionEvents: (options: any) => {
    eventMock.options.push(options)
  }
}))

const apiMock = vi.hoisted(() => ({
  getFeed: vi.fn(),
  searchNews: vi.fn(),
  getProfile: vi.fn(),
  updateProfile: vi.fn(),
  listSources: vi.fn(),
  listSavedArticles: vi.fn(),
  saveArticle: vi.fn(),
  removeSavedArticle: vi.fn(),
  recordInteraction: vi.fn(),
  getFeedFeedback: vi.fn(),
  setArticleFeedback: vi.fn(),
  refreshFeeds: vi.fn(),
  getTickerData: vi.fn(),
  getBriefing: vi.fn(),
  addCustomSource: vi.fn(),
  discoverFeed: vi.fn(),
  checkArticleEmbed: vi.fn()
}))
vi.mock('../src/services/api', () => ({ newsApi: apiMock }))

import { NewsPage } from '../src/page'
import { NewsFeed } from '../src/components/NewsFeed'
import { NewsHeader } from '../src/components/NewsHeader'
import { OnboardingModal } from '../src/components/OnboardingModal'
import { SourcesSettingsModal } from '../src/components/SourcesSettingsModal'
import MomAINoticiasPanel from '../src/panel'
import { DEFAULT_USER_PROFILE, type NewsArticle, type UserProfile } from '../src/services/types'

function article(id: string, overrides: Partial<NewsArticle> = {}): NewsArticle {
  return {
    id,
    title: `Titulo ${id}`,
    url: `https://exemplo.com/${id}`,
    summary: 'Resumo',
    publishedAt: Date.now(),
    categories: [],
    canonicalTopics: ['geral'],
    sourceId: 'fonte',
    sourceName: 'Fonte',
    language: 'pt-BR',
    ...overrides
  }
}

function profile(overrides: Partial<UserProfile> = {}): UserProfile {
  return { ...DEFAULT_USER_PROFILE, onboardingCompleted: true, ...overrides }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

async function flushMicrotasks(rounds = 12) {
  for (let i = 0; i < rounds; i++) await Promise.resolve()
}

function findElement(
  node: any,
  predicate: (element: any) => boolean
): any | null {
  if (!node || typeof node !== 'object') return null
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, predicate)
      if (found) return found
    }
    return null
  }
  const element = node as any
  if (element.props && predicate(element)) return element
  return findElement(element.props?.children, predicate)
}

function textOf(node: any): string {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  return textOf((node as any).props?.children)
}

type FakeWindow = {
  listeners: Map<string, Set<(event: any) => void>>
  addEventListener: (type: string, listener: (event: any) => void) => void
  removeEventListener: (type: string, listener: (event: any) => void) => void
  dispatchEvent: (event: any) => void
}

function makeFakeWindow(): FakeWindow {
  const listeners = new Map<string, Set<(event: any) => void>>()
  return {
    listeners,
    addEventListener(type, listener) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(listener)
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener)
    },
    dispatchEvent(event: { type: string }) {
      for (const listener of listeners.get(event.type) || []) listener(event)
      return true
    }
  }
}

const originalConsoleError = console.error

describe('NewsPage state flows', () => {
  let fakeWindow: FakeWindow

  function renderPage(): any {
    harness.beginRender()
    const tree = NewsPage({ isActive: true }) as any
    harness.flushEffects()
    return tree
  }

  function renderPanel(): any {
    harness.beginRender()
    const tree = MomAINoticiasPanel() as any
    harness.flushEffects()
    return tree
  }

  beforeEach(() => {
    harness.reset()
    eventMock.options = []
    i18nMock.value = null
    vi.useRealTimers()
    fakeWindow = makeFakeWindow()
    vi.stubGlobal('window', fakeWindow)
    vi.stubGlobal('sessionStorage', {
      getItem: vi.fn(() => null),
      removeItem: vi.fn(),
      setItem: vi.fn()
    })
    console.error = vi.fn()

    for (const mock of Object.values(apiMock)) mock.mockReset()
    apiMock.getFeed.mockResolvedValue({
      ok: true,
      articles: [article('a1')],
      total: 1,
      offset: 0,
      syncing: false
    })
    apiMock.searchNews.mockResolvedValue({ ok: true, articles: [], total: 0 })
    apiMock.getProfile.mockResolvedValue({ ok: true, profile: profile() })
    apiMock.updateProfile.mockImplementation(async (updates: Partial<UserProfile>) => ({
      ok: true,
      profile: profile(updates)
    }))
    apiMock.listSources.mockResolvedValue({ ok: true, sources: [] })
    apiMock.listSavedArticles.mockResolvedValue({ ok: true, articles: [], total: 0 })
    apiMock.saveArticle.mockResolvedValue({ ok: true, saved: true })
    apiMock.removeSavedArticle.mockResolvedValue({ ok: true, removed: true })
    apiMock.recordInteraction.mockResolvedValue({ ok: true })
    apiMock.getFeedFeedback.mockResolvedValue({ ok: true, feedback: {} })
    apiMock.setArticleFeedback.mockResolvedValue({ ok: true })
    apiMock.refreshFeeds.mockResolvedValue({ ok: true, totalArticles: 0 })
    apiMock.getTickerData.mockResolvedValue({ ok: true, items: [] })
  })

  afterEach(() => {
    harness.reset()
    console.error = originalConsoleError
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('shows a retry for profile read errors instead of forcing onboarding', async () => {
    apiMock.getProfile.mockResolvedValueOnce({ ok: false, error: 'profile offline' })

    let tree = renderPage()
    await flushMicrotasks()
    tree = renderPage()

    expect(tree.type).not.toBe(OnboardingModal)
    const retry = findElement(
      tree,
      (element) => element.type === 'button' && textOf(element.props.children) === 'app.retry'
    )
    expect(retry).toBeTruthy()
    expect(textOf(tree)).toContain('profile offline')

    apiMock.getProfile.mockResolvedValueOnce({ ok: true, profile: profile() })
    await retry.props.onClick()
    await flushMicrotasks()
    tree = renderPage()

    expect(apiMock.getProfile).toHaveBeenCalledTimes(2)
    expect(
      findElement(
        tree,
        (element) => element.type === 'button' && textOf(element.props.children) === 'app.retry'
      )
    ).toBeNull()
  })

  it('keeps onboarding open on save failure and loads the feed once after success', async () => {
    apiMock.getProfile.mockResolvedValueOnce({
      ok: true,
      profile: profile({ onboardingCompleted: false })
    })

    const onboardingOf = (root: any) => findElement(root, (element) => element.type === OnboardingModal)
    let tree = renderPage()
    await flushMicrotasks()
    tree = renderPage()
    let onboarding = onboardingOf(tree)
    expect(onboarding).toBeTruthy()

    // Initial feed load is the only getFeed call so far.
    expect(apiMock.getFeed).toHaveBeenCalledTimes(1)

    apiMock.updateProfile.mockResolvedValueOnce({ ok: false })
    const failed = await onboarding!.props.onComplete(profile({ onboardingCompleted: true }))
    expect(failed).toBe(false)
    tree = renderPage()
    onboarding = onboardingOf(tree)
    expect(onboarding).toBeTruthy()
    expect(apiMock.refreshFeeds).not.toHaveBeenCalled()

    apiMock.updateProfile.mockResolvedValueOnce({
      ok: true,
      profile: profile({ onboardingCompleted: true, followedSources: ['g1-geral'] })
    })
    const ok = await onboarding!.props.onComplete(profile({ onboardingCompleted: true }))
    expect(ok).toBe(true)
    await flushMicrotasks()
    tree = renderPage()
    await flushMicrotasks()
    tree = renderPage()

    expect(onboardingOf(tree)).toBeNull()
    expect(apiMock.refreshFeeds).toHaveBeenCalledTimes(1)
    // One initial load + one post-onboarding refresh, no duplicate effect load.
    expect(apiMock.getFeed).toHaveBeenCalledTimes(2)
  })

  it('runs a search typed during the initial load once the feed becomes ready', async () => {
    vi.useFakeTimers()
    const initialFeed = deferred<any>()
    apiMock.getFeed.mockReturnValueOnce(initialFeed.promise)
    apiMock.searchNews.mockResolvedValue({
      ok: true,
      articles: [article('searched')],
      total: 1
    })

    let tree = renderPage()
    await flushMicrotasks()

    const header = findElement(tree, (element) => element.type === NewsHeader)
    expect(header).toBeTruthy()
    header.props.onSearchChange('eleicoes')
    tree = renderPage()

    initialFeed.resolve({
      ok: true,
      articles: [article('initial')],
      total: 1,
      offset: 0,
      syncing: false
    })
    await flushMicrotasks()
    tree = renderPage()

    expect(apiMock.searchNews).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(350)
    await flushMicrotasks()
    tree = renderPage()

    expect(apiMock.searchNews).toHaveBeenCalledWith('eleicoes')
    const feed = findElement(tree, (element) => element.type === NewsFeed)
    expect(feed.props.articles.map((item: NewsArticle) => item.id)).toEqual(['searched'])
  })

  it('ignores a late search response after the selected tab changes', async () => {
    vi.useFakeTimers()
    let tree = renderPage()
    await flushMicrotasks()
    tree = renderPage()

    const staleSearch = deferred<any>()
    apiMock.searchNews.mockReturnValueOnce(staleSearch.promise)
    let header = findElement(tree, (element) => element.type === NewsHeader)
    header.props.onSearchChange('antigo')
    tree = renderPage()
    await vi.advanceTimersByTimeAsync(350)
    expect(apiMock.searchNews).toHaveBeenCalledWith('antigo')

    const tabFeed = deferred<any>()
    apiMock.getFeed.mockReturnValueOnce(tabFeed.promise)
    header = findElement(tree, (element) => element.type === NewsHeader)
    header.props.onTabChange('tecnologia')
    tree = renderPage()

    staleSearch.resolve({ ok: true, articles: [article('old-search')], total: 1 })
    await flushMicrotasks()
    tree = renderPage()
    let feed = findElement(tree, (element) => element.type === NewsFeed)
    expect(feed.props.articles.map((item: NewsArticle) => item.id)).not.toContain('old-search')

    tabFeed.resolve({
      ok: true,
      articles: [article('tech')],
      total: 1,
      offset: 0,
      syncing: false
    })
    await flushMicrotasks()
    tree = renderPage()
    feed = findElement(tree, (element) => element.type === NewsFeed)
    expect(feed.props.articles.map((item: NewsArticle) => item.id)).toEqual(['tech'])
  })

  it('blocks duplicate save requests and dedupes the saved list', async () => {
    let tree = renderPage()
    await flushMicrotasks()
    tree = renderPage()

    const save = deferred<any>()
    apiMock.saveArticle.mockReturnValueOnce(save.promise)
    let feed = findElement(tree, (element) => element.type === NewsFeed)
    const item = feed.props.articles[0] as NewsArticle

    const first = feed.props.onToggleSave(item)
    const second = feed.props.onToggleSave(item)
    expect(apiMock.saveArticle).toHaveBeenCalledTimes(1)

    save.resolve({ ok: true, saved: true })
    await Promise.all([first, second])
    await flushMicrotasks()
    tree = renderPage()

    feed = findElement(tree, (element) => element.type === NewsFeed)
    expect(feed.props.savedArticleIds.has(item.id)).toBe(true)
    const header = findElement(tree, (element) => element.type === NewsHeader)
    expect(header.props.savedCount).toBe(1)
  })

  it('rolls back optimistic feedback when saving it fails', async () => {
    let tree = renderPage()
    await flushMicrotasks()
    tree = renderPage()

    const feedback = deferred<any>()
    apiMock.setArticleFeedback.mockReturnValueOnce(feedback.promise)
    let feed = findElement(tree, (element) => element.type === NewsFeed)
    const item = feed.props.articles[0] as NewsArticle

    const pending = feed.props.onFeedback(item, 'like')
    tree = renderPage()
    feed = findElement(tree, (element) => element.type === NewsFeed)
    expect(feed.props.feedback[item.id]).toBe('like')

    feedback.resolve({ ok: false, error: 'offline' })
    await pending
    await flushMicrotasks()
    tree = renderPage()
    feed = findElement(tree, (element) => element.type === NewsFeed)
    expect(feed.props.feedback[item.id]).toBeUndefined()
  })

  it('filters host events before refreshing saved articles', async () => {
    let tree = renderPage()
    await flushMicrotasks()
    tree = renderPage()

    eventMock.options = []
    tree = renderPage()
    apiMock.listSavedArticles.mockClear()

    for (const options of eventMock.options) {
      options.onEvent({ eventType: 'other_extension_event', data: {} })
    }
    await flushMicrotasks()
    expect(apiMock.listSavedArticles).not.toHaveBeenCalled()

    for (const options of eventMock.options) {
      options.onEvent({ eventType: 'news_article_saved', data: {} })
    }
    await flushMicrotasks()
    expect(apiMock.listSavedArticles).toHaveBeenCalledTimes(1)
  })

  it('reports settings save results and refreshes the feed only on success', async () => {
    let tree = renderPage()
    await flushMicrotasks()
    tree = renderPage()

    const header = findElement(tree, (element) => element.type === NewsHeader)
    header.props.onOpenSettings()
    tree = renderPage()
    const settings = findElement(tree, (element) => element.type === SourcesSettingsModal)
    expect(settings).toBeTruthy()

    apiMock.updateProfile.mockResolvedValueOnce({ ok: false })
    expect(await settings!.props.onSave({ languages: ['en-US'] })).toBe(false)
    expect(apiMock.refreshFeeds).not.toHaveBeenCalled()

    apiMock.updateProfile.mockResolvedValueOnce({ ok: true, profile: profile() })
    expect(await settings!.props.onSave({ languages: ['en-US'] })).toBe(true)
    await flushMicrotasks()
    expect(apiMock.refreshFeeds).toHaveBeenCalledTimes(1)
  })

  it('shows panel errors with retry and refetches when the panel regains focus', async () => {
    apiMock.getFeed.mockResolvedValueOnce({ ok: false, error: 'offline' })
    let tree = renderPanel()
    await flushMicrotasks()
    tree = renderPanel()

    expect(textOf(tree)).toContain('offline')
    const retry = findElement(
      tree,
      (element) => element.type === 'button' && textOf(element.props.children) === 'app.retry'
    )
    expect(retry).toBeTruthy()

    apiMock.getFeed.mockResolvedValueOnce({
      ok: true,
      articles: [article('panel-news')],
      total: 1,
      offset: 0
    })
    await retry.props.onClick()
    await flushMicrotasks()
    tree = renderPanel()
    expect(textOf(tree)).toContain('Titulo panel-news')

    // A focus event triggers another refetch while keeping the panel fresh.
    const focusListeners = fakeWindow.listeners.get('focus')
    expect(focusListeners && focusListeners.size).toBeGreaterThan(0)
    for (const listener of focusListeners || []) listener({ type: 'focus' })
    await flushMicrotasks()
    renderPanel()
    expect(apiMock.getFeed).toHaveBeenCalledTimes(3)
  })
})
