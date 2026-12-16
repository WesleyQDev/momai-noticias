// src/components/NewsListItem.tsx
// Linha de matéria no estilo editorial: miniatura à direita, texto com respiro
// e ações discretas que aparecem ao passar o mouse.
import React, { memo, useCallback, useState, useEffect } from 'react'
import type { ArticleFeedback, NewsArticle } from '../services/types'
import { useExtensionLocale, formatRelativeTime } from '../services/i18n'
import sdk from 'momai:sdk'
import { isImageCached, markImageCached } from '../services/image-cache'
import { getProxiedImageUrl } from '../services/image-proxy-url'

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
  const [copied, setCopied] = useState(false)
  const [imageError, setImageError] = useState(false)
  const displayImageUrl = getProxiedImageUrl(article.image)
  const [imageLoaded, setImageLoaded] = useState(() => isImageCached(displayImageUrl))

  useEffect(() => {
    setImageError(false)
    if (isImageCached(displayImageUrl)) {
      setImageLoaded(true)
    }
    // displayImageUrl derives from article.image, so the raw URL stays the dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [article.id, article.image])

  const handleCopy = useCallback(
    (event: React.MouseEvent) => {
      event.stopPropagation()
      if (!article.url) return
      navigator.clipboard.writeText(article.url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    },
    [article.url]
  )

  const handleSave = useCallback(
    (event: React.MouseEvent) => {
      event.stopPropagation()
      onToggleSave(article)
    },
    [article, onToggleSave]
  )

  const handleShare = useCallback(
    (event: React.MouseEvent) => {
      event.stopPropagation()
      sdk.share?.open({
        title: article.title,
        text: article.summary || article.title,
        url: article.url
      })
    },
    [article]
  )

  const handleFeedback = useCallback(
    (event: React.MouseEvent, type: ArticleFeedback) => {
      event.stopPropagation()
      onFeedback?.(article, type)
    },
    [article, onFeedback]
  )

  const handleClick = useCallback(() => onArticleClick(article), [article, onArticleClick])

  const handleImageLoad = useCallback(() => {
    markImageCached(displayImageUrl)
    setImageLoaded(true)
  }, [displayImageUrl])

  const handleImageError = useCallback(() => setImageError(true), [])

  const isDifferentLanguage = article.language && !article.language.startsWith(locale.split('-')[0])

  return (
    <article
      onClick={handleClick}
      className="group cursor-pointer flex items-start gap-5 py-5 px-3.5 -mx-3.5 rounded-xl border-b border-border/60 transition-all duration-300 ease-out hover:bg-sidebar/40 hover:shadow-xs"
    >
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

        {/* Altura reservada: as ações aparecem no hover sem empurrar o layout */}
        <div className="mt-2 h-6 flex items-center">
          <div className="hidden group-hover:flex items-center gap-1 text-text-muted">
            <button
              onClick={handleCopy}
              title={copied ? t('app.copied') : t('app.copyLink')}
              className="p-1 hover:text-text transition-colors"
            >
              {copied ? (
                <span className="text-accent font-bold text-xs">✓</span>
              ) : (
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15.666 3.888A2.25 2.25 0 0013.5 2.25h-3c-1.03 0-1.9.693-2.166 1.638m7.332 0c.055.194.084.4.084.612v0a.75.75 0 01-.75.75H9a.75.75 0 01-.75-.75v0c0-.212.03-.418.084-.612m7.332 0c.646.049 1.288.11 1.927.184 1.1.128 1.907 1.077 1.907 2.185V19.5a2.25 2.25 0 01-2.25 2.25H6.75A2.25 2.25 0 014.5 19.5V6.257c0-1.108.806-2.057 1.907-2.185a48.208 48.208 0 011.927-.184" />
                </svg>
              )}
            </button>
            <button
              onClick={handleShare}
              title={t('app.share')}
              className="p-1 hover:text-text transition-colors"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M7.217 10.907a2.25 2.25 0 100 2.186m0-2.186c.18.324.283.696.283 1.093s-.103.77-.283 1.093m0-2.186l9.566-5.314m-9.566 7.5l9.566 5.314m0 0a2.25 2.25 0 103.935 2.186 2.25 2.25 0 00-3.935-2.186zm0-12.814a2.25 2.25 0 103.933-2.185 2.25 2.25 0 00-3.933 2.185z" />
              </svg>
            </button>
            <button
              onClick={(event) => handleFeedback(event, 'like')}
              title={t('app.like')}
              className={`p-1 transition-colors ${feedback === 'like' ? 'text-accent' : 'hover:text-text'}`}
            >
              <svg className="w-3.5 h-3.5" fill={feedback === 'like' ? 'currentColor' : 'none'} viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M14 10h4.764a2 2 0 011.789 2.894l-3.5 7A2 2 0 0115.263 21h-4.017c-.163 0-.326-.02-.485-.06L7 20m7-10V5a2 2 0 00-2-2h-.095c-.5 0-.905.405-.905.905 0 .714-.211 1.412-.608 2.006L7 11v9m7-10h-2M7 20H5a2 2 0 01-2-2v-6a2 2 0 012-2h2.5" />
              </svg>
            </button>
            <button
              onClick={(event) => handleFeedback(event, 'dislike')}
              title={t('app.dislike')}
              className={`p-1 transition-colors ${feedback === 'dislike' ? 'text-error' : 'hover:text-text'}`}
            >
              <svg className="w-3.5 h-3.5" fill={feedback === 'dislike' ? 'currentColor' : 'none'} viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M10 14H5.236a2 2 0 01-1.789-2.894l3.5-7A2 2 0 018.736 3h4.018a2 2 0 01.485.06l3.76.94m-7 10v5a2 2 0 002 2h.096c.5 0 .905-.405.905-.904 0-.715.211-1.413.608-2.008L17 13V4m-7 10h2m5-10h2a2 2 0 012 2v6a2 2 0 01-2 2h-2.5" />
              </svg>
            </button>
            <button
              onClick={handleSave}
              title={isSaved ? t('app.removeSaved') : t('app.save')}
              className={`p-1 transition-colors ${isSaved ? 'text-accent' : 'hover:text-text'}`}
            >
              <svg className="w-3.5 h-3.5" fill={isSaved ? 'currentColor' : 'none'} viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" />
              </svg>
            </button>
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
