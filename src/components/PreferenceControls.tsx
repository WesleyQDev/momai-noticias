// src/components/PreferenceControls.tsx
// Shared accessible controls used by both onboarding and the settings screen.
import React from 'react'
import type { CanonicalTopic, FeedSource } from '../services/types'
import { formatCleanDomain } from '../services/onboarding-state'
import {
  BlockIcon,
  CheckIcon,
  CloseIcon,
  LanguageFlag,
  NewsTypeIcon,
  TopicIcon
} from './OnboardingIcons'

export const FOCUS_RING_CLASS =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-offset-2 focus-visible:ring-offset-bg'

export const FIELD_INPUT_CLASS = `min-w-0 rounded-lg border border-border/70 bg-input px-3 py-2 text-xs text-text placeholder:text-text-muted focus:border-accent ${FOCUS_RING_CLASS}`

export const SEARCH_INPUT_CLASS = `w-full rounded-lg border border-border/70 bg-input py-2 pl-9 pr-3 text-xs text-text placeholder:text-text-muted focus:border-accent ${FOCUS_RING_CLASS}`

export const SelectionCheck: React.FC<{ selected: boolean }> = ({ selected }) => (
  <span
    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition-colors ${
      selected
        ? 'bg-accent text-bg'
        : 'border border-border/70 text-transparent group-hover:border-border'
    }`}
    aria-hidden="true"
  >
    {selected && <CheckIcon className="h-3 w-3" />}
  </span>
)

export const LanguageToggle: React.FC<{
  code: string
  label: string
  selected: boolean
  onToggle: () => void
}> = ({ code, label, selected, onToggle }) => (
  <button
    type="button"
    onClick={onToggle}
    aria-pressed={selected}
    className={`group flex items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 text-left transition-colors ${FOCUS_RING_CLASS} ${
      selected
        ? 'border-accent/50 bg-accent/10 text-text'
        : 'border-border/70 bg-card/60 text-text-muted hover:border-border hover:bg-card hover:text-text'
    }`}
  >
    <span className="flex min-w-0 items-center gap-2.5">
      <LanguageFlag code={code} />
      <span
        className={`truncate text-xs ${selected ? 'font-semibold text-text' : 'font-medium'}`}
      >
        {label}
      </span>
    </span>
    <SelectionCheck selected={selected} />
  </button>
)

export const TopicToggle: React.FC<{
  topic: CanonicalTopic
  label: string
  selected: boolean
  onToggle: () => void
}> = ({ topic, label, selected, onToggle }) => (
  <button
    type="button"
    onClick={onToggle}
    aria-pressed={selected}
    className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs transition-colors ${FOCUS_RING_CLASS} ${
      selected
        ? 'border-accent/50 bg-accent/10 font-semibold text-text'
        : 'border-border/70 bg-card/60 font-medium text-text-muted hover:border-border hover:bg-card hover:text-text'
    }`}
  >
    <span className={selected ? 'text-accent' : 'text-text-muted'}>
      <TopicIcon topic={topic} />
    </span>
    <span>{label}</span>
    {selected && <CheckIcon className="h-3 w-3 text-accent" />}
  </button>
)

export const NewsTypeToggle: React.FC<{
  typeId: string
  label: string
  description: string
  selected: boolean
  onToggle: () => void
}> = ({ typeId, label, description, selected, onToggle }) => (
  <button
    type="button"
    onClick={onToggle}
    aria-pressed={selected}
    className={`group flex items-start gap-3 rounded-xl border p-3.5 text-left transition-colors ${FOCUS_RING_CLASS} ${
      selected
        ? 'border-accent/50 bg-accent/10'
        : 'border-border/70 bg-card/60 hover:border-border hover:bg-card'
    }`}
  >
    <span
      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
        selected
          ? 'bg-accent/15 text-accent'
          : 'bg-sidebar text-text-muted group-hover:text-text'
      }`}
      aria-hidden="true"
    >
      <NewsTypeIcon typeId={typeId} />
    </span>

    <span className="min-w-0 flex-1">
      <span
        className={`block text-xs font-semibold transition-colors ${
          selected ? 'text-text' : 'text-text-muted group-hover:text-text'
        }`}
      >
        {label}
      </span>
      <span className="mt-1 block text-xs leading-relaxed text-text-muted">
        {description}
      </span>
    </span>

    <span className="mt-0.5 shrink-0">
      <SelectionCheck selected={selected} />
    </span>
  </button>
)

export const SourceRow: React.FC<{
  source: FeedSource
  followed: boolean
  blocked?: boolean
  onToggleFollow: () => void
  onToggleBlock?: () => void
  blockLabel?: string
  unblockLabel?: string
}> = ({
  source,
  followed,
  blocked = false,
  onToggleFollow,
  onToggleBlock,
  blockLabel = 'Block',
  unblockLabel = 'Unblock'
}) => {
  const domain = formatCleanDomain(source.homepage)
  const monogram = source.title.trim().charAt(0).toUpperCase() || 'N'

  return (
    <div
      className={`flex w-full items-center gap-1 rounded-xl border transition-colors ${
        blocked
          ? 'border-border/50 bg-sidebar/40 opacity-70'
          : followed
            ? 'border-accent/50 bg-accent/10'
            : 'border-border/70 bg-card/60 hover:border-border hover:bg-card'
      }`}
    >
      <button
        type="button"
        onClick={onToggleFollow}
        aria-pressed={followed}
        className={`group flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors ${FOCUS_RING_CLASS}`}
      >
        <span
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold transition-colors ${
            followed
              ? 'bg-accent/15 text-accent'
              : 'bg-sidebar text-text-muted group-hover:text-text'
          }`}
          aria-hidden="true"
        >
          {monogram}
        </span>

        <span className="min-w-0 flex-1">
          <span
            className={`block truncate text-xs transition-colors ${
              followed
                ? 'font-semibold text-text'
                : 'font-medium text-text-muted group-hover:text-text'
            }`}
          >
            {source.title}
          </span>
          {domain && (
            <span className="block truncate text-[11px] text-text-muted">{domain}</span>
          )}
        </span>

        <SelectionCheck selected={followed} />
      </button>

      {onToggleBlock && (
        <button
          type="button"
          onClick={onToggleBlock}
          aria-pressed={blocked}
          aria-label={`${blocked ? unblockLabel : blockLabel}: ${source.title}`}
          title={blocked ? unblockLabel : blockLabel}
          className={`mr-2 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors ${FOCUS_RING_CLASS} ${
            blocked ? 'text-error hover:bg-error/10' : 'text-text-muted hover:bg-input hover:text-text'
          }`}
        >
          <BlockIcon className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  )
}

export const MutedKeywordPill: React.FC<{
  keyword: string
  removeLabel: string
  onRemove: () => void
}> = ({ keyword, removeLabel, onRemove }) => (
  <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-card/60 px-3 py-1 text-xs font-medium text-text">
    <span>{keyword}</span>
    <button
      type="button"
      onClick={onRemove}
      title={removeLabel}
      aria-label={`${removeLabel}: ${keyword}`}
      className={`flex items-center justify-center rounded-full text-text-muted transition-colors hover:text-error ${FOCUS_RING_CLASS}`}
    >
      <CloseIcon className="h-3 w-3" />
    </button>
  </span>
)
