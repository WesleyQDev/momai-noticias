/**
 * Runtime guard for host extension events. The host delivers every event in
 * the hub to each subscriber, so callbacks must filter by `eventType`
 * themselves.
 */
export interface HostExtensionEvent {
  eventType?: string
  data?: unknown
}

export function isExtensionEventType(event: unknown, expected: string): boolean {
  return Boolean(
    event &&
      typeof event === 'object' &&
      (event as HostExtensionEvent).eventType === expected
  )
}
