// src/services/ranking.ts
import type { NewsArticle, UserProfile } from './types'
import { extractInterestTerms } from './interest-terms.ts'
import { ensureFirstOfTopicHasPhoto } from './feed-mix.ts'
import { shuffleWithSeed } from './feed-shuffle.ts'

export const HALF_LIFE_HOURS = 10
export const HALF_LIFE_MS = HALF_LIFE_HOURS * 60 * 60 * 1000
export const FRESH_BOOST_WINDOW_HOURS = 4
export const FRESH_BOOST_WINDOW_MS = FRESH_BOOST_WINDOW_HOURS * 60 * 60 * 1000

// Learned signals: they saturate (tanh) so a single favourite source cannot
// take over the feed, and they fade with time so old habits lose weight.
export const AFFINITY_SCALE = 5
export const AFFINITY_HALF_LIFE_DAYS = 7
// Older articles decay strictly to prevent days-old stories from overtaking today's news.
export const RECENCY_FLOOR = 0.02
// Already-seen articles stay reachable but lose priority.
export const SEEN_MULTIPLIER = 0.35

export function calculateRecencyScore(publishedAt: number, now = Date.now()): number {
  const safeNow = Number.isFinite(now) ? now : Date.now()
  // Missing/invalid dates have no freshness: they sit at the recency floor
  // instead of being treated as "now" forever.
  if (typeof publishedAt !== 'number' || !Number.isFinite(publishedAt) || publishedAt <= 0) {
    return RECENCY_FLOOR
  }
  // Clamp future dates to now so a skewed/future timestamp can never produce a
  // negative age with unbounded freshness.
  const clampedPublishedAt = Math.min(publishedAt, safeNow)
  const ageMs = Math.max(0, safeNow - clampedPublishedAt)
  // Exponential decay: e^(-lambda * t) where lambda = ln(2) / halfLife
  const decayFactor = Math.pow(0.5, ageMs / HALF_LIFE_MS)

  // Fresh news boost for breaking stories published within the last few hours
  let freshBoost = 1.0
  if (ageMs < FRESH_BOOST_WINDOW_MS) {
    const freshRatio = 1 - (ageMs / FRESH_BOOST_WINDOW_MS)
    freshBoost = 1.0 + 0.35 * freshRatio
  }

  return Math.max(RECENCY_FLOOR, decayFactor * freshBoost)
}

export function normalizeAffinity(value: number | undefined, scale = AFFINITY_SCALE): number {
  const raw = Number(value)
  if (!Number.isFinite(raw) || raw <= 0) return 0
  return Math.tanh(raw / Math.max(1, scale))
}

// Negative feedback ("dislike") saturates the same way, as a discount factor.
export function affinityPenalty(value: number | undefined, scale = AFFINITY_SCALE): number {
  const raw = Number(value)
  if (!Number.isFinite(raw) || raw >= 0) return 0
  return Math.tanh(-raw / Math.max(1, scale))
}

export function decayAffinities(
  map: Record<string, number> | undefined,
  daysSinceLastInteraction: number,
  halfLifeDays = AFFINITY_HALF_LIFE_DAYS
): Record<string, number> {
  const source = map || {}
  const days = Number(daysSinceLastInteraction)
  if (!Number.isFinite(days) || days <= 0) return { ...source }

  const factor = Math.pow(0.5, days / Math.max(0.5, halfLifeDays))
  const decayed: Record<string, number> = {}
  for (const [key, value] of Object.entries(source)) {
    const next = Number(value) * factor
    // Keep both positive and negative affinities: dislikes must survive decay
    // just like likes, otherwise they vanish on the next interaction.
    if (Number.isFinite(next) && Math.abs(next) > 0.01) {
      decayed[key] = Math.round(next * 1000) / 1000
    }
  }
  return decayed
}

interface RankingContext {
  mutedKeywords: string[]
  interests: Set<string>
  blockedSources: Set<string>
  followedSources: Set<string>
  languages: Set<string>
}

function normalizeMatchText(text: string): string {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function toStringSet(values: unknown): Set<string> {
  if (!Array.isArray(values)) return new Set()
  const set = new Set<string>()
  for (const value of values) {
    if (typeof value === 'string' && value) set.add(value)
  }
  return set
}

function createRankingContext(profile: UserProfile): RankingContext {
  const mutedKeywords: string[] = []
  if (Array.isArray(profile.mutedKeywords)) {
    const seen = new Set<string>()
    for (const keyword of profile.mutedKeywords) {
      if (typeof keyword !== 'string') continue
      const normalized = normalizeMatchText(keyword)
      // Empty/whitespace-only keywords must be ignored: text.includes('') would
      // otherwise filter out the entire feed.
      if (!normalized || seen.has(normalized)) continue
      seen.add(normalized)
      mutedKeywords.push(normalized)
    }
  }
  return {
    mutedKeywords,
    interests: toStringSet(profile.interests),
    blockedSources: toStringSet(profile.blockedSources),
    followedSources: toStringSet(profile.followedSources),
    languages: toStringSet(profile.languages)
  }
}

export function calculateArticleScore(
  article: NewsArticle,
  profile: UserProfile,
  seenIds: Set<string> = new Set(),
  now = Date.now(),
  context: RankingContext = createRankingContext(profile)
): number {
  // 1. Muted check: normalized (NFD) substring match across title/summary.
  if (context.mutedKeywords.length > 0 && context.mutedKeywords.some((kw) => kw.length > 0)) {
    const text = normalizeMatchText(`${article.title || ''} ${article.summary || ''}`)
    for (const kw of context.mutedKeywords) {
      if (text.includes(kw)) {
        return 0 // filtered out
      }
    }
  }

  // 2. Blocked source check
  if (context.blockedSources.has(article.sourceId)) {
    return 0
  }

  // 3. Recency [RECENCY_FLOOR..1]: recent wins, but an older story from an
  // interest or a favourite source can still climb.
  const recency = Math.max(RECENCY_FLOOR, calculateRecencyScore(article.publishedAt, now))

  // 4. Interests + learned topic affinity (dislikes discount the topic)
  const topics = article.canonicalTopics || []
  const matchedInterests = topics.filter((topic) => context.interests.has(topic)).length
  const learnedTopic = topics.reduce(
    (best, topic) => Math.max(best, normalizeAffinity(profile.affinityByTopic?.[topic])),
    0
  )
  const dislikedTopic = topics.reduce(
    (worst, topic) => Math.max(worst, affinityPenalty(profile.affinityByTopic?.[topic])),
    0
  )
  const topicScore =
    (1 + 0.5 * matchedInterests + 1.5 * learnedTopic) * (1 - 0.6 * dislikedTopic)

  // 5. Followed source + learned source affinity (dislikes discount the source)
  const isFollowed = context.followedSources.has(article.sourceId)
  const learnedSource = normalizeAffinity(profile.affinityBySource?.[article.sourceId])
  const dislikedSource = affinityPenalty(profile.affinityBySource?.[article.sourceId])
  const sourceScore =
    ((isFollowed ? 1.6 : 1) + 1.2 * learnedSource) * (1 - 0.6 * dislikedSource)

  // 6. Language affinity
  const isPreferredLanguage = context.languages.has(article.language)
  const languageMultiplier = isPreferredLanguage || isFollowed ? 1.0 : 0.4

  // 7. Title terms: the specific subjects the user reacted to ("inteligência
  // artificial" beats the broad "tecnologia" category as a signal).
  let positiveTerms = 0
  let dislikedTerms = 0
  for (const term of extractInterestTerms(article.title)) {
    const value = profile.affinityByTerm?.[term] || 0
    if (value > 0) positiveTerms += value
    else if (value < 0) dislikedTerms += value
  }
  const contentScore =
    (1 + 1.0 * normalizeAffinity(positiveTerms)) * (1 - 0.5 * affinityPenalty(dislikedTerms))

  const baseScore = topicScore * recency * sourceScore * languageMultiplier * contentScore

  // 7. Seen articles drop in priority without leaving the feed.
  const isSeen = seenIds.has(article.id) || seenIds.has(article.url)
  return isSeen ? baseScore * SEEN_MULTIPLIER : baseScore
}

function normalizeTitleForDedupe(title: string): string {
  return String(title || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function deduplicateArticles(articles: NewsArticle[]): NewsArticle[] {
  const seenUrls = new Map<string, number>()
  const seenTitles = new Map<string, number>()
  const result: NewsArticle[] = []

  for (const article of articles) {
    if (!article.url) continue

    const normTitle = normalizeTitleForDedupe(article.title)
    // Full normalized title match: distinct long headlines that merely share a
    // 60-character prefix must not collapse into a single item.
    const titleKey = normTitle.length > 10 ? normTitle : ''
    const existingIndex = seenUrls.get(article.url) ?? (titleKey ? seenTitles.get(titleKey) : undefined)

    if (existingIndex !== undefined) {
      const existing = result[existingIndex]
      if (existing && !existing.image && article.image) {
        result[existingIndex] = article
        seenUrls.set(existing.url, existingIndex)
        seenUrls.set(article.url, existingIndex)
        if (titleKey) seenTitles.set(titleKey, existingIndex)
      } else {
        // Register the duplicate's URL/title against the surviving item so a
        // later copy with another URL cannot slip through.
        seenUrls.set(article.url, existingIndex)
        if (titleKey) seenTitles.set(titleKey, existingIndex)
      }
      continue
    }

    const index = result.length
    result.push(article)
    seenUrls.set(article.url, index)
    if (titleKey) seenTitles.set(titleKey, index)
  }

  return result
}

interface DiversityQueue {
  items: { index: number; article: NewsArticle }[]
  head: number
}

interface HeapEntry {
  source: string
  index: number
}

function heapPush(heap: HeapEntry[], entry: HeapEntry): void {
  heap.push(entry)
  let current = heap.length - 1
  while (current > 0) {
    const parent = (current - 1) >> 1
    if (heap[parent].index <= heap[current].index) break
    const temp = heap[parent]
    heap[parent] = heap[current]
    heap[current] = temp
    current = parent
  }
}

function heapPop(heap: HeapEntry[]): HeapEntry | undefined {
  if (heap.length === 0) return undefined
  const first = heap[0]
  const last = heap.pop() as HeapEntry
  if (heap.length === 0) return first
  heap[0] = last
  let current = 0
  for (;;) {
    const left = current * 2 + 1
    const right = left + 1
    let smallest = current
    if (left < heap.length && heap[left].index < heap[smallest].index) smallest = left
    if (right < heap.length && heap[right].index < heap[smallest].index) smallest = right
    if (smallest === current) break
    const temp = heap[smallest]
    heap[smallest] = heap[current]
    heap[current] = temp
    current = smallest
  }
  return first
}

export function applyDiversityLimit(articles: NewsArticle[], maxConsecutivePerSource = 2): NewsArticle[] {
  if (articles.length <= 1) return [...articles]

  // Group articles per source while keeping original order; a min-heap of each
  // queue's front index lets us pick the earliest allowed article in
  // O(n log sources) instead of splicing/findIndex over the whole array.
  const queues = new Map<string, DiversityQueue>()
  articles.forEach((article, index) => {
    let queue = queues.get(article.sourceId)
    if (!queue) {
      queue = { items: [], head: 0 }
      queues.set(article.sourceId, queue)
    }
    queue.items.push({ index, article })
  })

  const heap: HeapEntry[] = []
  for (const [source, queue] of queues) {
    heapPush(heap, { source, index: queue.items[0].index })
  }

  const result: NewsArticle[] = []
  let lastSource: string | undefined
  let consecutive = 0

  while (result.length < articles.length) {
    const front = heap[0]
    if (!front) break
    let chosenSource = front.source
    const violatesLimit =
      consecutive >= maxConsecutivePerSource &&
      front.source === lastSource

    if (violatesLimit) {
      const held = heapPop(heap) as HeapEntry
      const alternative = heap[0]
      if (alternative && alternative.source !== lastSource) {
        // Consume the earliest article from another source while keeping the
        // held source's queue in the heap for the next pick.
        const chosenEntry = heapPop(heap) as HeapEntry
        heapPush(heap, held)
        chosenSource = chosenEntry.source
      } else {
        heapPush(heap, held)
        heapPop(heap)
        chosenSource = held.source
      }
    } else {
      heapPop(heap)
    }

    const queue = queues.get(chosenSource) as DiversityQueue
    const chosen = queue.items[queue.head]
    queue.head += 1
    if (queue.head < queue.items.length) {
      heapPush(heap, { source: chosenSource, index: queue.items[queue.head].index })
    }

    result.push(chosen.article)
    if (chosenSource === lastSource) {
      consecutive += 1
    } else {
      lastSource = chosenSource
      consecutive = 1
    }
  }

  return result
}

/**
 * Deduplicates, scores and orders the whole corpus once. Callers that need
 * several filtered views of the same corpus (e.g. the daily briefing by
 * topic) must reuse this result instead of re-scoring every time.
 */
export function scoreFeedArticles(
  articles: NewsArticle[],
  profile: UserProfile,
  seenIds: Set<string> = new Set(),
  shuffleSeed?: string | number
): NewsArticle[] {
  const deduped = deduplicateArticles(articles)
  const context = createRankingContext(profile)
  const now = Date.now()
  const scored = deduped
    .map((a) => {
      const score = calculateArticleScore(a, profile, seenIds, now, context)
      return { ...a, score }
    })
    .filter((a) => a.score > 0)

  scored.sort((a, b) => (b.score || 0) - (a.score || 0))

  if (shuffleSeed !== undefined && String(shuffleSeed).length > 0) {
    return breakScoreTies(scored, shuffleSeed)
  }
  return scored
}

export interface RankAndFilterOptions {
  /** Set false when the caller reorders the result (e.g. feed mix) and will
   * apply diversity/photo rules itself, avoiding a wasted extra pass. */
  applyPolish?: boolean
}

export function rankAndFilterFeed(
  articles: NewsArticle[],
  profile: UserProfile,
  seenIds: Set<string> = new Set(),
  filterTopic?: string,
  filterLang?: string,
  onlyFollowed = false,
  shuffleSeed?: string | number,
  options: RankAndFilterOptions = {}
): NewsArticle[] {
  let filtered = scoreFeedArticles(articles, profile, seenIds, shuffleSeed)

  // Filter by topic if specified
  if (filterTopic && filterTopic !== 'all' && filterTopic !== 'paravoce') {
    const normTopic = filterTopic.toLowerCase().trim()
    filtered = filtered.filter((a) => {
      return Boolean(a.canonicalTopics && a.canonicalTopics.includes(normTopic as any))
    })
  }

  // Filter by language if specified
  if (filterLang) {
    filtered = filtered.filter((a) => a.language === filterLang)
  }

  // Filter by only followed
  if (onlyFollowed) {
    const followedSet = new Set(profile.followedSources || [])
    filtered = filtered.filter((a) => followedSet.has(a.sourceId))
  }

  if (options.applyPolish === false) return filtered

  // Apply diversity
  // Photo-first rule: each topic opens with an illustrated article when one exists.
  return ensureFirstOfTopicHasPhoto(applyDiversityLimit(filtered))
}

export function breakScoreTies<T extends NewsArticle>(articles: T[], seed: string | number): T[] {
  const grouped: T[][] = []
  let current: T[] = []
  let anchor = 0
  for (const item of articles) {
    const score = Number(item.score) || 0
    if (current.length === 0) {
      current.push(item)
      anchor = score
      continue
    }
    const tolerance = Math.max(0.02, Math.abs(anchor) * 0.08)
    if (Math.abs(score - anchor) <= tolerance) {
      current.push(item)
    } else {
      grouped.push(current)
      current = [item]
      anchor = score
    }
  }
  if (current.length > 0) grouped.push(current)
  const shuffled: T[] = []
  grouped.forEach((group, index) => {
    if (group.length <= 1) {
      shuffled.push(...group)
    } else {
      shuffled.push(...shuffleWithSeed(group, `${String(seed)}:${index}`))
    }
  })
  return shuffled
}
