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
  default: {}
}))

const eventMock = vi.hoisted(() => ({ options: null as any }))
vi.mock('momai:events', () => ({
  useExtensionEvents: (options: any) => {
    eventMock.options = options
  }
}))

const apiMock = vi.hoisted(() => ({ getFeed: vi.fn() }))
vi.mock('../src/services/api', () => ({ newsApi: apiMock }))

import { useFeedPagination } from '../src/hooks/useFeedPagination'
import type { NewsArticle } from '../src/services/types'

function article(id: string): NewsArticle {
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
    language: 'pt-BR'
  }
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

describe('useFeedPagination', () => {
  let result: ReturnType<typeof useFeedPagination>

  function render(isActive = true) {
    harness.beginRender()
    result = useFeedPagination({ isActive })
    harness.flushEffects()
    return result
  }

  beforeEach(() => {
    harness.reset()
    eventMock.options = null
    apiMock.getFeed.mockReset()
  })

  afterEach(() => {
    harness.reset()
    vi.useRealTimers()
  })

  it('gives each goToPage request its own token and ignores stale responses', async () => {
    render()
    const first = deferred<any>()
    const second = deferred<any>()
    apiMock.getFeed.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)

    const page2 = result.goToPage(2)
    const page3 = result.goToPage(3)

    second.resolve({
      ok: true,
      articles: [article('page3')],
      total: 45,
      offset: 30,
      cursor: 'c3',
      syncing: false
    })
    await page3
    render()
    expect(result.page).toBe(3)
    expect(result.articles.map((item) => item.id)).toEqual(['page3'])

    first.resolve({
      ok: true,
      articles: [article('page2')],
      total: 45,
      offset: 15,
      cursor: 'c2',
      syncing: false
    })
    await page2
    render()
    expect(result.page).toBe(3)
    expect(result.articles.map((item) => item.id)).toEqual(['page3'])
  })

  it('clears loading flags and syncing when setStatic supersedes an in-flight page', async () => {
    render()
    const pending = deferred<any>()
    apiMock.getFeed.mockReturnValueOnce(pending.promise)

    const request = result.goToPage(2)
    render()
    expect(result.isLoadingPage).toBe(true)

    result.setStatic([article('static')], 1)
    render()
    expect(result.isLoadingPage).toBe(false)
    expect(result.syncing).toBe(false)
    expect(result.articles.map((item) => item.id)).toEqual(['static'])

    pending.resolve({
      ok: true,
      articles: [article('stale')],
      total: 30,
      offset: 15,
      cursor: 'c2',
      syncing: true
    })
    await request
    render()
    expect(result.isLoadingPage).toBe(false)
    expect(result.articles.map((item) => item.id)).toEqual(['static'])
  })

  it('resets syncing when a pagination request fails', async () => {
    vi.useFakeTimers()
    render()
    apiMock.getFeed.mockResolvedValueOnce({
      ok: true,
      articles: [article('first')],
      total: 30,
      offset: 0,
      syncing: true
    })
    await result.goToPage(1)
    render()
    expect(result.syncing).toBe(true)

    apiMock.getFeed.mockResolvedValueOnce({ ok: false, error: 'boom' })
    const failed = await result.goToPage(2)
    render()
    expect(failed).toEqual({ ok: false, error: 'boom' })
    expect(result.syncing).toBe(false)
    expect(result.isLoadingPage).toBe(false)
  })

  it('filters host events by eventType before refetching the first page', async () => {
    vi.useFakeTimers()
    render()
    apiMock.getFeed.mockResolvedValue({
      ok: true,
      articles: [article('fresh')],
      total: 1,
      offset: 0,
      syncing: false
    })

    expect(eventMock.options?.enabled).toBe(true)
    expect(eventMock.options?.eventType).toBeUndefined()

    eventMock.options.onEvent({ eventType: 'some_other_extension_event', data: {} })
    vi.advanceTimersByTime(1000)
    expect(apiMock.getFeed).not.toHaveBeenCalled()

    eventMock.options.onEvent({ eventType: 'news_feed_updated', data: {} })
    vi.advanceTimersByTime(400)
    expect(apiMock.getFeed).toHaveBeenCalledTimes(1)
  })
})
