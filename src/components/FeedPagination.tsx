// src/components/FeedPagination.tsx
// Controles de página discretos, no estilo de rodapé de portal.
import React from 'react'
import { buildPageWindow } from '../services/feed-pages'
import { useExtensionLocale } from '../services/i18n'
import { THEME_CLASSES } from '../services/theme'

interface FeedPaginationProps {
  page: number
  pageCount: number
  isLoading: boolean
  onPageChange: (page: number) => void
}

export const FeedPagination: React.FC<FeedPaginationProps> = ({ page, pageCount, isLoading, onPageChange }) => {
  const { t } = useExtensionLocale()

  if (pageCount <= 1) return null

  const numbers = buildPageWindow(page, pageCount)
  const firstNumber = numbers[0]
  const lastNumber = numbers[numbers.length - 1]
  const isFirst = page <= 1
  const isLast = page >= pageCount

  const numberClass = (isActive: boolean) =>
    `relative rounded-md px-2.5 py-1 text-xs transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${THEME_CLASSES.focusRing} ${
      isActive ? 'text-text font-extrabold' : 'text-text-muted hover:text-text'
    }`

  return (
    <nav
      className="flex items-center justify-center gap-0.5 pt-8"
      aria-label={t('app.pageOf', { page, pages: pageCount })}
    >
      <button
        type="button"
        onClick={() => onPageChange(page - 1)}
        disabled={isFirst || isLoading}
        className={`px-2.5 py-1 rounded-md text-xs text-text-muted hover:text-text transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${THEME_CLASSES.focusRing}`}
      >
        ‹ {t('app.previous')}
      </button>

      {firstNumber > 1 && (
        <>
          <button
            type="button"
            onClick={() => onPageChange(1)}
            disabled={isLoading}
            aria-current={page === 1 ? 'page' : undefined}
            className={numberClass(page === 1)}
          >
            1
          </button>
          {firstNumber > 2 && <span className="px-1 text-xs text-text-muted" aria-hidden="true">…</span>}
        </>
      )}

      {numbers.map((number) => (
        <button
          key={number}
          type="button"
          onClick={() => onPageChange(number)}
          disabled={isLoading}
          aria-current={number === page ? 'page' : undefined}
          className={numberClass(number === page)}
        >
          {number}
          {number === page && <span aria-hidden="true" className="absolute left-1.5 right-1.5 bottom-0 h-0.5 bg-accent" />}
        </button>
      ))}

      {lastNumber < pageCount && (
        <>
          {lastNumber < pageCount - 1 && <span className="px-1 text-xs text-text-muted" aria-hidden="true">…</span>}
          <button
            type="button"
            onClick={() => onPageChange(pageCount)}
            disabled={isLoading}
            aria-current={page === pageCount ? 'page' : undefined}
            className={numberClass(page === pageCount)}
          >
            {pageCount}
          </button>
        </>
      )}

      <button
        type="button"
        onClick={() => onPageChange(page + 1)}
        disabled={isLast || isLoading}
        className={`px-2.5 py-1 rounded-md text-xs text-text-muted hover:text-text transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${THEME_CLASSES.focusRing}`}
      >
        {t('app.next')} ›
      </button>
    </nav>
  )
}
