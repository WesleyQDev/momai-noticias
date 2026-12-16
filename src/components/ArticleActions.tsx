// src/components/ArticleActions.tsx
// Single action bar shared by the lead, the feed list and the in-app reader:
// like/dislike/save toggles expose aria-pressed, copy reports real success and
// share is only rendered when the host exposes the share bridge.
import React from 'react'
import type { ArticleFeedback, NewsArticle } from '../services/types'
import { useExtensionLocale } from '../services/i18n'
import { THEME_CLASSES } from '../services/theme'
import { useCopyLink } from '../hooks/useCopyLink'
import { canShare, shareArticle } from '../services/share-article'

export type ArticleActionsVariant = 'lead' | 'list' | 'reader'

interface ArticleActionsProps {
  article: NewsArticle
  isSaved: boolean
  feedback?: ArticleFeedback | null
  onFeedback?: (article: NewsArticle, type: ArticleFeedback) => void
  onToggleSave: (article: NewsArticle) => void
  variant?: ArticleActionsVariant
  className?: string
}

const VARIANT_CLASSES: Record<
  ArticleActionsVariant,
  { container: string; button: string; icon: string; check: string }
> = {
  lead: {
    container: 'relative z-20 flex items-center gap-1',
    button: 'p-1.5 rounded-md',
    icon: 'w-3.5 h-3.5',
    check: 'text-xs'
  },
  list: {
    container: 'relative z-20 flex items-center gap-1',
    button: 'p-1 rounded-md',
    icon: 'w-3.5 h-3.5',
    check: 'text-xs'
  },
  reader: {
    container: 'flex items-center gap-1.5 shrink-0',
    button: `${THEME_CLASSES.buttonGhost} p-1.5 rounded-lg`,
    icon: 'w-3.5 h-3.5',
    check: 'text-xs'
  }
}

export const ArticleActions: React.FC<ArticleActionsProps> = ({
  article,
  isSaved,
  feedback = null,
  onFeedback,
  onToggleSave,
  variant = 'lead',
  className = ''
}) => {
  const { t } = useExtensionLocale()
  const { copied, copy } = useCopyLink(`${article.id || ''}|${article.url || ''}`)
  const shareAvailable = canShare()
  const styles = VARIANT_CLASSES[variant]

  const stop = (handler: () => void) => (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    handler()
  }

  const buttonClass = (active: boolean, activeClass: string): string =>
    `inline-flex items-center justify-center border-0 bg-transparent transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${styles.button} ${THEME_CLASSES.focusRing} ${
      active ? activeClass : 'text-text-muted hover:text-text'
    }`

  const iconProps = {
    'aria-hidden': true,
    focusable: 'false' as const
  }

  return (
    <div className={`${styles.container} ${className}`.trim()}>
      <button
        type="button"
        onClick={stop(() => onFeedback?.(article, 'like'))}
        title={t('app.like')}
        aria-label={t('app.like')}
        aria-pressed={feedback === 'like'}
        className={buttonClass(feedback === 'like', 'text-accent')}
      >
        <svg
          className={styles.icon}
          fill={feedback === 'like' ? 'currentColor' : 'none'}
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
          {...iconProps}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M14 10h4.764a2 2 0 011.789 2.894l-3.5 7A2 2 0 0115.263 21h-4.017c-.163 0-.326-.02-.485-.06L7 20m7-10V5a2 2 0 00-2-2h-.095c-.5 0-.905.405-.905.905 0 .714-.211 1.412-.608 2.006L7 11v9m7-10h-2M7 20H5a2 2 0 01-2-2v-6a2 2 0 012-2h2.5"
          />
        </svg>
      </button>

      <button
        type="button"
        onClick={stop(() => onFeedback?.(article, 'dislike'))}
        title={t('app.dislike')}
        aria-label={t('app.dislike')}
        aria-pressed={feedback === 'dislike'}
        className={buttonClass(feedback === 'dislike', 'text-error')}
      >
        <svg
          className={styles.icon}
          fill={feedback === 'dislike' ? 'currentColor' : 'none'}
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
          {...iconProps}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M10 14H5.236a2 2 0 01-1.789-2.894l3.5-7A2 2 0 018.736 3h4.018a2 2 0 01.485.06l3.76.94m-7 10v5a2 2 0 002 2h.096c.5 0 .905-.405.905-.904 0-.715.211-1.413.608-2.008L17 13V4m-7 10h2m5-10h2a2 2 0 012 2v6a2 2 0 01-2 2h-2.5"
          />
        </svg>
      </button>

      <button
        type="button"
        onClick={stop(() => {
          if (article.url) void copy(article.url)
        })}
        title={copied ? t('app.copied') : t('app.copyLink')}
        aria-label={copied ? t('app.copied') : t('app.copyLink')}
        className={buttonClass(false, 'text-text-muted hover:text-text')}
      >
        {copied ? (
          <span className={`text-accent font-bold ${styles.check}`} aria-hidden="true">
            ✓
          </span>
        ) : (
          <svg
            className={styles.icon}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
            {...iconProps}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M15.666 3.888A2.25 2.25 0 0013.5 2.25h-3c-1.03 0-1.9.693-2.166 1.638m7.332 0c.055.194.084.4.084.612v0a.75.75 0 01-.75.75H9a.75.75 0 01-.75-.75v0c0-.212.03-.418.084-.612m7.332 0c.646.049 1.288.11 1.927.184 1.1.128 1.907 1.077 1.907 2.185V19.5a2.25 2.25 0 01-2.25 2.25H6.75A2.25 2.25 0 014.5 19.5V6.257c0-1.108.806-2.057 1.907-2.185a48.208 48.208 0 011.927-.184"
            />
          </svg>
        )}
      </button>

      {shareAvailable && (
        <button
          type="button"
          onClick={stop(() => {
            void shareArticle(article)
          })}
          title={t('app.share')}
          aria-label={t('app.share')}
          className={buttonClass(false, 'text-text-muted hover:text-text')}
        >
          <svg
            className={styles.icon}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
            {...iconProps}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M7.217 10.907a2.25 2.25 0 100 2.186m0-2.186c.18.324.283.696.283 1.093s-.103.77-.283 1.093m0-2.186l9.566-5.314m-9.566 7.5l9.566 5.314m0 0a2.25 2.25 0 103.935 2.186 2.25 2.25 0 00-3.935-2.186zm0-12.814a2.25 2.25 0 103.933-2.185 2.25 2.25 0 00-3.933 2.185z"
            />
          </svg>
        </button>
      )}

      <button
        type="button"
        onClick={stop(() => onToggleSave(article))}
        title={isSaved ? t('app.removeSaved') : t('app.save')}
        aria-label={isSaved ? t('app.removeSaved') : t('app.save')}
        aria-pressed={isSaved}
        className={buttonClass(isSaved, 'text-accent')}
      >
        <svg
          className={styles.icon}
          fill={isSaved ? 'currentColor' : 'none'}
          viewBox="0 0 24 24"
          stroke="currentColor"
          {...iconProps}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z"
          />
        </svg>
      </button>

      <span className="sr-only" role="status" aria-live="polite">
        {copied ? t('app.copied') : ''}
      </span>
    </div>
  )
}
