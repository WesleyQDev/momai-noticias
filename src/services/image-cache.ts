// src/services/image-cache.ts
// In-memory set of image URLs successfully decoded in this session.
// Prevents pop-in and re-flicker on tab switches and re-renders.
//
// UI-18: the set is bounded with LRU eviction. Insertion order doubles as
// recency order — hits and re-marks move the URL to the newest end — and the
// oldest entries are dropped once MAX_CACHED_IMAGE_URLS is exceeded, so a
// long session decoding thousands of thumbnails cannot grow it forever.

export const MAX_CACHED_IMAGE_URLS = 500

export const loadedImageUrls = new Set<string>()

export function isImageCached(url?: string): boolean {
  if (!url || !loadedImageUrls.has(url)) return false
  // Refresh recency so frequently shown images survive eviction.
  loadedImageUrls.delete(url)
  loadedImageUrls.add(url)
  return true
}

export function markImageCached(url?: string): void {
  if (!url) return
  if (loadedImageUrls.has(url)) loadedImageUrls.delete(url)
  loadedImageUrls.add(url)
  while (loadedImageUrls.size > MAX_CACHED_IMAGE_URLS) {
    const oldest = loadedImageUrls.values().next().value as string | undefined
    if (oldest === undefined) break
    loadedImageUrls.delete(oldest)
  }
}

export function clearImageCache(): void {
  loadedImageUrls.clear()
}
