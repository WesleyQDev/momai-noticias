import { describe, expect, it } from 'vitest'
import { isImageCached, markImageCached } from '../src/services/image-cache'

describe('image-cache session tracking', () => {
  it('reports unknown, empty and missing image urls as not cached', () => {
    expect(isImageCached(undefined)).toBe(false)
    expect(isImageCached('')).toBe(false)
    expect(isImageCached('https://cache.example/unknown.jpg')).toBe(false)
  })

  it('marks decoded image urls as cached and ignores empty values', () => {
    const url = 'https://cache.example/decoded.jpg'
    expect(isImageCached(url)).toBe(false)

    markImageCached(url)
    expect(isImageCached(url)).toBe(true)

    markImageCached(undefined)
    markImageCached('')
    expect(isImageCached(undefined)).toBe(false)
    expect(isImageCached('')).toBe(false)
  })
})
