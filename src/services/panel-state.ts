import type { NewsArticle } from './types'

export function panelDayKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10)
}

export interface PanelFeedResult {
  ok?: boolean
  articles?: NewsArticle[]
  error?: string
}

export interface PanelFeedOutcome {
  ok: boolean
  articles: NewsArticle[]
  error: string | null
}

export function resolvePanelFeedResult(
  res: PanelFeedResult | null | undefined,
  fallbackError: string
): PanelFeedOutcome {
  if (res && res.ok && Array.isArray(res.articles)) {
    return { ok: true, articles: res.articles, error: null }
  }
  return {
    ok: false,
    articles: [],
    error: (res && res.error) || fallbackError
  }
}
