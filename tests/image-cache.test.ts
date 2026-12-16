import { beforeEach, describe, expect, it } from 'vitest'
import {
  MAX_CACHED_IMAGE_URLS,
  clearImageCache,
  isImageCached,
  loadedImageUrls,
  markImageCached
} from '../src/services/image-cache'

describe('image-cache LRU bound (UI-18)', () => {
  beforeEach(() => {
    clearImageCache()
  })

  it('evicts oldest urls once the cap is exceeded', () => {
    for (let i = 0; i < MAX_CACHED_IMAGE_URLS + 5; i++) {
      markImageCached(`https://example.com/img-${i}.jpg`)
    }

    expect(loadedImageUrls.size).toBe(MAX_CACHED_IMAGE_URLS)
    expect(isImageCached('https://example.com/img-0.jpg')).toBe(false)
    expect(isImageCached('https://example.com/img-4.jpg')).toBe(false)
    expect(isImageCached('https://example.com/img-5.jpg')).toBe(true)
    expect(isImageCached(`https://example.com/img-${MAX_CACHED_IMAGE_URLS + 4}.jpg`)).toBe(true)
  })

  it('a cache hit refreshes recency and protects the url from eviction', () => {
    markImageCached('https://example.com/hot.jpg')
    for (let i = 0; i < MAX_CACHED_IMAGE_URLS - 1; i++) {
      markImageCached(`https://example.com/img-${i}.jpg`)
    }
    // The cache is exactly full and hot.jpg is the oldest entry; a hit makes it newest.
    expect(loadedImageUrls.size).toBe(MAX_CACHED_IMAGE_URLS)
    expect(isImageCached('https://example.com/hot.jpg')).toBe(true)

    markImageCached('https://example.com/newest.jpg')

    expect(isImageCached('https://example.com/hot.jpg')).toBe(true)
    expect(isImageCached('https://example.com/img-0.jpg')).toBe(false)
  })

  it('re-marking an existing url does not grow the cache', () => {
    markImageCached('https://example.com/a.jpg')
    markImageCached('https://example.com/a.jpg')
    expect(loadedImageUrls.size).toBe(1)
  })

  it('ignores empty urls', () => {
    markImageCached(undefined)
    markImageCached('')
    expect(loadedImageUrls.size).toBe(0)
    expect(isImageCached(undefined)).toBe(false)
    expect(isImageCached('')).toBe(false)
  })

  it('clearImageCache empties the cache', () => {
    markImageCached('https://example.com/a.jpg')
    clearImageCache()
    expect(loadedImageUrls.size).toBe(0)
    expect(isImageCached('https://example.com/a.jpg')).toBe(false)
  })
})
