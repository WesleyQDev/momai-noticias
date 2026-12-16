// src/services/profile.ts
// Pure profile helpers shared by the worker runtime and tests.
import type { CanonicalTopic, FeedSource, UserProfile } from './types.ts'
import { DEFAULT_USER_PROFILE } from './types.ts'
import { isPrivateNetworkUrl } from './url-safety.ts'

const FALLBACK_LANGUAGE = 'pt-BR'

const CANONICAL_TOPICS: ReadonlySet<CanonicalTopic> = new Set<CanonicalTopic>([
  'tecnologia',
  'economia',
  'politica',
  'ciencia',
  'esportes',
  'cultura',
  'games',
  'saude',
  'mundo',
  'geral'
])

const TICKER_TYPES: ReadonlySet<string> = new Set([
  'quotes',
  'polls',
  'urgent',
  'headlines'
])

const RETENTION_DAYS_MIN = 1
const RETENTION_DAYS_MAX = 30
const AUTO_SYNC_MIN_MINUTES = 1
const AUTO_SYNC_MAX_MINUTES = 1440
const MAX_PROFILE_ITEMS = 200
const MAX_AFFINITY_ENTRIES = 1000

const PROFILE_UPDATE_FIELDS: ReadonlySet<string> = new Set([
  'version',
  'onboardingCompleted',
  'languages',
  'interests',
  'followedSources',
  'blockedSources',
  'mutedKeywords',
  'customSources',
  'affinityBySource',
  'affinityByTopic',
  'affinityByTerm',
  'lastInteractionAt',
  'retentionDays',
  'autoSyncIntervalMinutes',
  'lastSyncAt',
  'tickerTypes'
])

export interface ProfileUpdateValidation {
  ok: boolean
  updates?: Partial<UserProfile>
  error?: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function cloneDefaultProfile(): UserProfile {
  return {
    ...DEFAULT_USER_PROFILE,
    languages: [...DEFAULT_USER_PROFILE.languages],
    interests: [...DEFAULT_USER_PROFILE.interests],
    followedSources: [...DEFAULT_USER_PROFILE.followedSources],
    blockedSources: [...DEFAULT_USER_PROFILE.blockedSources],
    mutedKeywords: [...DEFAULT_USER_PROFILE.mutedKeywords],
    customSources: [...DEFAULT_USER_PROFILE.customSources],
    affinityBySource: { ...DEFAULT_USER_PROFILE.affinityBySource },
    affinityByTopic: { ...DEFAULT_USER_PROFILE.affinityByTopic },
    affinityByTerm: { ...DEFAULT_USER_PROFILE.affinityByTerm },
    tickerTypes: DEFAULT_USER_PROFILE.tickerTypes ? [...DEFAULT_USER_PROFILE.tickerTypes] : undefined
  }
}

function isCanonicalTopic(value: unknown): value is CanonicalTopic {
  return typeof value === 'string' && CANONICAL_TOPICS.has(value as CanonicalTopic)
}

function coerceStringArray(value: unknown, maxItems = MAX_PROFILE_ITEMS): string[] | null {
  if (!Array.isArray(value)) return null
  const result: string[] = []
  const seen = new Set<string>()
  for (const item of value) {
    if (typeof item !== 'string') continue
    const trimmed = item.trim()
    if (!trimmed || seen.has(trimmed)) continue
    seen.add(trimmed)
    result.push(trimmed)
    if (result.length >= maxItems) break
  }
  return result
}

function coerceTopicArray(value: unknown, maxItems = MAX_PROFILE_ITEMS): CanonicalTopic[] | null {
  if (!Array.isArray(value)) return null
  const result: CanonicalTopic[] = []
  const seen = new Set<CanonicalTopic>()
  for (const item of value) {
    if (!isCanonicalTopic(item) || seen.has(item)) continue
    seen.add(item)
    result.push(item)
    if (result.length >= maxItems) break
  }
  return result
}

function coerceTickerTypes(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null
  const result: string[] = []
  const seen = new Set<string>()
  for (const item of value) {
    if (typeof item !== 'string') continue
    const trimmed = item.trim()
    if (!TICKER_TYPES.has(trimmed) || seen.has(trimmed)) continue
    seen.add(trimmed)
    result.push(trimmed)
  }
  return result
}

function coerceAffinityRecord(value: unknown): Record<string, number> | null {
  if (!isRecord(value)) return null
  const result: Record<string, number> = {}
  let count = 0
  for (const [key, rawValue] of Object.entries(value)) {
    const cleanKey = key.trim()
    if (!cleanKey || typeof rawValue !== 'number' || !Number.isFinite(rawValue)) continue
    if (cleanKey === '__proto__' || cleanKey === 'constructor' || cleanKey === 'prototype') continue
    if (count >= MAX_AFFINITY_ENTRIES) break
    result[cleanKey] = rawValue
    count += 1
  }
  return result
}

function isSafeHttpUrl(rawValue: unknown): rawValue is string {
  if (typeof rawValue !== 'string') return false
  const trimmed = rawValue.trim()
  if (!trimmed) return false
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    if (parsed.username || parsed.password) return false
    if (!parsed.hostname) return false
    if (isPrivateNetworkUrl(parsed.toString())) return false
    return true
  } catch {
    return false
  }
}

function sanitizeCustomSource(raw: unknown): FeedSource | null {
  if (!isRecord(raw)) return null

  const id = typeof raw.id === 'string' ? raw.id.trim().slice(0, 200) : ''
  if (!id) return null

  if (!isSafeHttpUrl(raw.feed)) return null
  const feed = raw.feed.trim()

  const rawTitle = typeof raw.title === 'string' ? raw.title.trim().slice(0, 200) : ''
  const title = rawTitle || 'Feed Personalizado'

  let homepage: string
  if (typeof raw.homepage === 'string' && raw.homepage.trim()) {
    if (!isSafeHttpUrl(raw.homepage)) return null
    homepage = raw.homepage.trim()
  } else {
    try {
      homepage = new URL(feed).origin
    } catch {
      return null
    }
  }

  const language =
    typeof raw.language === 'string' && raw.language.trim() ? raw.language.trim() : FALLBACK_LANGUAGE

  const topics = coerceTopicArray(raw.topics)
  const source: FeedSource = {
    id,
    title,
    homepage,
    feed,
    language,
    topics: topics && topics.length > 0 ? topics : ['geral'],
    isCustom: true
  }
  if (typeof raw.region === 'string' && raw.region.trim()) {
    source.region = raw.region.trim()
  }
  if (typeof raw.enabled === 'boolean') {
    source.enabled = raw.enabled
  }
  return source
}

export function clampRetentionDays(value: unknown): number {
  const fallback = DEFAULT_USER_PROFILE.retentionDays || 3
  const numeric =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : NaN
  if (!Number.isFinite(numeric)) return fallback
  return Math.min(RETENTION_DAYS_MAX, Math.max(RETENTION_DAYS_MIN, Math.round(numeric)))
}

function clampAutoSyncMinutes(value: unknown): number {
  const fallback = DEFAULT_USER_PROFILE.autoSyncIntervalMinutes || 15
  const numeric = typeof value === 'number' ? value : NaN
  if (!Number.isFinite(numeric)) return fallback
  return Math.min(AUTO_SYNC_MAX_MINUTES, Math.max(AUTO_SYNC_MIN_MINUTES, Math.round(numeric)))
}

function coerceTimestamp(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

function sourcesForLanguages(curatedSources: FeedSource[], languages: string[]): string[] {
  return curatedSources.filter((source) => languages.includes(source.language)).map((source) => source.id)
}

/**
 * Merges a stored profile with defaults. Stored values are coerced into safe
 * shapes before reaching ranking/cache code: arrays stay arrays of strings,
 * numbers are clamped, affinity maps keep only finite numbers and custom
 * sources must point at safe public HTTP(S) URLs.
 *
 * Languages are still normalized when missing, but empty source lists are only
 * backfilled while onboarding is incomplete: after the user finishes setup, an
 * explicitly empty list is a valid choice and must be preserved. A missing
 * followedSources key (profile written by an older version) is backfilled
 * regardless.
 */
export function resolveUserProfile(
  stored: Partial<UserProfile> | null | undefined,
  curatedSources: FeedSource[]
): UserProfile {
  if (!isRecord(stored)) {
    return {
      ...cloneDefaultProfile(),
      followedSources: curatedSources
        .filter((source) => source.language === FALLBACK_LANGUAGE)
        .map((source) => source.id)
    }
  }

  const onboardingCompleted =
    typeof stored.onboardingCompleted === 'boolean' ? stored.onboardingCompleted : false

  const rawLanguages = coerceStringArray((stored as { languages?: unknown }).languages)
  const languages =
    rawLanguages && rawLanguages.length > 0 ? rawLanguages : [FALLBACK_LANGUAGE]

  const rawInterests = coerceTopicArray((stored as { interests?: unknown }).interests)
  const interests = rawInterests ?? [...DEFAULT_USER_PROFILE.interests]

  const rawFollowed = (stored as { followedSources?: unknown }).followedSources
  let followedSources: string[]
  if (!Array.isArray(rawFollowed)) {
    followedSources = sourcesForLanguages(curatedSources, languages)
  } else {
    const cleaned = coerceStringArray(rawFollowed) || []
    if (cleaned.length === 0 && !onboardingCompleted) {
      followedSources = sourcesForLanguages(curatedSources, languages)
    } else {
      followedSources = cleaned
    }
  }

  const rawBlocked = (stored as { blockedSources?: unknown }).blockedSources
  const blockedSources = coerceStringArray(rawBlocked) ?? []

  const rawMuted = (stored as { mutedKeywords?: unknown }).mutedKeywords
  const mutedKeywords = coerceStringArray(rawMuted) ?? []

  const rawCustom = (stored as { customSources?: unknown }).customSources
  const customSources: FeedSource[] = []
  if (Array.isArray(rawCustom)) {
    const seen = new Set<string>()
    for (const source of rawCustom) {
      const clean = sanitizeCustomSource(source)
      if (!clean || seen.has(clean.id)) continue
      seen.add(clean.id)
      customSources.push(clean)
    }
  }

  const rawTicker = (stored as { tickerTypes?: unknown }).tickerTypes
  const tickerTypes = coerceTickerTypes(rawTicker)

  const merged: UserProfile = {
    ...cloneDefaultProfile(),
    version:
      typeof stored.version === 'number' && Number.isFinite(stored.version)
        ? stored.version
        : DEFAULT_USER_PROFILE.version,
    onboardingCompleted,
    languages,
    interests,
    followedSources,
    blockedSources,
    mutedKeywords,
    customSources,
    affinityBySource:
      coerceAffinityRecord((stored as { affinityBySource?: unknown }).affinityBySource) ?? {},
    affinityByTopic:
      coerceAffinityRecord((stored as { affinityByTopic?: unknown }).affinityByTopic) ?? {},
    affinityByTerm:
      coerceAffinityRecord((stored as { affinityByTerm?: unknown }).affinityByTerm) ?? {},
    retentionDays: clampRetentionDays((stored as { retentionDays?: unknown }).retentionDays),
    autoSyncIntervalMinutes: clampAutoSyncMinutes(
      (stored as { autoSyncIntervalMinutes?: unknown }).autoSyncIntervalMinutes
    ),
    tickerTypes: tickerTypes ?? DEFAULT_USER_PROFILE.tickerTypes
  }

  const lastInteractionAt = coerceTimestamp(
    (stored as { lastInteractionAt?: unknown }).lastInteractionAt
  )
  if (lastInteractionAt !== undefined) merged.lastInteractionAt = lastInteractionAt
  const lastSyncAt = coerceTimestamp((stored as { lastSyncAt?: unknown }).lastSyncAt)
  if (lastSyncAt !== undefined) merged.lastSyncAt = lastSyncAt

  return merged
}

/**
 * Validates and coerces a partial profile update. Only known profile fields are
 * accepted; unknown fields are rejected instead of being mass-assigned. Arrays
 * are normalized (trim/dedupe/filter) and numeric settings are clamped, while
 * wrong top-level types and unsafe custom-source URLs are rejected.
 */
export function sanitizeProfileUpdates(raw: unknown): ProfileUpdateValidation {
  if (!isRecord(raw)) {
    return { ok: false, error: 'Atualização de perfil inválida.' }
  }

  const unknownFields = Object.keys(raw).filter((key) => !PROFILE_UPDATE_FIELDS.has(key))
  if (unknownFields.length > 0) {
    return {
      ok: false,
      error: `Campos de perfil não permitidos: ${unknownFields.join(', ')}.`
    }
  }

  const updates: Partial<UserProfile> = {}

  const validateArrayField = <K extends 'languages' | 'followedSources' | 'blockedSources' | 'mutedKeywords'>(
    key: K,
    coerce: (value: unknown) => string[] | null
  ): string | null => {
    if (!(key in raw) || raw[key] === undefined) return null
    const value = raw[key]
    if (!Array.isArray(value)) return key
    const cleaned = coerce(value)
    if (cleaned === null) return key
    updates[key] = cleaned as UserProfile[K]
    return null
  }

  const arrayError =
    validateArrayField('languages', (value) => coerceStringArray(value)) ||
    validateArrayField('followedSources', (value) => coerceStringArray(value)) ||
    validateArrayField('blockedSources', (value) => coerceStringArray(value)) ||
    validateArrayField('mutedKeywords', (value) => coerceStringArray(value))
  if (arrayError) {
    return { ok: false, error: `Tipo inválido para o campo ${arrayError}.` }
  }

  if ('interests' in raw && raw.interests !== undefined) {
    if (!Array.isArray(raw.interests)) {
      return { ok: false, error: 'Tipo inválido para o campo interests.' }
    }
    updates.interests = coerceTopicArray(raw.interests) ?? []
  }

  if ('tickerTypes' in raw && raw.tickerTypes !== undefined) {
    if (!Array.isArray(raw.tickerTypes)) {
      return { ok: false, error: 'Tipo inválido para o campo tickerTypes.' }
    }
    updates.tickerTypes = coerceTickerTypes(raw.tickerTypes) ?? []
  }

  if ('onboardingCompleted' in raw && raw.onboardingCompleted !== undefined) {
    if (typeof raw.onboardingCompleted !== 'boolean') {
      return { ok: false, error: 'Tipo inválido para o campo onboardingCompleted.' }
    }
    updates.onboardingCompleted = raw.onboardingCompleted
  }

  if ('retentionDays' in raw && raw.retentionDays !== undefined) {
    if (typeof raw.retentionDays !== 'number' || !Number.isFinite(raw.retentionDays)) {
      return { ok: false, error: 'Tipo inválido para o campo retentionDays.' }
    }
    updates.retentionDays = clampRetentionDays(raw.retentionDays)
  }

  if ('autoSyncIntervalMinutes' in raw && raw.autoSyncIntervalMinutes !== undefined) {
    if (
      typeof raw.autoSyncIntervalMinutes !== 'number' ||
      !Number.isFinite(raw.autoSyncIntervalMinutes)
    ) {
      return { ok: false, error: 'Tipo inválido para o campo autoSyncIntervalMinutes.' }
    }
    updates.autoSyncIntervalMinutes = clampAutoSyncMinutes(raw.autoSyncIntervalMinutes)
  }

  for (const timestampKey of ['lastInteractionAt', 'lastSyncAt'] as const) {
    if (!(timestampKey in raw) || raw[timestampKey] === undefined) continue
    const value = raw[timestampKey]
    if (value === null) continue
    const clean = coerceTimestamp(value)
    if (clean === undefined) {
      return { ok: false, error: `Tipo inválido para o campo ${timestampKey}.` }
    }
    updates[timestampKey] = clean
  }

  for (const mapKey of ['affinityBySource', 'affinityByTopic', 'affinityByTerm'] as const) {
    if (!(mapKey in raw) || raw[mapKey] === undefined) continue
    const value = raw[mapKey]
    if (!isRecord(value)) {
      return { ok: false, error: `Tipo inválido para o campo ${mapKey}.` }
    }
    for (const entryValue of Object.values(value)) {
      if (typeof entryValue !== 'number' || !Number.isFinite(entryValue)) {
        return { ok: false, error: `Tipo inválido para o campo ${mapKey}.` }
      }
    }
    updates[mapKey] = coerceAffinityRecord(value) ?? {}
  }

  if ('customSources' in raw && raw.customSources !== undefined) {
    if (!Array.isArray(raw.customSources)) {
      return { ok: false, error: 'Tipo inválido para o campo customSources.' }
    }
    const cleaned: FeedSource[] = []
    for (const source of raw.customSources) {
      const safe = sanitizeCustomSource(source)
      if (!safe) {
        return { ok: false, error: 'Fonte personalizada inválida ou com URL não permitida.' }
      }
      cleaned.push(safe)
    }
    updates.customSources = cleaned
  }

  // `version` is accepted for full-profile saves from the UI, but the runtime
  // keeps ownership of the stored schema version.
  return { ok: true, updates }
}

/**
 * Merges custom sources by id so a save made from a stale profile snapshot
 * cannot delete a source that was just added. Updating an existing source
 * replaces it; entries absent from the update are kept. Removing a custom
 * source needs an explicit remove API (not part of this contract yet).
 */
export function mergeCustomSources(
  stored: FeedSource[] | undefined,
  updates: FeedSource[] | undefined
): FeedSource[] {
  const base = Array.isArray(stored) ? stored : []
  if (!Array.isArray(updates)) return base

  const byId = new Map<string, FeedSource>()
  for (const source of base) {
    if (source && typeof source.id === 'string' && source.id) byId.set(source.id, source)
  }
  for (const source of updates) {
    if (source && typeof source.id === 'string' && source.id) byId.set(source.id, source)
  }
  return Array.from(byId.values())
}
