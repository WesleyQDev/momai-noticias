// src/panel.tsx
// MomAI Notícias side panel and structured chat card renderer registrations

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { registerRenderer, navigateTo } from './registry-bridge'
import { ChatNewsCard } from './components/ChatNewsCard'
import { ChatBriefingCard } from './components/ChatBriefingCard'
import { newsApi } from './services/api'
import { useExtensionLocale, formatRelativeTime } from './services/i18n'
import { THEME_CLASSES } from './services/theme'
import { ExtensionStyles } from './components/ExtensionStyles'
import { safeArticleUrl } from './services/safe-url'
import { panelDayKey, resolvePanelFeedResult } from './services/panel-state'
import type { NewsArticle } from './services/types'

// Register rich cards for chat structured responses
registerRenderer('news_feed', ChatNewsCard)
registerRenderer('news_feed_card', ChatNewsCard)
registerRenderer('news_search', ChatNewsCard)
registerRenderer('news_briefing', ChatBriefingCard)
registerRenderer('news_briefing_card', ChatBriefingCard)

export default function MomAINoticiasPanel() {
  const { t } = useExtensionLocale()
  const [topHeadlines, setTopHeadlines] = useState<NewsArticle[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const requestSeqRef = useRef(0)
  const dayKeyRef = useRef(panelDayKey())

  const loadHeadlines = useCallback(async () => {
    const seq = ++requestSeqRef.current
    setIsLoading(true)
    setError(null)
    try {
      const day = panelDayKey()
      dayKeyRef.current = day
      const res = await newsApi.getFeed({ limit: 5, seed: `panel:${day}` })
      if (seq !== requestSeqRef.current) return
      const outcome = resolvePanelFeedResult(res, t('app.errorLoading'))
      if (outcome.ok) {
        setTopHeadlines(outcome.articles)
        setError(null)
      } else {
        setError(outcome.error)
      }
    } catch (err: any) {
      if (seq === requestSeqRef.current) {
        setError(err?.message || t('app.errorLoading'))
      }
    } finally {
      if (seq === requestSeqRef.current) {
        setIsLoading(false)
      }
    }
  }, [t])

  useEffect(() => {
    void loadHeadlines()

    const handleVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      void loadHeadlines()
    }
    const handleDayChange = () => {
      const today = panelDayKey()
      if (today === dayKeyRef.current) return
      dayKeyRef.current = today
      void loadHeadlines()
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisible)
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', handleVisible)
    }
    const dayTimer = setInterval(handleDayChange, 60_000)

    return () => {
      requestSeqRef.current += 1
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisible)
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', handleVisible)
      }
      clearInterval(dayTimer)
    }
  }, [loadHeadlines])

  return (
    <div className="p-3.5 flex flex-col gap-3 text-xs bg-bg min-h-full">
      <ExtensionStyles />
      <div className="flex items-center justify-between border-b border-border pb-2">
        <div className="flex items-center gap-1.5 font-bold text-text">
          <span>📰</span>
          <span>{t('app.title')}</span>
        </div>
        <button
          type="button"
          onClick={() => navigateTo('/extensions/momai-noticias')}
          className="text-[11px] text-accent font-semibold hover:underline"
        >
          {t('chat.viewMore')}
        </button>
      </div>

      {isLoading ? (
        <div className="space-y-2 py-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-12 rounded-lg bg-sidebar animate-pulse" />
          ))}
        </div>
      ) : error ? (
        <div role="alert" className="flex flex-col items-center gap-2 text-center py-4">
          <p className="text-error">{error}</p>
          <button
            type="button"
            onClick={() => void loadHeadlines()}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold ${THEME_CLASSES.buttonPrimary}`}
          >
            {t('app.retry')}
          </button>
        </div>
      ) : topHeadlines.length === 0 ? (
        <p className="text-text-muted text-center py-4">
          {t('app.emptyFeed')}
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          {topHeadlines.map((art) => {
            const safeUrl = safeArticleUrl(art.url)
            return (
              <a
                key={art.id || art.url}
                href={safeUrl ?? undefined}
                target="_blank"
                rel="noopener noreferrer"
                className="group block p-2 rounded-lg bg-card hover:bg-input border border-border transition-colors"
              >
                <h4 className="font-semibold text-text transition-transform duration-200 group-hover:translate-x-1 line-clamp-2 leading-snug">
                  {art.title}
                </h4>
                <div className="flex items-center gap-1.5 mt-1 text-[10px] text-text-muted">
                  <span className="text-accent">{art.sourceName}</span>
                  <span>•</span>
                  <span>{formatRelativeTime(art.publishedAt, t)}</span>
                </div>
              </a>
            )
          })}
        </div>
      )}

      <button
        type="button"
        onClick={() => navigateTo('/extensions/momai-noticias')}
        className={`w-full py-2 rounded-lg text-xs font-semibold text-center ${THEME_CLASSES.buttonPrimary}`}
      >
        {t('chat.openInApp')}
      </button>
    </div>
  )
}
