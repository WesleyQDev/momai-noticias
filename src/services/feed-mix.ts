// src/services/feed-mix.ts
// Monta o feed como um mix: a maior parte do que o usuário já demonstrou gostar
// (personal), uma fatia das fontes que ele segue (variety) e uma cota fixa de
// exploração (explore) para descobrir interesses novos — o mesmo princípio de
// ε-exploração usado em bandits de recomendação de notícias.
import type { NewsArticle, UserProfile } from './types'
import { extractInterestTerms } from './interest-terms.ts'
import { breakScoreTies } from './ranking.ts'

export type FeedPool = 'personal' | 'variety' | 'explore'

export interface FeedShares {
  personal: number
  variety: number
  explore: number
}

export const DEFAULT_FEED_SHARES: FeedShares = {
  personal: 0.55,
  variety: 0.3,
  explore: 0.15
}

export interface FeedMixOptions {
  pageSize?: number
  shares?: FeedShares
  seed?: string | number
}

export interface FeedMixResult {
  articles: NewsArticle[]
  counts: Record<FeedPool, number>
}

interface FeedMixContext {
  interests: Set<string>
  followedSources: Set<string>
}

function createFeedMixContext(profile: UserProfile): FeedMixContext {
  const interests = new Set<string>()
  if (Array.isArray(profile.interests)) {
    for (const topic of profile.interests) if (typeof topic === 'string') interests.add(topic)
  }
  const followedSources = new Set<string>()
  if (Array.isArray(profile.followedSources)) {
    for (const sourceId of profile.followedSources) {
      if (typeof sourceId === 'string') followedSources.add(sourceId)
    }
  }
  return { interests, followedSources }
}

export function hasLearnedAffinity(article: NewsArticle, profile: UserProfile): boolean {
  if ((profile.affinityBySource?.[article.sourceId] || 0) > 0) return true

  for (const topic of article.canonicalTopics || []) {
    if ((profile.affinityByTopic?.[topic] || 0) > 0) return true
  }

  const terms = extractInterestTerms(article.title)
  for (const term of terms) {
    if ((profile.affinityByTerm?.[term] || 0) > 0) return true
  }

  return false
}

function hasLearnedAffinityWithTerms(
  article: NewsArticle,
  profile: UserProfile,
  terms?: string[]
): boolean {
  if ((profile.affinityBySource?.[article.sourceId] || 0) > 0) return true

  for (const topic of article.canonicalTopics || []) {
    if ((profile.affinityByTopic?.[topic] || 0) > 0) return true
  }

  for (const term of terms ?? extractInterestTerms(article.title)) {
    if ((profile.affinityByTerm?.[term] || 0) > 0) return true
  }

  return false
}

// personal: interesse marcado ou afinidade aprendida (fonte, tema ou assunto)
// variety: outra fonte que o usuário segue (amplia dentro do que ele já segue)
// explore: fora do perfil — é a cota que descobre gostos novos
export function classifyFeedPool(
  article: NewsArticle,
  profile: UserProfile,
  context: FeedMixContext = createFeedMixContext(profile)
): FeedPool {
  if ((article.canonicalTopics || []).some((topic) => context.interests.has(topic))) return 'personal'
  if (hasLearnedAffinityWithTerms(article, profile)) return 'personal'
  if (context.followedSources.has(article.sourceId)) return 'variety'
  return 'explore'
}

interface PoolCursor {
  items: NewsArticle[]
  selected: Uint8Array
  // Disjoint-set "next index" over candidates that are still allowed; a
  // candidate disallowed by the monotonic quotas never becomes allowed again.
  parent: number[]
  head: number
  remaining: number
  exhaustedAllowed: boolean
}

function createPoolCursor(items: NewsArticle[]): PoolCursor {
  const parent = Array.from({ length: items.length + 1 }, (_, index) => index)
  return {
    items,
    selected: new Uint8Array(items.length),
    parent,
    head: 0,
    remaining: items.length,
    exhaustedAllowed: false
  }
}

function dsuFind(parent: number[], index: number): number {
  let root = index
  while (parent[root] !== root) root = parent[root]
  let current = index
  while (parent[current] !== current) {
    const next = parent[current]
    parent[current] = root
    current = next
  }
  return root
}

function dsuRemove(parent: number[], index: number): void {
  parent[index] = dsuFind(parent, index + 1)
}

// Smooth weighted round-robin: distributes the pools proportionally from the
// very first page, and simply fills with whatever is left when a pool runs dry.
function interleavePools(
  pools: Record<FeedPool, NewsArticle[]>,
  shares: FeedShares,
  pageSize: number
): FeedMixResult {
  const keys: FeedPool[] = ['personal', 'variety', 'explore']
  const totalWeight = Math.max(0.0001, keys.reduce((sum, key) => sum + shares[key], 0))
  const current: Record<FeedPool, number> = { personal: 0, variety: 0, explore: 0 }
  const counts: Record<FeedPool, number> = { personal: 0, variety: 0, explore: 0 }
  const articles: NewsArticle[] = []
  const cursors: Record<FeedPool, PoolCursor> = {
    personal: createPoolCursor(pools.personal),
    variety: createPoolCursor(pools.variety),
    explore: createPoolCursor(pools.explore)
  }

  // Soft quotas per page: no single feed or subject should fill the list.
  const MAX_PER_SOURCE = 3
  const MAX_PER_TOPIC = 4
  const sourceUsage = new Map<string, number>()
  const topicUsage = new Map<string, number>()

  const topicOf = (item: NewsArticle) => item.canonicalTopics?.[0] || 'geral'
  const recordUsage = (chosen: NewsArticle): void => {
    sourceUsage.set(chosen.sourceId, (sourceUsage.get(chosen.sourceId) || 0) + 1)
    const topic = topicOf(chosen)
    topicUsage.set(topic, (topicUsage.get(topic) || 0) + 1)
  }

  const takeFrom = (cursor: PoolCursor): NewsArticle | null => {
    if (cursor.remaining === 0) return null

    if (!cursor.exhaustedAllowed) {
      for (;;) {
        const index = dsuFind(cursor.parent, 0)
        if (index >= cursor.items.length) {
          cursor.exhaustedAllowed = true
          break
        }
        const item = cursor.items[index]
        const allowed =
          (sourceUsage.get(item.sourceId) || 0) < MAX_PER_SOURCE &&
          (topicUsage.get(topicOf(item)) || 0) < MAX_PER_TOPIC
        if (allowed) {
          cursor.selected[index] = 1
          cursor.remaining -= 1
          dsuRemove(cursor.parent, index)
          recordUsage(item)
          return item
        }
        // Quotas only increase, so this item can never become allowed again;
        // leave it in the original order for the fallback queue below.
        dsuRemove(cursor.parent, index)
      }
    }

    while (cursor.head < cursor.items.length && cursor.selected[cursor.head]) {
      cursor.head += 1
    }
    if (cursor.head >= cursor.items.length) return null
    const index = cursor.head
    cursor.head += 1
    const chosen = cursor.items[index]
    cursor.selected[index] = 1
    cursor.remaining -= 1
    recordUsage(chosen)
    return chosen
  }

  while (articles.length < pageSize) {
    let best: FeedPool | null = null

    for (const key of keys) {
      if (cursors[key].remaining === 0) {
        current[key] = 0
        continue
      }
      current[key] += shares[key]
      if (best === null || current[key] > current[best]) best = key
    }

    if (!best) break
    current[best] -= totalWeight

    const chosen = takeFrom(cursors[best])
    if (!chosen) break
    articles.push(chosen)
    counts[best] += 1
  }

  return { articles, counts }
}

export function buildFeedMix(
  ranked: NewsArticle[],
  profile: UserProfile,
  _seenIds: Set<string> = new Set(),
  options: FeedMixOptions = {}
): FeedMixResult {
  const shares = options.shares || DEFAULT_FEED_SHARES
  const pageSize = Math.max(1, Math.floor(Number(options.pageSize) || ranked.length || 1))

  const pools: Record<FeedPool, NewsArticle[]> = { personal: [], variety: [], explore: [] }
  const context = createFeedMixContext(profile)
  for (const article of ranked) {
    pools[classifyFeedPool(article, profile, context)].push(article)
  }

  if (options.seed !== undefined && String(options.seed).length > 0) {
    const base = String(options.seed)
    pools.personal = breakScoreTies(pools.personal, `${base}:personal`)
    pools.variety = breakScoreTies(pools.variety, `${base}:variety`)
    pools.explore = breakScoreTies(pools.explore, `${base}:explore`)
  }

  return interleavePools(pools, shares, pageSize)
}

interface ListContext {
  head: LinkedListNode | null
}

interface LinkedListNode {
  article: NewsArticle
  prev: LinkedListNode | null
  next: LinkedListNode | null
}

function buildLinkedList(articles: NewsArticle[]): ListContext {
  const context: ListContext = { head: null }
  let tail: LinkedListNode | null = null
  for (const article of articles) {
    const node: LinkedListNode = { article, prev: tail, next: null }
    if (tail) tail.next = node
    else context.head = node
    tail = node
  }
  return context
}

function moveNodeBefore(
  list: ListContext,
  target: LinkedListNode,
  node: LinkedListNode
): void {
  if (node.prev) node.prev.next = node.next
  else list.head = node.next
  if (node.next) node.next.prev = node.prev

  node.prev = target.prev
  node.next = target
  if (target.prev) target.prev.next = node
  else list.head = node
  target.prev = node
}

function linkedListToArray(list: ListContext): NewsArticle[] {
  const result: NewsArticle[] = []
  let node = list.head
  while (node) {
    result.push(node.article)
    node = node.next
  }
  return result
}

// First news of every topic must carry a photo: when a topic first appears
// without one, the nearest later article of the same topic that has a photo
// takes that slot. Topics with no photo at all keep their order.
// Implemented over a linked list so moving an item is O(lookahead), not an
// O(n) array splice per topic.
export function ensureFirstOfTopicHasPhoto(articles: NewsArticle[], maxLookahead = 8): NewsArticle[] {
  if (articles.length <= 1) return [...articles]
  const list = buildLinkedList(articles)
  const seen = new Set<string>()
  let current = list.head

  while (current) {
    const topic = current.article.canonicalTopics?.[0] || 'geral'
    if (seen.has(topic)) {
      current = current.next
      continue
    }
    seen.add(topic)
    if (current.article.image) {
      current = current.next
      continue
    }

    let candidate = current.next
    let steps = 0
    let photo: LinkedListNode | null = null
    while (candidate && steps < maxLookahead) {
      const topicMatches =
        (candidate.article.canonicalTopics?.[0] || 'geral') === topic ||
        Boolean(candidate.article.canonicalTopics && candidate.article.canonicalTopics.includes(topic as any))
      if (topicMatches && candidate.article.image) {
        photo = candidate
        break
      }
      candidate = candidate.next
      steps += 1
    }
    if (photo) {
      moveNodeBefore(list, current, photo)
      // `current` is now at the next index; keep iterating from it.
      // The topic was marked seen, so the next iteration advances past it.
      continue
    }
    current = current.next
  }

  return linkedListToArray(list)
}

// Avoids two articles about the same primary topic back to back (MMR-lite):
// looks ahead for a different topic and swaps it into place. Linked-list
// moves avoid O(n²) array splices on long feeds.
export function spreadSameCategory(articles: NewsArticle[], maxLookahead = 6): NewsArticle[] {
  if (articles.length <= 1) return [...articles]
  const list = buildLinkedList(articles)
  let current = list.head?.next ?? null

  while (current) {
    const previous = current.prev
    if (!previous) break
    const previousTopic = previous.article.canonicalTopics?.[0]
    if (!previousTopic) {
      current = current.next
      continue
    }
    if (current.article.canonicalTopics?.[0] !== previousTopic) {
      current = current.next
      continue
    }

    let candidate = current.next
    let steps = 0
    let moved: LinkedListNode | null = null
    while (candidate && steps < maxLookahead) {
      if (candidate.article.canonicalTopics?.[0] !== previousTopic) {
        moved = candidate
        break
      }
      candidate = candidate.next
      steps += 1
    }
    if (!moved) {
      current = current.next
      continue
    }

    moveNodeBefore(list, current, moved)
    // `moved` is now at the previous index and `current` at the next one;
    // keeping `current` matches an index increment over the resulting array.
    continue
  }

  return linkedListToArray(list)
}
