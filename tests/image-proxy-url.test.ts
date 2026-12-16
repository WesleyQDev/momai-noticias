import { beforeEach, describe, expect, it, vi } from 'vitest'

const hoisted = vi.hoisted(() => ({
  sdk: {
    locale: 'pt-BR',
    media: undefined as { proxyUrl?: (remoteUrl: string) => string } | undefined
  }
}))

vi.mock('momai:sdk', () => ({ default: hoisted.sdk }))

import { getProxiedImageUrl } from '../src/services/image-proxy-url'

const WP_THUMB = 'https://example.com/wp-content/uploads/2024/foto-340x191.jpg'
const WP_UPGRADED = 'https://example.com/wp-content/uploads/2024/foto.jpg'
const UOL_THUMB = 'https://imguol.com.br/media/foto_v2_142x100.jpg'
const UOL_UPGRADED = 'https://imguol.com.br/media/foto_v2_900x506.jpg'

function proxyUrl(remoteUrl: string): string {
  return `http://127.0.0.1:8050/media/image-proxy?url=${encodeURIComponent(remoteUrl)}`
}

describe('getProxiedImageUrl', () => {
  beforeEach(() => {
    hoisted.sdk.media = undefined
  })

  it('returns undefined for empty or invalid urls', () => {
    expect(getProxiedImageUrl()).toBeUndefined()
    expect(getProxiedImageUrl('')).toBeUndefined()
    expect(getProxiedImageUrl('   ')).toBeUndefined()
    expect(getProxiedImageUrl('not-a-url')).toBeUndefined()
    expect(getProxiedImageUrl('/relative/foto.jpg')).toBeUndefined()
    expect(getProxiedImageUrl('ftp://example.com/foto.jpg')).toBeUndefined()
    expect(getProxiedImageUrl('data:image/png;base64,AAAA')).toBeUndefined()
    expect(getProxiedImageUrl('javascript:alert(1)')).toBeUndefined()
  })

  it('rejects private-network and credential-bearing image urls', () => {
    const spy = vi.fn(proxyUrl)
    hoisted.sdk.media = { proxyUrl: spy }
    const privateUrls = [
      'http://127.0.0.1/foto.jpg',
      'http://localhost/foto.jpg',
      'http://192.168.1.5/foto.jpg',
      'http://10.0.0.2/foto.jpg',
      'http://[::1]/foto.jpg',
      'http://[::ffff:127.0.0.1]/foto.jpg',
      'http://100.64.0.1/foto.jpg',
      'http://printer.local/foto.jpg'
    ]
    for (const url of privateUrls) {
      expect(getProxiedImageUrl(url)).toBeUndefined()
    }
    expect(getProxiedImageUrl('https://user:pass@example.com/foto.jpg')).toBeUndefined()
    expect(spy).not.toHaveBeenCalled()
  })

  it('accepts uppercase http(s) schemes', () => {
    expect(getProxiedImageUrl('HTTPS://example.com/foto.jpg')).toBe('HTTPS://example.com/foto.jpg')
    expect(getProxiedImageUrl('HTTP://example.com/foto.jpg')).toBe('HTTP://example.com/foto.jpg')

    const spy = vi.fn(proxyUrl)
    hoisted.sdk.media = { proxyUrl: spy }
    expect(getProxiedImageUrl('HTTPS://example.com/foto.jpg')).toBe(proxyUrl('HTTPS://example.com/foto.jpg'))
    expect(spy).toHaveBeenCalledWith('HTTPS://example.com/foto.jpg')
  })

  it('returns the upgraded raw url when the host has no media namespace', () => {
    hoisted.sdk.media = undefined
    expect(getProxiedImageUrl(WP_THUMB)).toBe(WP_UPGRADED)
    expect(getProxiedImageUrl(UOL_THUMB)).toBe(UOL_UPGRADED)
  })

  it('returns the upgraded raw url when media.proxyUrl is missing (old host)', () => {
    hoisted.sdk.media = {}
    expect(getProxiedImageUrl(WP_THUMB)).toBe(WP_UPGRADED)
  })

  it('proxies the upgraded url when sdk.media.proxyUrl exists', () => {
    const spy = vi.fn(proxyUrl)
    hoisted.sdk.media = { proxyUrl: spy }

    expect(getProxiedImageUrl(WP_THUMB)).toBe(proxyUrl(WP_UPGRADED))
    expect(spy).toHaveBeenCalledWith(WP_UPGRADED)
    expect(spy).not.toHaveBeenCalledWith(WP_THUMB)

    spy.mockClear()
    expect(getProxiedImageUrl(UOL_THUMB)).toBe(proxyUrl(UOL_UPGRADED))
    expect(spy).toHaveBeenCalledWith(UOL_UPGRADED)
  })

  it('falls back to the upgraded raw url when proxyUrl throws', () => {
    hoisted.sdk.media = {
      proxyUrl: () => {
        throw new Error('proxy unavailable')
      }
    }
    expect(getProxiedImageUrl(WP_THUMB)).toBe(WP_UPGRADED)
    expect(getProxiedImageUrl(UOL_THUMB)).toBe(UOL_UPGRADED)
  })

  it('can keep an explicit low-res fallback thumbnail when asked', () => {
    const spy = vi.fn(proxyUrl)
    hoisted.sdk.media = { proxyUrl: spy }

    expect(getProxiedImageUrl(UOL_THUMB, { skipUpgrade: true })).toBe(proxyUrl(UOL_THUMB))
    expect(spy).toHaveBeenCalledWith(UOL_THUMB)
  })
})
