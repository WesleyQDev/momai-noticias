import type { ArticleFeedback, NewsArticle, SavedArticle } from './types'

type ArticleIdentity = Pick<NewsArticle, 'id' | 'url'>

export function articleKey(article: ArticleIdentity): string {
  return article.id || article.url
}

export function isArticleSaved(ids: Set<string>, article: ArticleIdentity): boolean {
  return ids.has(article.id) || ids.has(article.url)
}

export function addSavedArticleIds(current: Set<string>, article: ArticleIdentity): Set<string> {
  const next = new Set(current)
  if (article.id) next.add(article.id)
  if (article.url) next.add(article.url)
  return next
}

export function removeSavedArticleIds(current: Set<string>, article: ArticleIdentity): Set<string> {
  const next = new Set(current)
  if (article.id) next.delete(article.id)
  if (article.url) next.delete(article.url)
  return next
}

export function matchesSavedArticle(
  saved: ArticleIdentity,
  article: ArticleIdentity
): boolean {
  return Boolean(
    (article.id && saved.id === article.id) || (article.url && saved.url === article.url)
  )
}

export function prependSavedArticle(
  current: SavedArticle[],
  article: NewsArticle,
  savedAt = Date.now()
): SavedArticle[] {
  if (current.some((saved) => matchesSavedArticle(saved, article))) return current
  return [{ ...article, savedAt }, ...current]
}

export function removeSavedArticle(current: SavedArticle[], article: ArticleIdentity): SavedArticle[] {
  return current.filter((saved) => !matchesSavedArticle(saved, article))
}

export function nextFeedbackValue(
  current: ArticleFeedback | null | undefined,
  type: ArticleFeedback
): ArticleFeedback | null {
  return current === type ? null : type
}

export function applyFeedbackValue(
  current: Record<string, ArticleFeedback>,
  articleId: string,
  value: ArticleFeedback | null
): Record<string, ArticleFeedback> {
  const updated = { ...current }
  if (value) updated[articleId] = value
  else delete updated[articleId]
  return updated
}
