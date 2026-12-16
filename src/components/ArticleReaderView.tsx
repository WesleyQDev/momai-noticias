import React, { useState, useEffect, useRef } from 'react'
import type { ArticleFeedback, NewsArticle } from '../services/types'
import { useExtensionLocale } from '../services/i18n'
import { THEME_CLASSES } from '../services/theme'
import { newsApi } from '../services/api'
import { safeArticleUrl } from '../services/safe-url'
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

export const EMBED_CHECK_TIMEOUT_MS = 8000
// The article is third-party content: keep only what is needed to render it.
// No popups, forms, downloads, presentation APIs or host permissions.
export const EMBED_IFRAME_SANDBOX = 'allow-same-origin allow-scripts'

export const ArticleReaderView: React.FC<ArticleReaderViewProps> = ({
  article,
  isSaved = false,
  feedback = null,
  onFeedback,
  onToggleSave,
  onBack
}) => {
  const { t } = useExtensionLocale()
  const safeUrl = safeArticleUrl(article.url)
  const [isLoadingIframe, setIsLoadingIframe] = useState(true)
  const [iframeKey, setIframeKey] = useState(0)
  const [embedStatus, setEmbedStatus] = useState<EmbedStatus>(() => (safeUrl ? 'checking' : 'blocked'))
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

  // The iframe is only mounted after the worker confirms the site allows
  // framing. While the check runs the reader stays on "checking"; errors,
  // timeouts and non-http(s)/private URLs are treated as blocked.
  useEffect(() => {
    let alive = true
    let settled = false
    setIsLoadingIframe(true)
    setIframeKey(0)

    const targetUrl = safeArticleUrl(article.url)
    if (!targetUrl) {
      setEmbedStatus('blocked')
      setIsLoadingIframe(false)
      return () => {
        alive = false
      }
    }

    setEmbedStatus('checking')

    const timer = setTimeout(() => {
      if (!alive || settled) return
      settled = true
      setEmbedStatus('blocked')
      setIsLoadingIframe(false)
    }, EMBED_CHECK_TIMEOUT_MS)

    newsApi
      .checkArticleEmbed(targetUrl)
      .then((res) => {
        if (!alive || settled) return
        settled = true
        clearTimeout(timer)
        if (res && res.ok && res.embeddable === true) {
          setEmbedStatus('embeddable')
        } else {
          setEmbedStatus('blocked')
          setIsLoadingIframe(false)
        }
      })
      .catch(() => {
        if (!alive || settled) return
        settled = true
        clearTimeout(timer)
        setEmbedStatus('blocked')
        setIsLoadingIframe(false)
      })

    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [article.url])

  const handleOpenExternal = () => {
    if (!safeUrl) return
    window.open(safeUrl, '_blank', 'noopener,noreferrer')
  }

  const handleReload = () => {
    if (!safeUrl || embedStatus !== 'embeddable') return
    setIsLoadingIframe(true)
    setIframeKey((k) => k + 1)
  }

  let domain = article.sourceName
  if (safeUrl) {
    try {
      domain = new URL(safeUrl).hostname.replace(/^www\./, '')
    } catch {}
  }
  const isHttps = safeUrl ? new URL(safeUrl).protocol === 'https:' : false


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
            {isHttps && (
              <span className="text-accent text-[11px] shrink-0" aria-hidden="true">🔒</span>
            )}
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
          {safeUrl && (
            <button onClick={handleOpenExternal} className={`${THEME_CLASSES.buttonPrimary} text-xs`}>
              {t('app.openInBrowser')}
            </button>
          )}
        </div>
      ) : (
        /* Direct In-App Live Article Viewer */
        <div className="flex-1 w-full h-full relative bg-card">
          {safeUrl && (
            <iframe
              key={iframeKey}
              ref={iframeRef}
              src={safeUrl}
              title={article.title}
              onLoad={() => setIsLoadingIframe(false)}
              onError={() => {
                setIsLoadingIframe(false)
                setEmbedStatus('blocked')
              }}
              className="w-full h-full border-0"
              referrerPolicy="no-referrer"
              sandbox={EMBED_IFRAME_SANDBOX}
            />
          )}
        </div>
      )}
    </div>
  )
}
