// src/components/SavedArticlesView.tsx
import React, { memo, useState } from 'react'
import type { SavedArticle, NewsArticle } from '../services/types'
import { NewsListItem } from './NewsListItem'
import { useExtensionLocale } from '../services/i18n'
import { THEME_CLASSES } from '../services/theme'

// UI-18: incremental rendering. The full saved list stays in state, but only
// the visible window is mounted; "view more" grows it one page at a time so
// DOM/image work stays proportional to what the user actually scrolled to.
export const SAVED_ARTICLES_PAGE_SIZE = 20

interface SavedArticlesViewProps {
  articles: SavedArticle[]
  onRemoveSaved: (article: NewsArticle) => void
  onArticleClick: (article: NewsArticle) => void
}

// UI-18: memoized so unrelated page re-renders (e.g. search typing while on
// the saved tab) do not reconcile the whole saved list.
export const SavedArticlesView = memo(function SavedArticlesView({
  articles,
  onRemoveSaved,
  onArticleClick
}: SavedArticlesViewProps) {
  const { t } = useExtensionLocale()
  const [visibleCount, setVisibleCount] = useState(SAVED_ARTICLES_PAGE_SIZE)

  if (articles.length === 0) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-10 text-center">
        <h3 className="text-base font-bold text-text mb-1">{t('app.saved')}</h3>
        <p className="text-xs text-text-muted leading-relaxed">{t('app.emptySaved')}</p>
      </div>
    )
  }

  const visibleArticles = articles.slice(0, visibleCount)
  const hasMore = visibleCount < articles.length

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 pb-8">
      <div className="flex items-center justify-between border-t border-border pt-3 mt-6">
        <h2 className="text-[11px] font-extrabold uppercase tracking-widest text-text">
          {t('app.saved')}
        </h2>
        <span className="text-[11px] text-text-muted tabular-nums">
          {t('app.totalArticles', { count: articles.length })}
        </span>
      </div>

      <div>
        {visibleArticles.map((article) => (
          <NewsListItem
            key={article.id || article.url}
            article={article}
            isSaved={true}
            onToggleSave={onRemoveSaved}
            onArticleClick={onArticleClick}
          />
        ))}
      </div>

      {hasMore && (
        <div className="flex justify-center pt-6">
          <button
            onClick={() => setVisibleCount((count) => count + SAVED_ARTICLES_PAGE_SIZE)}
            className={THEME_CLASSES.buttonGhost}
          >
            {t('chat.viewMore')}
          </button>
        </div>
      )}
    </div>
  )
})
