export function feedRequestKey(topic: string, query: string): string {
  return `${topic}\u0000${query.trim()}`
}

export function normalizeFeedTopic(tab: string): string | undefined {
  if (tab === 'geral' || tab === 'paravoce') return undefined
  return tab
}

export function isFeedRequestCurrent(
  requestSeq: number,
  currentSeq: number,
  requestTopic: string,
  currentTopic: string,
  requestQuery: string,
  currentQuery: string
): boolean {
  return (
    requestSeq === currentSeq &&
    requestTopic === currentTopic &&
    requestQuery.trim() === currentQuery.trim()
  )
}
