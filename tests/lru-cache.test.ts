import { describe, expect, it } from 'vitest'
import { LruCache } from '../src/services/lru-cache'

describe('LruCache (UI-18)', () => {
  it('evicts the least recently used entry beyond the bound', () => {
    const cache = new LruCache<string, number>(3)
    cache.set('a', 1)
    cache.set('b', 2)
    cache.set('c', 3)

    const evicted = cache.set('d', 4)

    expect(evicted).toEqual(['a'])
    expect(cache.size).toBe(3)
    expect(cache.get('a')).toBeUndefined()
    expect(cache.keys()).toEqual(['b', 'c', 'd'])
  })

  it('refreshes recency on get so hot entries survive eviction', () => {
    const cache = new LruCache<string, number>(3)
    cache.set('a', 1)
    cache.set('b', 2)
    cache.set('c', 3)

    expect(cache.get('a')).toBe(1)
    cache.set('d', 4)

    expect(cache.get('a')).toBe(1)
    expect(cache.get('b')).toBeUndefined()
  })

  it('re-setting an existing key refreshes it without growing the cache', () => {
    const cache = new LruCache<string, number>(2)
    cache.set('a', 1)
    cache.set('b', 2)

    const evicted = cache.set('a', 10)

    expect(evicted).toEqual([])
    expect(cache.size).toBe(2)
    expect(cache.get('a')).toBe(10)
    cache.set('c', 3)
    expect(cache.get('b')).toBeUndefined()
    expect(cache.get('a')).toBe(10)
  })

  it('stores nothing when the bound is zero', () => {
    const cache = new LruCache<string, number>(0)
    expect(cache.set('a', 1)).toEqual(['a'])
    expect(cache.size).toBe(0)
    expect(cache.get('a')).toBeUndefined()
  })

  it('deleteWhere drops only matching keys (topic-scoped page cleanup)', () => {
    const cache = new LruCache<string, number>(10)
    cache.set('economia:1', 1)
    cache.set('economia:2', 2)
    cache.set('tecnologia:1', 3)

    const removed = cache.deleteWhere((key) => key === 'economia' || key.startsWith('economia:'))

    expect(removed).toBe(2)
    expect(cache.keys()).toEqual(['tecnologia:1'])
  })

  it('clear empties the cache', () => {
    const cache = new LruCache<string, number>(2)
    cache.set('a', 1)
    cache.clear()
    expect(cache.size).toBe(0)
    expect(cache.keys()).toEqual([])
  })
})
