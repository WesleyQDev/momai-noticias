// src/services/safe-url.ts
// Single entry point for article/site URLs that leave the extension UI or
// worker (anchors, window.open, shares, iframes, chat/widget payloads, embed
// checks). Only public http(s) URLs without embedded credentials are allowed;
// private network hosts are rejected to protect external surfaces and SSRF.
import { isPrivateNetworkUrl } from './url-safety.ts'

export function safeArticleUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null
  const trimmed = rawUrl.trim()
  if (!trimmed) return null

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return null
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
  if (parsed.username || parsed.password) return null

  const normalized = parsed.toString()
  if (isPrivateNetworkUrl(normalized)) return null
  return normalized
}
