// src/services/image-proxy-url.ts
// Renderer-only: resolves the URL actually shown in an <img> through the
// host local image proxy when the host exposes one. Raw URLs stay untouched
// in feed_cache/saved_articles/runtime state; this only affects rendering.
// Kept separate from image-utils.ts because that file is bundled into the
// Node runtime worker, which has no access to 'momai:sdk'.
import sdk from 'momai:sdk'
import { upgradeImageUrl } from './image-utils'
import { isPrivateNetworkUrl } from './url-safety.ts'

function isSafeImageUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    if (!parsed.hostname) return false
    if (parsed.username || parsed.password) return false
    return !isPrivateNetworkUrl(rawUrl)
  } catch {
    return false
  }
}

export interface ProxiedImageOptions {
  /** Keep provider thumbnail dimensions instead of applying the HD upgrader. */
  skipUpgrade?: boolean
}

export function getProxiedImageUrl(
  rawUrl?: string,
  options: ProxiedImageOptions = {}
): string | undefined {
  if (!rawUrl || typeof rawUrl !== 'string') return undefined
  const candidate = rawUrl.trim()
  if (!isSafeImageUrl(candidate)) return undefined
  const prepared = options.skipUpgrade ? candidate : upgradeImageUrl(candidate)
  if (!prepared || !isSafeImageUrl(prepared)) return undefined
  try {
    const proxyUrl = sdk.media?.proxyUrl
    if (typeof proxyUrl === 'function') {
      return proxyUrl(prepared) || prepared
    }
  } catch {
    return prepared
  }
  return prepared
}
