// src/services/lru-cache.ts
// Bounded in-memory cache with least-recently-used eviction. Backed by a Map,
// whose iteration order is insertion order: reads and writes re-insert the
// entry so the first key is always the least recently used one.
//
// UI-18: the feed pagination caches (per-topic first pages and per-page
// article lists) grew without bound for the whole session. This helper caps
// them while keeping the eviction/refetch semantics identical to a miss.

export class LruCache<K, V> {
  private readonly entries = new Map<K, V>()
  readonly maxEntries: number

  constructor(maxEntries: number) {
    this.maxEntries = Math.max(0, Math.floor(Number(maxEntries)) || 0)
  }

  get size(): number {
    return this.entries.size
  }

  /** Returns the value and marks the entry as most recently used. */
  get(key: K): V | undefined {
    if (!this.entries.has(key)) return undefined
    const value = this.entries.get(key) as V
    this.entries.delete(key)
    this.entries.set(key, value)
    return value
  }

  has(key: K): boolean {
    return this.entries.has(key)
  }

  /**
   * Inserts or refreshes an entry, evicting least-recently-used entries while
   * the cache exceeds its bound. Returns the evicted keys so callers can drop
   * dependent entries (e.g. pages belonging to an evicted topic).
   */
  set(key: K, value: V): K[] {
    if (this.maxEntries === 0) {
      this.entries.delete(key)
      return [key]
    }
    if (this.entries.has(key)) this.entries.delete(key)
    this.entries.set(key, value)

    const evicted: K[] = []
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value as K | undefined
      if (oldest === undefined) break
      this.entries.delete(oldest)
      evicted.push(oldest)
    }
    return evicted
  }

  delete(key: K): boolean {
    return this.entries.delete(key)
  }

  /** Removes every entry matching the predicate; returns how many were dropped. */
  deleteWhere(predicate: (key: K) => boolean): number {
    let removed = 0
    for (const key of [...this.entries.keys()]) {
      if (predicate(key)) {
        this.entries.delete(key)
        removed += 1
      }
    }
    return removed
  }

  clear(): void {
    this.entries.clear()
  }

  /** Keys from least to most recently used. */
  keys(): K[] {
    return [...this.entries.keys()]
  }
}
