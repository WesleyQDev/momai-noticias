// src/services/onboarding-state.ts
// Pure state and formatting helpers for the MomAI Notícias onboarding flow.
import type { CanonicalTopic, FeedSource, UserProfile } from './types.ts'
import { AVAILABLE_LANGUAGES, CANONICAL_TOPICS } from './onboarding-options.ts'

const VISIBLE_TOPIC_IDS = new Set<CanonicalTopic>(CANONICAL_TOPICS.map((topic) => topic.id))

/**
 * Resolves initial language codes from an existing profile or falls back to the
 * active app locale (defaulting to pt-BR when unmatched).
 */
export function resolveInitialLanguages(
  profileLanguages: string[] | undefined,
  locale: string
): string[] {
  if (Array.isArray(profileLanguages) && profileLanguages.length > 0) {
    return [...profileLanguages]
  }

  const normalized = String(locale || '').trim().toLowerCase()
  const exact = AVAILABLE_LANGUAGES.find((lang) => lang.code.toLowerCase() === normalized)
  if (exact) return [exact.code]

  const prefix = normalized.split(/[-_]/)[0]
  const byPrefix = AVAILABLE_LANGUAGES.find(
    (lang) => lang.code.toLowerCase().split('-')[0] === prefix
  )
  return [byPrefix ? byPrefix.code : 'pt-BR']
}

/**
 * Resolves initial topic selections from an existing profile or defaults to all
 * canonical onboarding topics.
 */
export function resolveInitialInterests(
  profileInterests: CanonicalTopic[] | undefined
): CanonicalTopic[] {
  if (Array.isArray(profileInterests) && profileInterests.length > 0) {
    return [...profileInterests]
  }
  return CANONICAL_TOPICS.map((topic) => topic.id)
}

/**
 * Counts only topics displayed in the onboarding UI (excluding implicit
 * fallback topics like 'geral').
 */
export function countVisibleInterests(interests: CanonicalTopic[]): number {
  const uniqueVisible = new Set<CanonicalTopic>()
  for (const topic of interests) {
    if (VISIBLE_TOPIC_IDS.has(topic)) {
      uniqueVisible.add(topic)
    }
  }
  return uniqueVisible.size
}

/**
 * Toggles a language while keeping at least one active language and keeping
 * curated source selections synchronized with the language change.
 */
export function toggleLanguageWithSources({
  code,
  languages,
  followedSources,
  curatedSources
}: {
  code: string
  languages: string[]
  followedSources: string[]
  curatedSources: FeedSource[]
}): { languages: string[]; followedSources: string[] } {
  const isSelected = languages.includes(code)

  if (isSelected) {
    if (languages.length <= 1) {
      return { languages, followedSources }
    }
    const removed = new Set(
      curatedSources.filter((source) => source.language === code).map((source) => source.id)
    )
    return {
      languages: languages.filter((item) => item !== code),
      followedSources: followedSources.filter((id) => !removed.has(id))
    }
  }

  const added = curatedSources
    .filter((source) => source.language === code)
    .map((source) => source.id)

  return {
    languages: [...languages, code],
    followedSources: Array.from(new Set([...followedSources, ...added]))
  }
}

/**
 * Toggles a topic while guaranteeing at least one visible canonical topic
 * remains selected.
 */
export function toggleTopicSelection(
  interests: CanonicalTopic[],
  topic: CanonicalTopic
): CanonicalTopic[] {
  if (interests.includes(topic)) {
    const next = interests.filter((item) => item !== topic)
    if (countVisibleInterests(next) === 0) {
      return interests
    }
    return next
  }
  return [...interests, topic]
}

/**
 * Toggles all source IDs for a single language group: deselects all when
 * every source in the group is already followed, otherwise selects all.
 */
export function toggleAllSourcesForLanguage(
  followedSources: string[],
  langSourceIds: string[]
): string[] {
  if (langSourceIds.length === 0) return followedSources

  const followedSet = new Set(followedSources)
  const allSelected = langSourceIds.every((id) => followedSet.has(id))

  if (allSelected) {
    const groupSet = new Set(langSourceIds)
    return followedSources.filter((id) => !groupSet.has(id))
  }

  return Array.from(new Set([...followedSources, ...langSourceIds]))
}

/**
 * Filters feed sources by case-insensitive substring match on title or homepage.
 */
export function filterSourcesByQuery(sources: FeedSource[], query: string): FeedSource[] {
  const q = query.trim().toLowerCase()
  if (!q) return sources

  return sources.filter(
    (source) =>
      source.title.toLowerCase().includes(q) ||
      (source.homepage || '').toLowerCase().includes(q)
  )
}

/**
 * Strips protocol, optional www prefix, and trailing slashes from a source URL.
 */
export function formatCleanDomain(homepage: string | undefined): string {
  if (!homepage) return ''
  return homepage
    .trim()
    .replace(/^https?:\/\/(?:www\.)?/i, '')
    .replace(/\/+$/, '')
}

/**
 * Formats the localized editorial edition date. Unsupported/partial locale
 * tags fall back to the extension default locale (pt-BR), and if `Intl` is
 * unavailable or the date is invalid we return an explicit ISO date/empty
 * value instead of silently dropping the edition header.
 */
const FALLBACK_EDITION_LOCALE = 'pt-BR'

export function formatEditionDate(locale: string, date: Date = new Date()): string {
  const raw = String(locale || '').trim()
  const candidates = [raw, raw.split(/[-_]/)[0], FALLBACK_EDITION_LOCALE]
  const seen = new Set<string>()
  for (const candidate of candidates) {
    if (!candidate || seen.has(candidate)) continue
    seen.add(candidate)
    try {
      return new Intl.DateTimeFormat(candidate, {
        weekday: 'long',
        day: 'numeric',
        month: 'long'
      }).format(date)
    } catch {
      // Try the next candidate (base language, then the explicit fallback).
    }
  }
  if (!Number.isNaN(date.getTime())) {
    return date.toISOString().slice(0, 10)
  }
  return ''
}

/**
 * Builds the finalized user profile when completing or skipping onboarding,
 * preserving safe defaults and deduplicating newly added custom sources.
 */
export function buildCompletedProfile({
  initialProfile,
  languages,
  interests,
  followedSources,
  mutedKeywords,
  tickerTypes,
  addedCustomSources,
  curatedSources,
  isSkip = false
}: {
  initialProfile: UserProfile
  languages: string[]
  interests: CanonicalTopic[]
  followedSources: string[]
  mutedKeywords: string[]
  tickerTypes: string[]
  addedCustomSources: FeedSource[]
  curatedSources: FeedSource[]
  isSkip?: boolean
}): UserProfile {
  const finalLanguages = languages.length > 0 ? languages : ['pt-BR']
  const finalInterests: CanonicalTopic[] =
    interests.length > 0 ? interests : ['tecnologia', 'economia', 'mundo', 'geral']
  const fallbackFollowed = curatedSources
    .filter((source) => finalLanguages.includes(source.language))
    .map((source) => source.id)

  const finalFollowed =
    isSkip && followedSources.length === 0
      ? fallbackFollowed
      : followedSources.length > 0
        ? followedSources
        : fallbackFollowed

  const existingCustom = initialProfile.customSources || []
  const customSources = [
    ...existingCustom,
    ...addedCustomSources.filter(
      (source) => !existingCustom.some((existing) => existing.id === source.id)
    )
  ]

  return {
    ...initialProfile,
    onboardingCompleted: true,
    languages: finalLanguages,
    interests: finalInterests,
    followedSources: finalFollowed,
    mutedKeywords,
    tickerTypes,
    customSources
  }
}
