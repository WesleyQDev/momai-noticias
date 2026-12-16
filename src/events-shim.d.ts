/**
 * Type-only bridge for the host `momai:events` module.
 * The bundler aliases it to the real renderer hook; tsc resolves it here
 * so host sources (and their ambient globals) never enter this program.
 *
 * The host hook subscribes to the whole extension event hub and returns
 * nothing: callers receive every event and must filter by `eventType`
 * inside `onEvent`.
 */
declare module 'momai:events' {
  export interface ExtensionEvent {
    eventType?: string
    data?: any
  }

  export function useExtensionEvents(options: {
    onEvent: (event: ExtensionEvent) => void
    enabled?: boolean
  }): void
}
