// src/components/NewsTickerBar.tsx
// Faixa de cotações de mercado e notícias urgentes/pesquisas em letreiro contínuo
import React, { memo, useCallback, useEffect, useRef, useState } from 'react'
import { newsApi } from '../services/api'
import { useExtensionLocale, translateQuoteLabel } from '../services/i18n'
import { THEME_CLASSES } from '../services/theme'
import type { TickerItem, NewsArticle } from '../services/types'

interface NewsTickerBarProps {
  onArticleClick?: (article: NewsArticle) => void
  onQuoteClick?: (quoteLabel: string) => void
  isRefreshing?: boolean
}

interface NewsTickerMarqueeProps {
  items: TickerItem[]
  onArticleClick?: (article: NewsArticle) => void
  onQuoteClick?: (quoteLabel: string) => void
}

export const NewsTickerMarquee: React.FC<NewsTickerMarqueeProps> = ({
  items,
  onArticleClick,
  onQuoteClick
}) => {
  const { t } = useExtensionLocale()

  // Ensure sufficient items so each track is wider than wide monitors
  let baseItems = items
  if (baseItems.length > 0 && baseItems.length < 8) {
    baseItems = [...baseItems, ...baseItems, ...baseItems, ...baseItems]
  }

  const renderItem = (item: TickerItem, keyPrefix: string, idx: number, interactive: boolean) => {
    const isQuote = item.type === 'quote'
    const isClickable = isQuote ? Boolean(onQuoteClick) : Boolean(item.article && onArticleClick)
    const focusRing = interactive && isClickable ? THEME_CLASSES.focusRing : ''

    const separator = (
      <span className="text-text-muted/40 text-[9px] mr-3.5 select-none" aria-hidden="true">
        ◆
      </span>
    )

    if (isQuote) {
      const quoteKey = item.symbol || item.labelKey || item.label || ''
      const quoteLabel = translateQuoteLabel(quoteKey, t) || quoteKey
      const className = `inline-flex items-center gap-2 font-mono text-[11px] px-2 py-0.5 rounded-md border-0 transition-colors duration-150 ${
        interactive && onQuoteClick
          ? `cursor-pointer hover:bg-card/70 active:opacity-80 ${focusRing}`
          : ''
      }`
      const content = (
        <>
          <span className="font-black tracking-wider text-text-muted text-[10px] uppercase">
            {quoteLabel}
          </span>
          <span className="font-semibold text-text">{item.value}</span>
          {item.direction === 'up' && (
            <span className="text-success font-bold text-[10px]" aria-hidden="true">
              ▲
            </span>
          )}
          {item.direction === 'down' && (
            <span className="text-error font-bold text-[10px]" aria-hidden="true">
              ▼
            </span>
          )}
        </>
      )
      const title = t('app.ticker.quoteTitle', { quote: quoteLabel })

      return (
        <div key={`${keyPrefix}-${item.id}-${idx}`} className="inline-flex items-center mx-5 shrink-0">
          {separator}
          {interactive && onQuoteClick ? (
            <button
              type="button"
              onClick={() => onQuoteClick(quoteKey)}
              className={className}
              title={title}
            >
              {content}
            </button>
          ) : (
            <span className={className} title={title}>
              {content}
            </span>
          )}
        </div>
      )
    }

    const newsClassName = `inline-flex items-center gap-1.5 text-left text-[11px] font-semibold tracking-wide uppercase px-2 py-0.5 rounded-md border-0 transition-colors duration-150 ${
      interactive && isClickable
        ? `text-text cursor-pointer hover:bg-card/70 active:opacity-80 ${focusRing}`
        : 'text-text/90'
    }`
    const newsContent = (
      <>
        {item.type === 'poll' && (
          <span className="font-black text-text-muted text-[10px] uppercase tracking-wider shrink-0">
            {t(item.labelKey || 'app.ticker.poll')} •
          </span>
        )}
        {item.type === 'urgent_news' && (
          <span className="font-black text-error text-[10px] uppercase tracking-wider shrink-0">
            {t(item.labelKey || 'app.ticker.urgent')} •
          </span>
        )}
        {item.type === 'headline' && (
          <span className="font-bold text-text-muted text-[10px] uppercase tracking-wider shrink-0">
            {t(item.labelKey || 'app.ticker.headline')} •
          </span>
        )}
        <span className="truncate max-w-[380px] sm:max-w-[460px] md:max-w-[560px]">
          {item.text}
        </span>
      </>
    )

    return (
      <div key={`${keyPrefix}-${item.id}-${idx}`} className="inline-flex items-center mx-5 shrink-0">
        {separator}
        {interactive && isClickable ? (
          <button
            type="button"
            onClick={() => {
              if (item.article && onArticleClick) {
                onArticleClick(item.article)
              }
            }}
            className={newsClassName}
            title={item.text}
          >
            {newsContent}
          </button>
        ) : (
          <span className={newsClassName} title={interactive ? item.text : undefined}>
            {newsContent}
          </span>
        )}
      </div>
    )
  }

  return (
    <div
      className="group ticker-viewport relative w-full h-9 overflow-hidden bg-sidebar/95 border-y border-border/80 shadow-[inset_0_1px_2px_rgba(0,0,0,0.03)] dark:shadow-[inset_0_1px_2px_rgba(0,0,0,0.25)] flex items-center select-none text-xs"
      style={{ contain: 'layout paint' }}
      role="region"
      aria-label={t('app.ticker.ariaLabel')}
    >
      <style>{`
        @keyframes ticker-marquee {
          0% {
            transform: translate3d(0, 0, 0) rotate(0.01deg);
          }
          100% {
            transform: translate3d(-100%, 0, 0) rotate(0.01deg);
          }
        }
        .animate-ticker-marquee {
          animation: ticker-marquee 90s linear infinite;
          transform: translate3d(0, 0, 0) rotate(0.01deg);
          -webkit-backface-visibility: hidden;
          backface-visibility: hidden;
          -webkit-perspective: 1000px;
          perspective: 1000px;
          -webkit-transform-style: preserve-3d;
          transform-style: preserve-3d;
          -webkit-font-smoothing: antialiased;
          -moz-osx-font-smoothing: grayscale;
        }
        .group:hover .animate-ticker-marquee,
        .group:focus-within .animate-ticker-marquee {
          animation-play-state: paused;
        }
        @media (prefers-reduced-motion: reduce) {
          .animate-ticker-marquee {
            animation: none;
            transform: none;
          }
          .group.ticker-viewport {
            overflow-x: auto;
          }
          .ticker-copy-track {
            display: none;
          }
        }
      `}</style>

      {/* Fade masks on both ends for smooth visual ingress/egress */}
      <div className="pointer-events-none absolute left-0 top-0 bottom-0 w-12 bg-gradient-to-r from-sidebar to-transparent z-10" />
      <div className="pointer-events-none absolute right-0 top-0 bottom-0 w-12 bg-gradient-to-l from-sidebar to-transparent z-10" />

      {/* Scrolling twin tracks for seamless loop and perfect hardware compositing.
          The aria-hidden copy is text-only so it never adds hidden tab stops. */}
      <div className="flex w-max shrink-0 items-center">
        <div className="flex shrink-0 w-max items-center animate-ticker-marquee will-change-transform">
          {baseItems.map((item, idx) => renderItem(item, 'track-1', idx, true))}
        </div>
        <div
          className="ticker-copy-track flex shrink-0 w-max items-center animate-ticker-marquee will-change-transform"
          aria-hidden="true"
        >
          {baseItems.map((item, idx) => renderItem(item, 'track-2', idx, false))}
        </div>
      </div>
    </div>
  )
}

export const NewsTickerBar = memo(function NewsTickerBar({
  onArticleClick,
  onQuoteClick,
  isRefreshing
}: NewsTickerBarProps) {
  const [items, setItems] = useState<TickerItem[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const isMountedRef = useRef(true)

  const loadTicker = useCallback(async () => {
    try {
      const res = await newsApi.getTickerData()
      if (isMountedRef.current && res.ok && Array.isArray(res.items) && res.items.length > 0) {
        setItems(res.items)
      }
    } catch {
      // Graceful offline fallback
    } finally {
      if (isMountedRef.current) {
        setIsLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    isMountedRef.current = true
    loadTicker()

    // Refresh ticker every 5 minutes
    const interval = setInterval(loadTicker, 5 * 60 * 1000)
    return () => {
      isMountedRef.current = false
      clearInterval(interval)
    }
  }, [loadTicker])

  useEffect(() => {
    if (isRefreshing) {
      loadTicker()
    }
  }, [isRefreshing, loadTicker])

  if (isLoading && items.length === 0) {
    return null
  }

  if (items.length === 0) {
    return null
  }

  return (
    <NewsTickerMarquee
      items={items}
      onArticleClick={onArticleClick}
      onQuoteClick={onQuoteClick}
    />
  )
})

export default NewsTickerBar
