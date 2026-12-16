import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const harness = vi.hoisted(() => ({
  stateIndex: 0,
  refIndex: 0,
  callbackIndex: 0,
  effectIndex: 0,
  states: [] as any[],
  stateInitialized: [] as boolean[],
  refs: [] as any[],
  refInitialized: [] as boolean[],
  callbacks: [] as Array<{ fn: Function; deps?: unknown[] }>,
  effects: [] as Array<{ deps?: unknown[]; cleanup?: () => void }>,
  pendingEffects: [] as Array<{ index: number; create: () => unknown; deps?: unknown[] }>,
  args: ['inst-1', 'headlines', ''] as [string?, string?, string?],
  result: { loading: true, error: '', story: null } as {
    loading: boolean
    error: string
    story: { id: string } | null
  },
  scheduled: false,
  dirty: false,
  schedule: () => {},
  render: () => {},
  unmount: () => {}
}))

function depsChanged(previous: unknown[] | undefined, next: unknown[] | undefined): boolean {
  if (!previous || !next) return true
  if (previous.length !== next.length) return true
  return next.some((value, index) => !Object.is(value, previous[index]))
}

vi.mock('react', () => ({
  useState(initial: unknown) {
    const index = harness.stateIndex++
    if (!harness.stateInitialized[index]) {
      harness.states[index] =
        typeof initial === 'function' ? (initial as () => unknown)() : initial
      harness.stateInitialized[index] = true
    }
    const setState = (update: unknown) => {
      const previous = harness.states[index]
      const next = typeof update === 'function' ? (update as (value: unknown) => unknown)(previous) : update
      if (!Object.is(previous, next)) {
        harness.states[index] = next
        harness.schedule()
      }
    }
    return [harness.states[index], setState]
  },
  useRef(initial: unknown) {
    const index = harness.refIndex++
    if (!harness.refInitialized[index]) {
      harness.refs[index] = { current: initial }
      harness.refInitialized[index] = true
    }
    return harness.refs[index]
  },
  useCallback(fn: Function, deps?: unknown[]) {
    const index = harness.callbackIndex++
    const previous = harness.callbacks[index]
    if (!previous || depsChanged(previous.deps, deps)) {
      harness.callbacks[index] = { fn, deps }
    }
    return harness.callbacks[index].fn
  },
  useEffect(create: () => unknown, deps?: unknown[]) {
    const index = harness.effectIndex++
    harness.pendingEffects.push({ index, create, deps })
  }
}))

const mocks = vi.hoisted(() => ({
  fetchHeadlineStories: vi.fn(),
  latestOnEvent: null as null | ((event: any) => void)
}))

vi.mock('../src/widgets/services/widgetNews', () => ({
  fetchHeadlineStories: mocks.fetchHeadlineStories
}))

vi.mock('momai:events', () => ({
  useExtensionEvents: (options: { onEvent?: (event: any) => void }) => {
    mocks.latestOnEvent = options.onEvent ?? null
  }
}))

import { useHeadlineStory } from '../src/widgets/hooks/useHeadlineStory'
import type { HeadlineRow } from '../src/widgets/services/headlineItems'

function row(id: string): HeadlineRow {
  return {
    id,
    title: `Title ${id}`,
    source: 'Source',
    publishedAt: 10
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function renderHook(instanceId?: string, widgetId?: string, topic?: string) {
  harness.args = [instanceId, widgetId, topic]
  harness.render()
  return harness.result
}

function runRender() {
  harness.stateIndex = 0
  harness.refIndex = 0
  harness.callbackIndex = 0
  harness.effectIndex = 0
  harness.pendingEffects.length = 0
  harness.result = useHeadlineStory(harness.args[0], harness.args[1], harness.args[2])
  const pending = harness.pendingEffects.slice()
  harness.pendingEffects.length = 0
  for (const effect of pending) {
    const previous = harness.effects[effect.index]
    if (!previous || depsChanged(previous.deps, effect.deps)) {
      if (previous?.cleanup) previous.cleanup()
      const cleanup = effect.create()
      harness.effects[effect.index] = {
        deps: effect.deps,
        cleanup: typeof cleanup === 'function' ? (cleanup as () => void) : undefined
      }
    }
  }
}

function unmount() {
  for (const effect of harness.effects) {
    if (effect?.cleanup) effect.cleanup()
  }
  harness.effects.length = 0
  harness.callbacks.length = 0
  harness.refs.length = 0
  harness.refInitialized.length = 0
  harness.states.length = 0
  harness.stateInitialized.length = 0
  harness.pendingEffects.length = 0
  harness.scheduled = false
  harness.dirty = false
}

harness.schedule = () => {
  harness.dirty = true
  if (harness.scheduled) return
  harness.scheduled = true
  void Promise.resolve().then(() => {
    harness.scheduled = false
    if (!harness.dirty) return
    harness.dirty = false
    harness.render()
  })
}
harness.render = runRender
harness.unmount = unmount

async function settle() {
  for (let index = 0; index < 12; index += 1) {
    await Promise.resolve()
  }
}

function fireActivation(instanceId = 'inst-1', widgetId = 'headlines') {
  mocks.latestOnEvent?.({
    eventType: 'widget_activated',
    data: { instanceId, widgetId }
  })
}

describe('useHeadlineStory', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    mocks.fetchHeadlineStories.mockReset()
    mocks.latestOnEvent = null
    harness.args = ['inst-1', 'headlines', '']
  })

  afterEach(() => {
    unmount()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('loads once and swaps topics with a single fetch without flashing the old story', async () => {
    mocks.fetchHeadlineStories.mockImplementation((_limit: number, topic?: string) =>
      Promise.resolve([row(topic === 'tecnologia' ? 'tech' : 'home')])
    )

    const initial = renderHook('inst-1', 'headlines', '')
    expect(initial.loading).toBe(true)
    await settle()
    expect(harness.result.story?.id).toBe('home')
    expect(harness.result.loading).toBe(false)
    expect(mocks.fetchHeadlineStories).toHaveBeenCalledTimes(1)

    const swapping = renderHook('inst-1', 'headlines', 'tecnologia')
    expect(swapping.story).toBeNull()
    expect(swapping.loading).toBe(true)

    await settle()
    expect(mocks.fetchHeadlineStories).toHaveBeenCalledTimes(2)
    expect(mocks.fetchHeadlineStories.mock.calls.map((call) => call[1])).toEqual([
      undefined,
      'tecnologia'
    ])
    expect(harness.result.story?.id).toBe('tech')
    expect(harness.result.loading).toBe(false)
  })

  it('ignores an older topic fetch that resolves after the topic changed', async () => {
    const oldFetch = deferred<HeadlineRow[]>()
    const newFetch = deferred<HeadlineRow[]>()
    mocks.fetchHeadlineStories
      .mockImplementationOnce(() => oldFetch.promise)
      .mockImplementationOnce(() => newFetch.promise)

    renderHook('inst-1', 'headlines', '')
    await settle()
    renderHook('inst-1', 'headlines', 'esportes')
    await settle()

    oldFetch.resolve([row('old')])
    await settle()
    expect(harness.result.story).toBeNull()
    expect(harness.result.loading).toBe(true)

    newFetch.resolve([row('sports')])
    await settle()
    expect(harness.result.story?.id).toBe('sports')
    expect(mocks.fetchHeadlineStories).toHaveBeenCalledTimes(2)
  })

  it('does not let a background refresh overwrite a queue consumed concurrently', async () => {
    const refresh = deferred<HeadlineRow[]>()
    const advanceFetch = deferred<HeadlineRow[]>()
    let calls = 0
    mocks.fetchHeadlineStories.mockImplementation(() => {
      calls += 1
      if (calls === 1) return Promise.resolve([row('A')])
      if (calls === 2) return refresh.promise
      return advanceFetch.promise
    })

    renderHook('inst-1', 'headlines', '')
    await settle()
    expect(harness.result.story?.id).toBe('A')

    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(calls).toBe(2)

    fireActivation()
    expect(calls).toBe(3)

    advanceFetch.resolve([row('B'), row('C')])
    await settle()
    const second = harness.result.story?.id
    expect(['B', 'C']).toContain(second)

    refresh.resolve([row('D'), row('E')])
    await settle()
    expect(harness.result.story?.id).toBe(second)

    fireActivation()
    await settle()
    const third = harness.result.story?.id
    expect(['B', 'C']).toContain(third)
    expect(third).not.toBe(second)
    expect(calls).toBe(3)
  })

  it('still applies a background refresh when the queue is idle', async () => {
    let calls = 0
    mocks.fetchHeadlineStories.mockImplementation(() => {
      calls += 1
      if (calls === 1) return Promise.resolve([row('A')])
      return Promise.resolve([row('D')])
    })

    renderHook('inst-1', 'headlines', '')
    await settle()
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    await settle()
    expect(calls).toBe(2)

    fireActivation()
    await settle()
    expect(harness.result.story?.id).toBe('D')
    expect(calls).toBe(2)
  })

  it('keeps the valid story and logs when a later advance fails', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    let calls = 0
    mocks.fetchHeadlineStories.mockImplementation(() => {
      calls += 1
      if (calls === 1) return Promise.resolve([row('A')])
      return Promise.reject(new Error('network down'))
    })

    renderHook('inst-1', 'headlines', '')
    await settle()
    expect(harness.result.story?.id).toBe('A')

    fireActivation()
    await settle()
    expect(calls).toBe(2)
    expect(harness.result.story?.id).toBe('A')
    expect(harness.result.loading).toBe(false)
    expect(harness.result.error).toBe('')
    expect(errorSpy).toHaveBeenCalled()
  })

  it('shows an error when the first load fails and recovers on the next advance', async () => {
    mocks.fetchHeadlineStories
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([row('B')])

    renderHook('inst-1', 'headlines', '')
    await settle()
    expect(harness.result.story).toBeNull()
    expect(harness.result.loading).toBe(false)
    expect(harness.result.error).toBe('headlines_unavailable')

    fireActivation()
    await settle()
    expect(harness.result.story?.id).toBe('B')
    expect(harness.result.error).toBe('')
  })
})
