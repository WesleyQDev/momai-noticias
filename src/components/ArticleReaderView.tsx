import React, { useState, useEffect, useRef } from 'react'
import type { ArticleFeedback, NewsArticle } from '../services/types'
import { useExtensionLocale } from '../services/i18n'
import { THEME_CLASSES } from '../services/theme'
import { newsApi } from '../services/api'
import { ArticleActions } from './ArticleActions'

interface ArticleReaderViewProps {
  article: NewsArticle
  isSaved?: boolean
  feedback?: ArticleFeedback | null
  onFeedback?: (article: NewsArticle, type: ArticleFeedback) => void
  onToggleSave: (article: NewsArticle) => void
  onBack: () => void
}

type EmbedStatus = 'checking' | 'embeddable' | 'blocked'

export const ArticleReaderView: React.FC<ArticleReaderViewProps> = ({
  article,
  isSaved = false,
  feedback = null,
  onFeedback,
  onToggleSave,
  onBack
}) => {
  const { t } = useExtensionLocale()
  const [isLoadingIframe, setIsLoadingIframe] = useState(true)
  const [iframeKey, setIframeKey] = useState(0)
  const [embedStatus, setEmbedStatus] = useState<EmbedStatus>(() => (article.url ? 'embeddable' : 'blocked'))
  const iframeRef = useRef<HTMLIFrameElement>(null)

  // Escape key handler to go back
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onBack()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onBack])

  // In MomAI (Electron), the host main process automatically strips X-Frame-Options
  // and frame-ancestors headers on subFrame requests, so articles render directly
  // inside the in-app iframe. We verify if the URL exists and is not a private IP.
  useEffect(() => {
    let alive = true
    setIsLoadingIframe(true)
    setIframeKey(0)

    if (!article.url) {
      setEmbedStatus('blocked')
      setIsLoadingIframe(false)
      return () => {
        alive = false
      }
    }

    setEmbedStatus('embeddable')

    newsApi
      .checkArticleEmbed(article.url)
      .then((res) => {
        if (!alive) return
        if (res.ok && res.embeddable === false) {
          setEmbedStatus('blocked')
        }
      })
      .catch(() => {
        // Fallback: stay embeddable
      })

    return () => {
      alive = false
    }
  }, [article.url])

  const handleOpenExternal = () => {
    if (article.url) {
      window.open(article.url, '_blank', 'noopener,noreferrer')
    }
  }

  const handleReload = () => {
    setIsLoadingIframe(true)
    setIframeKey((k) => k + 1)
  }

  let domain = article.sourceName
  try {
    if (article.url) {
      domain = new URL(article.url).hostname.replace(/^www\./, '')
    }
  } catch {}


  return (
    <div className="w-full h-full flex flex-col bg-bg text-text overflow-hidden font-sans">
      {/* Top Browser Bar */}
      <div className="bg-card border-b border-border shadow-xs px-3 sm:px-6 py-2.5 flex items-center justify-between gap-3 shrink-0 z-20">
        {/* Left: Back & Refresh buttons */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onBack}
            className={`${THEME_CLASSES.buttonSecondary} !py-1.5 !px-3 text-xs flex items-center gap-1.5 ${THEME_CLASSES.focusRing}`}
            title={t('app.backToFeed')}
            aria-label={t('app.backToFeed')}
          >
            <span aria-hidden="true">←</span>
            <span className="font-semibold hidden sm:inline" aria-hidden="true">{t('app.back')}</span>
          </button>

          <button
            type="button"
            onClick={handleReload}
            className={`${THEME_CLASSES.buttonGhost} p-1.5 ${THEME_CLASSES.focusRing}`}
            title={t('app.reload')}
            aria-label={t('app.reload')}
          >
            <svg className={`w-3.5 h-3.5 ${isLoadingIframe ? 'animate-spin text-accent' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true" focusable="false">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
          </button>
        </div>

        {/* Center: Address / Page Title pill */}
        <div className="flex-1 max-w-xl flex items-center justify-center min-w-0">
          <div className="w-full bg-sidebar border border-border/80 rounded-xl px-3 py-1.5 flex items-center gap-2 text-xs min-w-0">
            <span className="text-accent text-[11px] shrink-0">🔒</span>
            <span className="font-semibold text-text truncate">
              {article.title}
            </span>
            <span className="text-text-muted shrink-0 text-[10px] hidden sm:inline">
              ({domain})
            </span>
          </div>
        </div>

        {/* Right: shared feedback/copy/share/save actions and External Open */}
        <div className="flex items-center gap-1.5 shrink-0">
          <ArticleActions
            article={article}
            isSaved={isSaved}
            feedback={feedback}
            onFeedback={onFeedback}
            onToggleSave={onToggleSave}
            variant="reader"
          />

          <button
            type="button"
            onClick={handleOpenExternal}
            className={`${THEME_CLASSES.buttonPrimary} !py-1 !px-2.5 text-xs flex items-center gap-1`}
            title={t('app.openInBrowser')}
            aria-label={t('app.openInBrowser')}
          >
            <span className="hidden sm:inline" aria-hidden="true">{t('app.browser')}</span>
            <span aria-hidden="true">↗</span>
          </button>
        </div>
      </div>

      {/* Loading bar */}
      {isLoadingIframe && embedStatus === 'embeddable' && (
        <div className="w-full h-0.5 bg-sidebar overflow-hidden shrink-0">
          <div className="w-full h-full bg-accent animate-pulse" />
        </div>
      )}

      {embedStatus === 'checking' ? (
        <div className="flex-1 w-full h-full flex items-center justify-center bg-bg">
          <p className="text-xs text-text-muted">{t('app.loading')}</p>
        </div>
      ) : embedStatus === 'blocked' ? (
        <div className="flex-1 w-full h-full flex flex-col items-center justify-center text-center px-6 bg-bg">
          <h2 className="text-base font-bold text-text mb-1">{t('app.embedBlockedTitle')}</h2>
          <p className="text-xs text-text-muted max-w-md mb-5">
            {t('app.embedBlockedDesc', { site: domain })}
          </p>
          <button onClick={handleOpenExternal} className={`${THEME_CLASSES.buttonPrimary} text-xs`}>
            {t('app.openInBrowser')}
          </button>
        </div>
      ) : (
        /* Direct In-App Live Article Viewer */
        <div className="flex-1 w-full h-full relative bg-card">
          <iframe
            key={iframeKey}
            ref={iframeRef}
            src={article.url}
            title={article.title}
            onLoad={() => setIsLoadingIframe(false)}
            className="w-full h-full border-0"
            allow="autoplay; fullscreen; picture-in-picture; clipboard-read; clipboard-write; encrypted-media; gyroscope; accelerometer; web-share"
            sandbox="allow-same-origin allow-scripts allow-popups allow-forms allow-presentation allow-downloads"
          />
        </div>
      )}
    </div>
  )
}
