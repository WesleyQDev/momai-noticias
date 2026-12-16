// src/components/NewsLead.tsx
// Manchete principal: imagem grande à esquerda, texto editorial à direita.
import React, { memo, useCallback, useState, useEffect } from 'react'
import type { ArticleFeedback, NewsArticle } from '../services/types'
import { useExtensionLocale, formatRelativeTime } from '../services/i18n'
import { isImageCached, markImageCached } from '../services/image-cache'
import { getProxiedImageUrl } from '../services/image-proxy-url'
import { THEME_CLASSES } from '../services/theme'
import { ArticleActions } from './ArticleActions'

interface NewsLeadProps {
  article: NewsArticle
  isSaved: boolean
  feedback?: ArticleFeedback | null
  onFeedback?: (article: NewsArticle, type: ArticleFeedback) => void
  onToggleSave: (article: NewsArticle) => void
  onArticleClick: (article: NewsArticle) => void
}

// UI-18: memoized so feed re-renders that do not change this item's props
// (e.g. each search keystroke in NewsFeed) skip reconciling the lead block.
export const NewsLead = memo(function NewsLead({
  article,
  isSaved,
  feedback = null,
  onFeedback,
  onToggleSave,
  onArticleClick
}: NewsLeadProps) {
  const { t } = useExtensionLocale()
  const [currentImage, setCurrentImage] = useState(article.image)
  const [usingFallbackThumb, setUsingFallbackThumb] = useState(false)
  const [imageError, setImageError] = useState(false)
  const [imageLoaded, setImageLoaded] = useState(() => isImageCached(getProxiedImageUrl(article.image)))

  useEffect(() => {
    setImageError(false)
    setCurrentImage(article.image)
    setUsingFallbackThumb(false)
    setImageLoaded(isImageCached(getProxiedImageUrl(article.image)))
  }, [article.id, article.image])

  const handleImageError = useCallback(() => {
    // If an upgraded UOL/HD image returns 403/404, fallback to the 142x100 thumbnail before giving up
    if (currentImage && /_v2_(900x506|300x200)/.test(currentImage)) {
      const fallback = currentImage.replace(/_v2_(900x506|300x200)/, '_v2_142x100')
      if (fallback !== currentImage) {
        const fallbackProxied = getProxiedImageUrl(fallback, { skipUpgrade: true })
        setUsingFallbackThumb(true)
        setCurrentImage(fallback)
        setImageLoaded(isImageCached(fallbackProxied))
        return
      }
    }
    setImageError(true)
  }, [currentImage])

  const topic = article.canonicalTopics?.[0] || 'geral'
  // currentImage stays raw for the UOL dimension fallback above; only the
  // rendered src (and its cache keys) go through the host proxy. Keep the
  // explicit low-res fallback instead of letting the upgrader undo it.
  const proxiedImageUrl = getProxiedImageUrl(currentImage, {
    skipUpgrade: usingFallbackThumb
  })
  const hasImage = Boolean(proxiedImageUrl) && !imageError

  const handleImageLoad = useCallback(() => {
    if (proxiedImageUrl) markImageCached(proxiedImageUrl)
    setImageLoaded(true)
  }, [proxiedImageUrl])

  return (
    <article
      className={`group relative cursor-pointer ${hasImage ? 'grid grid-cols-1 sm:grid-cols-2 gap-6 sm:gap-8' : 'block'} pb-2`}
    >
      <button
        type="button"
        onClick={() => onArticleClick(article)}
        data-article-trigger={article.id || article.url}
        aria-label={article.title}
        className={`absolute inset-0 z-10 cursor-pointer rounded-xl border-0 bg-transparent p-0 ${THEME_CLASSES.focusRing}`}
      />
      {hasImage && (
        <div className="w-full h-56 sm:h-64 overflow-hidden rounded-xl bg-sidebar relative shadow-xs">
          <img
            src={proxiedImageUrl}
            alt={article.title}
            onError={handleImageError}
            onLoad={handleImageLoad}
            className={`w-full h-full object-cover transition-opacity duration-300 ${
              imageLoaded ? 'opacity-100' : 'opacity-0'
            }`}
            loading="eager"
            decoding="async"
            referrerPolicy="no-referrer"
          />
        </div>
      )}

      <div className="min-w-0 flex flex-col justify-center">
        <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest">
          <span className="text-accent">{t(`topics.${topic}`)}</span>
          <span className="text-text-muted/70">•</span>
          <span className="text-text-muted truncate">{article.sourceName}</span>
        </div>

        <h2 className="mt-2.5 text-2xl sm:text-3xl font-extrabold leading-tight tracking-tight text-text line-clamp-3">
          {article.title}
        </h2>

        {article.summary && (
          <p className="mt-3 text-[13px] leading-relaxed text-text-muted line-clamp-3">
            {article.summary}
          </p>
        )}

        <div className="mt-4 flex items-center justify-between text-[11px] text-text-muted">
          <time className="tabular-nums">{formatRelativeTime(article.publishedAt, t)}</time>
          <ArticleActions
            article={article}
            isSaved={isSaved}
            feedback={feedback}
            onFeedback={onFeedback}
            onToggleSave={onToggleSave}
            variant="lead"
          />
        </div>
      </div>
    </article>
  )
})
