// src/components/OnboardingIcons.tsx
// Vector country flags and monochrome outline icons for the onboarding flow.
import React from 'react'
import type { CanonicalTopic } from '../services/types'

export const CheckIcon: React.FC<{ className?: string }> = ({ className = 'h-3 w-3' }) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={3}
    aria-hidden="true"
  >
    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
  </svg>
)

export const CloseIcon: React.FC<{ className?: string }> = ({ className = 'h-3 w-3' }) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2.5}
    aria-hidden="true"
  >
    <path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M18 6L6 18" />
  </svg>
)

export const SearchIcon: React.FC<{ className?: string }> = ({ className = 'h-4 w-4' }) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    aria-hidden="true"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M21 21l-4.35-4.35m1.85-5.15a7 7 0 11-14 0 7 7 0 0114 0z"
    />
  </svg>
)

export const PlusIcon: React.FC<{ className?: string }> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2.2}
    aria-hidden="true"
  >
    <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14M5 12h14" />
  </svg>
)

export const SettingsIcon: React.FC<{ className?: string }> = ({ className = 'h-4 w-4' }) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.75}
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="3" />
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09a1.65 1.65 0 00-1.08-1.51 1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z"
    />
  </svg>
)

export const ResetIcon: React.FC<{ className?: string }> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
    <path d="M3 3v5h5" />
  </svg>
)

export const BlockIcon: React.FC<{ className?: string }> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="9" />
    <path strokeLinecap="round" strokeLinejoin="round" d="M5.6 5.6l12.8 12.8" />
  </svg>
)

export const LanguageFlag: React.FC<{ code: string }> = ({ code }) => {
  const frameClass =
    'inline-flex shrink-0 overflow-hidden rounded-[2px] border border-border/40'

  if (code === 'pt-BR') {
    return (
      <span className={frameClass} aria-hidden="true">
        <svg width="20" height="14" viewBox="0 0 720 504" aria-hidden="true">
          <rect width="720" height="504" fill="#009c3b" />
          <path d="M360 432L648 252 360 72 72 252z" fill="#ffdf00" />
          <circle cx="360" cy="252" r="126" fill="#002776" />
          <path d="M245 285a126 126 0 0 1 230-66 126 126 0 0 0-230 66z" fill="#ffffff" />
        </svg>
      </span>
    )
  }

  if (code === 'en-US') {
    return (
      <span className={frameClass} aria-hidden="true">
        <svg width="20" height="14" viewBox="0 0 741 390" aria-hidden="true">
          <rect width="741" height="390" fill="#b22234" />
          <path
            d="M0 45h741M0 105h741M0 165h741M0 225h741M0 285h741M0 345h741"
            stroke="#ffffff"
            strokeWidth="30"
          />
          <rect width="296" height="210" fill="#3c3b6e" />
          <g fill="#ffffff">
            <circle cx="48" cy="42" r="10" />
            <circle cx="116" cy="42" r="10" />
            <circle cx="184" cy="42" r="10" />
            <circle cx="248" cy="42" r="10" />
            <circle cx="82" cy="84" r="10" />
            <circle cx="150" cy="84" r="10" />
            <circle cx="216" cy="84" r="10" />
            <circle cx="48" cy="126" r="10" />
            <circle cx="116" cy="126" r="10" />
            <circle cx="184" cy="126" r="10" />
            <circle cx="248" cy="126" r="10" />
            <circle cx="82" cy="168" r="10" />
            <circle cx="150" cy="168" r="10" />
            <circle cx="216" cy="168" r="10" />
          </g>
        </svg>
      </span>
    )
  }

  if (code === 'es') {
    return (
      <span className={frameClass} aria-hidden="true">
        <svg width="20" height="14" viewBox="0 0 900 600" aria-hidden="true">
          <rect width="900" height="600" fill="#c60b1e" />
          <rect y="150" width="900" height="300" fill="#ffc400" />
        </svg>
      </span>
    )
  }

  if (code === 'fr') {
    return (
      <span className={frameClass} aria-hidden="true">
        <svg width="20" height="14" viewBox="0 0 900 600" aria-hidden="true">
          <rect width="300" height="600" fill="#002395" />
          <rect x="300" width="300" height="600" fill="#ffffff" />
          <rect x="600" width="300" height="600" fill="#ed2939" />
        </svg>
      </span>
    )
  }

  if (code === 'de') {
    return (
      <span className={frameClass} aria-hidden="true">
        <svg width="20" height="14" viewBox="0 0 900 600" aria-hidden="true">
          <rect width="900" height="200" fill="#111111" />
          <rect y="200" width="900" height="200" fill="#dd0000" />
          <rect y="400" width="900" height="200" fill="#ffce00" />
        </svg>
      </span>
    )
  }

  if (code === 'it') {
    return (
      <span className={frameClass} aria-hidden="true">
        <svg width="20" height="14" viewBox="0 0 900 600" aria-hidden="true">
          <rect width="300" height="600" fill="#009246" />
          <rect x="300" width="300" height="600" fill="#ffffff" />
          <rect x="600" width="300" height="600" fill="#ce2b37" />
        </svg>
      </span>
    )
  }

  return (
    <svg
      className="h-4 w-4 shrink-0 text-text-muted"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18" />
    </svg>
  )
}

export const TopicIcon: React.FC<{ topic: CanonicalTopic }> = ({ topic }) => {
  const common = {
    className: 'h-4 w-4 shrink-0',
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.75,
    'aria-hidden': true as const
  }

  switch (topic) {
    case 'tecnologia':
      return (
        <svg {...common}>
          <rect x="7" y="7" width="10" height="10" rx="2" strokeLinecap="round" strokeLinejoin="round" />
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M9 3v2M15 3v2M9 19v2M15 19v2M3 9h2M3 15h2M19 9h2M19 15h2"
          />
        </svg>
      )
    case 'economia':
      return (
        <svg {...common}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 17l6-6 4 4 8-8" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M15 7h6v6" />
        </svg>
      )
    case 'politica':
      return (
        <svg {...common}>
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M3 10h18M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18M12 4l9 6H3l9-6z"
          />
        </svg>
      )
    case 'ciencia':
      return (
        <svg {...common}>
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M9 3h6M10 3v5.5L5.2 17.4A2 2 0 007 20h10a2 2 0 001.8-2.6L14 8.5V3"
          />
          <path strokeLinecap="round" strokeLinejoin="round" d="M7.5 14.5h9" />
        </svg>
      )
    case 'esportes':
      return (
        <svg {...common}>
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M8 21h8M12 17v4M7 4h10v5a5 5 0 01-10 0V4zM7 6H4v2a3 3 0 003 3M17 6h3v2a3 3 0 01-3 3"
          />
        </svg>
      )
    case 'cultura':
      return (
        <svg {...common}>
          <rect x="3" y="5" width="18" height="14" rx="2" strokeLinecap="round" strokeLinejoin="round" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M7 5v14M17 5v14M3 9.5h4M17 9.5h4M3 14.5h4M17 14.5h4" />
        </svg>
      )
    case 'games':
      return (
        <svg {...common}>
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M6.5 8h11a4 4 0 013.9 4.8l-.7 3.2A2.5 2.5 0 0116 17l-1.5-2h-5L8 17a2.5 2.5 0 01-4.7-1l-.7-3.2A4 4 0 016.5 8z"
          />
          <path strokeLinecap="round" strokeLinejoin="round" d="M7 12h3M8.5 10.5v3M15.5 11.5h.01M17.5 13h.01" />
        </svg>
      )
    case 'saude':
      return (
        <svg {...common}>
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M3 12h4l2.5-5 4 10 2.5-5H21"
          />
        </svg>
      )
    case 'mundo':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M3.6 9h16.8M3.6 15h16.8M12 3a13.5 13.5 0 013.5 9A13.5 13.5 0 0112 21a13.5 13.5 0 01-3.5-9A13.5 13.5 0 0112 3z"
          />
        </svg>
      )
    default:
      return (
        <svg {...common}>
          <rect x="4" y="4" width="16" height="16" rx="2" strokeLinecap="round" strokeLinejoin="round" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M8 9h8M8 13h8M8 17h5" />
        </svg>
      )
  }
}

export const NewsTypeIcon: React.FC<{ typeId: string }> = ({ typeId }) => {
  const common = {
    className: 'h-4 w-4 shrink-0',
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.75,
    'aria-hidden': true as const
  }

  switch (typeId) {
    case 'quotes':
      return (
        <svg {...common}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M4 19h16M5 15l4-4 4 3 6-7" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M16 7h3v3" />
        </svg>
      )
    case 'polls':
      return (
        <svg {...common}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M4 20h16M7 16v-5M12 16V7M17 16v-8" />
        </svg>
      )
    case 'urgent':
      return (
        <svg {...common}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M13 3L4 14h7l-1 7 9-11h-7l1-7z" />
        </svg>
      )
    default:
      return (
        <svg {...common}>
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M4 5a2 2 0 012-2h9a2 2 0 012 2v14a2 2 0 01-2 2H6a2 2 0 01-2-2V5zM17 8h2a2 2 0 012 2v8a3 3 0 01-3 3h-2"
          />
          <path strokeLinecap="round" strokeLinejoin="round" d="M8 7h5M8 11h5M8 15h3" />
        </svg>
      )
  }
}
