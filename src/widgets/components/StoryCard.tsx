import { useEffect, useState, type JSX, type KeyboardEvent } from 'react'
import { formatRelativeTime, useExtensionLocale } from '../../services/i18n'
import { getProxiedImageUrl } from '../../services/image-proxy-url'
import { buildImageResetKey } from '../../services/image-key'
import { THEME_CLASSES } from '../../services/theme'
import type { HeadlineRow } from '../services/headlineItems'
import type { StoryLayoutMode } from '../services/storyLayout'

interface Props {
  story: HeadlineRow
  mode: StoryLayoutMode
  thumbWidth: number
  onClick?: () => void
}

/**
 * One story, laid out for the space available: thumbnail beside the text when
 * the box is wide, photo over the text when it is square or tall. A photo that
 * fails to load is dropped instead of leaving a broken frame.
 */
export default function StoryCard({ story, mode, thumbWidth, onClick }: Props): JSX.Element {
  const { t } = useExtensionLocale()
  const photoKey = buildImageResetKey(story.id, story.url, story.image)
  const [brokenImageKey, setBrokenImageKey] = useState<string | null>(null)

  // A different story or photo URL deserves a fresh attempt at its image.
  useEffect(() => {
    setBrokenImageKey(null)
  }, [story.id, story.url, story.image])

  const photo =
    story.image && brokenImageKey !== photoKey ? getProxiedImageUrl(story.image) ?? null : null
  const relativeTime = story.publishedAt ? formatRelativeTime(story.publishedAt, t) : ''

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!onClick) return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onClick()
    }
  }

  const text = (
    <div
      className={`flex flex-col gap-1 min-w-0 ${
        mode === 'row' ? 'flex-1 justify-center px-3 py-2' : 'shrink-0 px-3 py-2'
      }`}
    >
      <div className="flex items-center justify-between gap-2 min-w-0">
        <span className="text-[10px] font-bold uppercase tracking-wide text-accent truncate">
          {story.source}
        </span>
        {relativeTime ? (
          <span className="text-[10px] text-text-muted shrink-0">{relativeTime}</span>
        ) : null}
      </div>
      <span
        className={`text-xs font-semibold text-text leading-snug ${
          mode === 'row' ? 'line-clamp-4' : 'line-clamp-3'
        }`}
      >
        {story.title}
      </span>
    </div>
  )

  const interactiveProps = onClick
    ? {
        role: 'button' as const,
        tabIndex: 0,
        onClick,
        onKeyDown: handleKeyDown
      }
    : {}

  if (mode === 'row') {
    return (
      <div
        {...interactiveProps}
        className={`w-full h-full flex items-stretch min-h-0 overflow-hidden rounded-xl ${
          onClick
            ? `cursor-pointer select-none hover:opacity-95 transition-opacity ${THEME_CLASSES.focusRing}`
            : ''
        }`}
      >
        {photo ? (
          <img
            src={photo}
            alt=""
            loading="eager"
            decoding="async"
            draggable={false}
            referrerPolicy="no-referrer"
            onError={() => setBrokenImageKey(photoKey)}
            style={{ width: thumbWidth }}
            className="h-full object-cover shrink-0 bg-input/40"
          />
        ) : null}
        {text}
      </div>
    )
  }

  return (
    <div
      {...interactiveProps}
      className={`w-full h-full flex flex-col min-h-0 overflow-hidden rounded-xl ${
        photo ? '' : 'justify-center'
      } ${
        onClick
          ? `cursor-pointer select-none hover:opacity-95 transition-opacity ${THEME_CLASSES.focusRing}`
          : ''
      }`}
    >
      {photo ? (
        <img
          src={photo}
          alt=""
          loading="eager"
          decoding="async"
          draggable={false}
          referrerPolicy="no-referrer"
          onError={() => setBrokenImageKey(photoKey)}
          className="w-full flex-1 min-h-0 object-cover bg-input/40"
        />
      ) : null}
      {text}
    </div>
  )
}
