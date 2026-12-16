// src/services/onboarding-state.ts
// Pure state and formatting helpers for the MomAI Notícias onboarding flow.
import type { CanonicalTopic, FeedSource, UserProfile } from './types.ts'
import { AVAILABLE_LANGUAGES, CANONICAL_TOPICS, DEFAULT_TICKER_TYPES } from './onboarding-options.ts'

const VISIBLE_TOPIC_IDS = new Set<CanonicalTopic>(CANONICAL_TOPICS.map((topic) => topic.id))

export type TranslateFn = (key: string, params?: Record<string, unknown>) => string

export interface PreferencesDraft {
  languages: string[]
  interests: CanonicalTopic[]
  tickerTypes: string[]
  followedSources: string[]
  blockedSources: string[]
  mutedKeywords: string[]
  addedCustomSources: FeedSource[]
}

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
 * Resolves initial ticker news types from a profile, falling back to the
 * default set of all ticker types when none are stored.
 */
export function resolveInitialTickerTypes(
  profileTickerTypes: string[] | undefined
): string[] {
  if (Array.isArray(profileTickerTypes) && profileTickerTypes.length > 0) {
    return [...profileTickerTypes]
  }
  return [...DEFAULT_TICKER_TYPES]
}

/**
 * Builds the complete initial preferences draft shared by onboarding and
 * settings so both screens start from the same guarded state.
 */
export function createPreferencesDraft({
  profile,
  curatedSources,
  locale
}: {
  profile: UserProfile
  curatedSources: FeedSource[]
  locale: string
}): PreferencesDraft {
  const languages = resolveInitialLanguages(profile.languages, locale)
  const interests = resolveInitialInterests(profile.interests)
  const tickerTypes = resolveInitialTickerTypes(profile.tickerTypes)

  const hasFollowedSources =
    Array.isArray(profile.followedSources) && profile.followedSources.length > 0
  const followedSources = hasFollowedSources
    ? [...profile.followedSources]
    : curatedSources
        .filter((source) => languages.includes(source.language))
        .map((source) => source.id)

  return {
    languages,
    interests,
    tickerTypes,
    followedSources,
    blockedSources: Array.isArray(profile.blockedSources) ? [...profile.blockedSources] : [],
    mutedKeywords: Array.isArray(profile.mutedKeywords) ? [...profile.mutedKeywords] : [],
    addedCustomSources: []
  }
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
 * Merges curated, existing custom and newly added sources, dropping entries
 * without an id and deduplicating by id while preserving first occurrence.
 */
export function mergeAvailableSources(
  curatedSources: FeedSource[],
  customSources: FeedSource[] | undefined,
  addedSources: FeedSource[]
): FeedSource[] {
  const combined = [...curatedSources, ...(customSources || []), ...addedSources]
  const seen = new Set<string>()
  const unique: FeedSource[] = []
  for (const source of combined) {
    if (source && source.id && !seen.has(source.id)) {
      seen.add(source.id)
      unique.push(source)
    }
  }
  return unique
}

/**
 * Appends a normalized muted keyword when it is non-empty and not already
 * present, returning the original array when nothing changes.
 */
export function appendUniqueMutedKeyword(keywords: string[], value: string): string[] {
  const normalized = value.trim().toLowerCase()
  if (!normalized || keywords.includes(normalized)) return keywords
  return [...keywords, normalized]
}

/**
 * Removes a muted keyword from the list.
 */
export function removeMutedKeyword(keywords: string[], keyword: string): string[] {
  return keywords.filter((item) => item !== keyword)
}

/**
 * Formats the localized singular/plural selection counter.
 */
export function formatSelectionCount(count: number, t: TranslateFn): string {
  return count === 1 ? t('onboarding.selectedCountOne') : t('onboarding.selectedCount', { count })
}

/**
 * Builds the partial profile update owned by the settings screen. Fields not
 * edited by the screen (and removed dead fields like retentionDays) are
 * intentionally omitted so the server can safely merge the update.
 */
export function buildSettingsProfileUpdates(draft: PreferencesDraft): Partial<UserProfile> {
  return {
    languages: [...draft.languages],
    interests: [...draft.interests],
    followedSources: [...draft.followedSources],
    blockedSources: [...draft.blockedSources],
    mutedKeywords: [...draft.mutedKeywords],
    tickerTypes: [...draft.tickerTypes]
  }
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
