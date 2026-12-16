// src/services/image-key.ts
// Stable identity for an article photo attempt. When the id, URL or image
// source changes, the key changes and a previously broken image gets a retry.
export function buildImageResetKey(
  id?: string,
  url?: string,
  image?: string
): string {
  return `${id ?? ''}::${url ?? ''}::${image ?? ''}`
}
