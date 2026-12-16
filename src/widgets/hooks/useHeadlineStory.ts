import { useCallback, useEffect, useRef, useState } from 'react'
import { useExtensionEvents } from 'momai:events'
import { fetchHeadlineStories } from '../services/widgetNews'
import { orderStoriesByPhoto, pickNextStory } from '../services/storyRotation'
import type { HeadlineRow } from '../services/headlineItems'

const BATCH_SIZE = 20
const QUEUE_REFRESH_MS = 5 * 60_000

interface HeadlineStoryState {
  loading: boolean
  error: string
  story: HeadlineRow | null
}

interface InternalHeadlineStoryState extends HeadlineStoryState {
  scope: string
}

function scopeKey(key: string, topic: string): string {
  return `${key}\u0000${topic}`
}

function buildSeed(key: string, topic: string): string {
  return `${key}:${topic}:${new Date().toISOString().slice(0, 10)}`
}

/**
 * Keeps one story on display and swaps it for a new one whenever this
 * instance becomes the visible item of its group (generic `widget_activated`
 * hook), so rotating carousels always land on fresh content. Stories with a
 * photo are preferred; the batch is refreshed in the background so the queue
 * does not go stale in long sessions.
 */
export function useHeadlineStory(
  instanceId?: string,
  widgetId?: string,
  topic?: string
): HeadlineStoryState {
  const key = instanceId || widgetId || 'headlines'
  const activeTopic = topic || ''
  const scope = scopeKey(key, activeTopic)

  const [state, setState] = useState<InternalHeadlineStoryState>({
    scope,
    story: null,
    loading: true,
    error: ''
  })

  const queueRef = useRef<HeadlineRow[]>([])
  const storyRef = useRef<HeadlineRow | null>(null)
  const storyIdRef = useRef<string | null>(null)
  const requestRef = useRef(0)
  const epochRef = useRef(0)
  const queueVersionRef = useRef(0)
  const activeAdvancesRef = useRef(0)
  const scopeRef = useRef(scope)
  const topicRef = useRef(activeTopic)
  const seedRef = useRef(buildSeed(key, activeTopic))

  const fetchQueue = useCallback(async (): Promise<HeadlineRow[]> => {
    const topic = topicRef.current
    const seed = seedRef.current
    const rows = await fetchHeadlineStories(BATCH_SIZE, topic || undefined, seed)
    return orderStoriesByPhoto(rows, seed)
  }, [])

  const advance = useCallback(async () => {
    const requestId = requestRef.current + 1
    requestRef.current = requestId
    const epoch = epochRef.current
    const requestScope = scopeRef.current
    activeAdvancesRef.current += 1

    try {
      let pick = pickNextStory(queueRef.current, storyIdRef.current)
      if (!pick.story) {
        const rows = await fetchQueue()
        if (requestId !== requestRef.current || epoch !== epochRef.current) return
        pick = pickNextStory(rows, storyIdRef.current)
      }
      if (requestId !== requestRef.current || epoch !== epochRef.current) return

      queueRef.current = pick.remaining
      queueVersionRef.current += 1

      if (pick.story) {
        storyIdRef.current = pick.story.id
        storyRef.current = pick.story
      }
      setState({
        scope: requestScope,
        story: storyRef.current,
        loading: false,
        error: ''
      })
    } catch (err) {
      if (requestId !== requestRef.current || epoch !== epochRef.current) return
      if (storyRef.current) {
        // Transient failure: keep the valid story already on screen and log it.
        console.error('[momai-noticias:widget] Failed to advance headline story:', err)
        setState({
          scope: requestScope,
          story: storyRef.current,
          loading: false,
          error: ''
        })
        return
      }
      setState({
        scope: requestScope,
        story: null,
        loading: false,
        error: err instanceof Error ? err.message : 'Load failed.'
      })
    } finally {
      activeAdvancesRef.current = Math.max(0, activeAdvancesRef.current - 1)
    }
  }, [fetchQueue])

  // Single lifecycle effect for both key and topic: reset synchronously and
  // start exactly one advance per change instead of racing two effects.
  useEffect(() => {
    epochRef.current += 1
    requestRef.current += 1
    scopeRef.current = scope
    topicRef.current = activeTopic
    seedRef.current = buildSeed(key, activeTopic)
    queueRef.current = []
    queueVersionRef.current += 1
    storyRef.current = null
    storyIdRef.current = null
    setState({
      scope,
      story: null,
      loading: true,
      error: ''
    })
    void advance()
  }, [activeTopic, advance, key, scope])

  useEffect(() => {
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return
      if (activeAdvancesRef.current > 0) return

      const epoch = epochRef.current
      const request = requestRef.current
      const version = queueVersionRef.current
      void (async () => {
        try {
          const rows = await fetchQueue()
          if (epoch !== epochRef.current) return
          if (request !== requestRef.current) return
          if (version !== queueVersionRef.current) return
          if (activeAdvancesRef.current > 0) return
          queueRef.current = rows
          queueVersionRef.current += 1
        } catch (err) {
          // Background refresh only: the story on screen stays untouched.
          console.error('[momai-noticias:widget] Failed to refresh headline queue:', err)
        }
      })()
    }, QUEUE_REFRESH_MS)
    return () => clearInterval(timer)
  }, [fetchQueue])

  const handleEvent = useCallback(
    (event: any) => {
      if (!event || event.eventType !== 'widget_activated') return
      const data = event.data ?? {}
      const mine = key !== 'headlines' && (data.instanceId === key || data.widgetId === key)
      if (!mine) return
      void advance()
    },
    [key, advance]
  )
  useExtensionEvents({ onEvent: handleEvent })

  const current =
    state.scope === scope
      ? state
      : { scope, story: null, loading: true, error: '' }

  return { loading: current.loading, error: current.error, story: current.story }
}
