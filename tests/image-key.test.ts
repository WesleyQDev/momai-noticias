import { describe, expect, it } from 'vitest'
import { buildImageResetKey } from '../src/services/image-key'

describe('buildImageResetKey', () => {
  it('changes whenever the article id, url or image changes', () => {
    const base = buildImageResetKey('a1', 'https://example.com/a', 'https://img/a.jpg')

    expect(buildImageResetKey('a1', 'https://example.com/a', 'https://img/a.jpg')).toBe(base)
    expect(buildImageResetKey('a2', 'https://example.com/a', 'https://img/a.jpg')).not.toBe(base)
    expect(buildImageResetKey('a1', 'https://example.com/b', 'https://img/a.jpg')).not.toBe(base)
    expect(buildImageResetKey('a1', 'https://example.com/a', 'https://img/b.jpg')).not.toBe(base)
  })
})
