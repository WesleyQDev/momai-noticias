// src/services/share-article.ts
// Wraps the optional host share bridge with feature detection and error
// handling so UI actions never call a missing/failing API blindly.
import sdk from 'momai:sdk'
import type { NewsArticle } from './types'

export function canShare(): boolean {
  return typeof sdk?.share?.open === 'function'
}

export async function shareArticle(
  article: Pick<NewsArticle, 'title' | 'summary' | 'url'>
): Promise<boolean> {
  if (!article.url || typeof sdk?.share?.open !== 'function') return false

  try {
    const result = await sdk.share.open({
      title: article.title,
      text: article.summary || article.title,
      url: article.url
    })
    return result?.shared !== false
  } catch {
    return false
  }
}
