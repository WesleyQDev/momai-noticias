// src/components/NewsListItem.tsx
// Linha de matéria no estilo editorial: miniatura à direita, texto com respiro
// e ações discretas que aparecem ao passar o mouse, ao focar ou no toque.
import React, { memo, useCallback, useState, useEffect } from 'react'
import type { ArticleFeedback, NewsArticle } from '../services/types'
import { useExtensionLocale, formatRelativeTime } from '../services/i18n'
import { isImageCached, markImageCached } from '../services/image-cache'
import { getProxiedImageUrl } from '../services/image-proxy-url'
import { THEME_CLASSES } from '../services/theme'
import { ArticleActions } from './ArticleActions'

interface NewsListItemProps {
  article: NewsArticle
  isSaved: boolean
  feedback?: ArticleFeedback | null
  onFeedback?: (article: NewsArticle, type: ArticleFeedback) => void
  onToggleSave: (article: NewsArticle) => void
  onArticleClick: (article: NewsArticle) => void
  priority?: boolean
}

// UI-18: memoized so feed re-renders that do not change this item's props
// (e.g. each search keystroke in NewsFeed) skip reconciling the whole row.
export const NewsListItem = memo(function NewsListItem({
  article,
  isSaved,
  feedback = null,
  onFeedback,
  onToggleSave,
  onArticleClick,
  priority = false
}: NewsListItemProps) {
  const { t, locale } = useExtensionLocale()
  const [imageError, setImageError] = useState(false)
  const displayImageUrl = getProxiedImageUrl(article.image)
  const [imageLoaded, setImageLoaded] = useState(() => isImageCached(displayImageUrl))

  useEffect(() => {
    setImageError(false)
    setImageLoaded(isImageCached(displayImageUrl))
    // displayImageUrl derives from article.image, so the raw URL stays the dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [article.id, article.image])

  const handleImageError = useCallback(() => setImageError(true), [])
  const handleImageLoad = useCallback(() => {
    if (displayImageUrl) markImageCached(displayImageUrl)
    setImageLoaded(true)
  }, [displayImageUrl])

  const isDifferentLanguage = article.language && !article.language.startsWith(locale.split('-')[0])

  return (
    <article
      className="group relative flex items-start gap-5 py-5 px-3.5 -mx-3.5 rounded-xl border-b border-border/60 cursor-pointer transition-all duration-300 ease-out hover:bg-sidebar/40 hover:shadow-xs"
    >
      <button
        type="button"
        onClick={() => onArticleClick(article)}
        data-article-trigger={article.id || article.url}
        aria-label={article.title}
        className={`absolute inset-0 z-10 cursor-pointer rounded-xl border-0 bg-transparent p-0 ${THEME_CLASSES.focusRing}`}
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-[11px] text-text-muted">
          <span className="font-semibold truncate">{article.sourceName}</span>
          <span>•</span>
          <time className="tabular-nums shrink-0">{formatRelativeTime(article.publishedAt, t)}</time>
          {isDifferentLanguage && <span className="shrink-0">({article.language})</span>}
        </div>

        <h3 className="mt-1.5 text-base font-bold leading-snug tracking-tight text-text transition-all duration-200 ease-out group-hover:translate-x-1.5 group-hover:underline group-hover:decoration-text/40 group-hover:underline-offset-4 line-clamp-3">
          {article.title}
        </h3>

        {article.summary && (
          <p className="mt-1 text-[13px] leading-relaxed text-text-muted transition-colors duration-200 group-hover:text-text/85 line-clamp-1">
            {article.summary}
          </p>
        )}

        {/* Altura reservada: as ações aparecem no hover/focus sem empurrar o layout.
            Em telas sem hover (toque) ficam sempre visíveis. */}
        <div className="relative z-20 mt-2 h-6 flex items-center">
          <div className="flex items-center gap-1 transition-opacity duration-150 opacity-100 sm:opacity-0 sm:pointer-events-none sm:group-hover:opacity-100 sm:group-hover:pointer-events-auto sm:group-focus-within:opacity-100 sm:group-focus-within:pointer-events-auto">
            <ArticleActions
              article={article}
              isSaved={isSaved}
              feedback={feedback}
              onFeedback={onFeedback}
              onToggleSave={onToggleSave}
              variant="list"
            />
          </div>
        </div>
      </div>

      {displayImageUrl && !imageError && (
        <div className="w-40 h-28 shrink-0 overflow-hidden rounded-xl bg-sidebar relative shadow-xs transition-shadow duration-300 group-hover:shadow-md">
          <img
            src={displayImageUrl}
            alt={article.title}
            onError={handleImageError}
            onLoad={handleImageLoad}
            className={`w-full h-full object-cover transition-all duration-500 ease-out group-hover:scale-105 group-hover:brightness-[1.02] ${
              imageLoaded ? 'opacity-100' : 'opacity-0'
            }`}
            loading={priority ? 'eager' : 'lazy'}
            decoding="async"
            referrerPolicy="no-referrer"
          />
        </div>
      )}
    </article>
  )
})
