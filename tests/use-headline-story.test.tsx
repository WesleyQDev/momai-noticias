// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { fetchHeadlineStoriesMock, eventState } = vi.hoisted(() => ({
  fetchHeadlineStoriesMock: vi.fn(),
  eventState: { current: null as { onEvent?: (event: any) => void } | null }
}))

vi.mock('momai:events', () => ({
  useExtensionEvents: (options: { onEvent?: (event: any) => void }) => {
    eventState.current = options
  }
}))

vi.mock('../src/widgets/services/widgetNews', () => ({
  fetchHeadlineStories: fetchHeadlineStoriesMock
}))

import { act, renderHook, waitFor } from '@testing-library/react'
import { useHeadlineStory } from '../src/widgets/hooks/useHeadlineStory'
import type { HeadlineRow } from '../src/widgets/services/headlineItems'

function row(id: string, image = 'https://example.com/photo.jpg'): HeadlineRow {
  return {
    id,
    title: `Titulo ${id}`,
    source: 'Fonte',
    image,
    publishedAt: Date.now(),
    url: `https://example.com/${id}`
  }
}

describe('useHeadlineStory', () => {
  beforeEach(() => {
    fetchHeadlineStoriesMock.mockReset()
    eventState.current = null
  })

  it('loads the queue and advances on widget_activated without refetching', async () => {
    fetchHeadlineStoriesMock.mockResolvedValue([row('a'), row('b')])
    const { result } = renderHook(() => useHeadlineStory('inst-1', 'headlines', ''))

    expect(result.current.loading).toBe(true)
    await waitFor(() => expect(result.current.loading).toBe(false))

    expect(result.current.error).toBe('')
    expect(result.current.story).not.toBeNull()
    expect(fetchHeadlineStoriesMock).toHaveBeenCalledWith(
      20,
      undefined,
      expect.stringContaining('inst-1:')
    )
    const firstId = result.current.story!.id

    await act(async () => {
      eventState.current?.onEvent?.({
        eventType: 'widget_activated',
        data: { instanceId: 'inst-1' }
      })
    })

    await waitFor(() => expect(result.current.story!.id).not.toBe(firstId))
    expect(fetchHeadlineStoriesMock).toHaveBeenCalledTimes(1)

    // Events for other widget instances do not affect this one.
    const currentId = result.current.story!.id
    await act(async () => {
      eventState.current?.onEvent?.({
        eventType: 'widget_activated',
        data: { instanceId: 'other-instance' }
      })
    })
    expect(result.current.story!.id).toBe(currentId)
  })

  it('reloads stories when the topic changes', async () => {
    fetchHeadlineStoriesMock.mockImplementation(async (_limit: number, topic?: string) => {
      if (topic === 'tecnologia') return [row('tec-1'), row('tec-2')]
      return [row('geral-1'), row('geral-2')]
    })

    const { result, rerender } = renderHook(
      ({ topic }: { topic: string }) => useHeadlineStory('inst-1', 'headlines', topic),
      { initialProps: { topic: '' } }
    )
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.story?.id).toMatch(/^geral-/)

    rerender({ topic: 'tecnologia' })
    await waitFor(() => {
      expect(result.current.loading).toBe(false)
      expect(result.current.story?.id).toMatch(/^tec-/)
    })
    expect(
      fetchHeadlineStoriesMock.mock.calls.some((call) => call[1] === 'tecnologia')
    ).toBe(true)
  })

  it('reports fetch failures and clears loading', async () => {
    fetchHeadlineStoriesMock.mockRejectedValueOnce(new Error('offline'))
    const { result } = renderHook(() => useHeadlineStory('inst-1', 'headlines', ''))

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.story).toBeNull()
    expect(result.current.error).toBe('headlines_unavailable')
  })

  // Known bug handled by T-WIDGETS (UI-14): topic changes schedule advance
  // twice and concurrent fillQueue calls can overwrite the in-use queue.
  it.todo('runs a single advance on topic change and keeps queue updates under a token (UI-14)')
})
