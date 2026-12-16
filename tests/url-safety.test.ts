import { describe, expect, it } from 'vitest'
import { isPrivateNetworkUrl } from '../src/services/url-safety'

describe('isPrivateNetworkUrl', () => {
  it('flags localhost and local names', () => {
    expect(isPrivateNetworkUrl('http://localhost:8050/feed')).toBe(true)
    expect(isPrivateNetworkUrl('https://printer.local/feed')).toBe(true)
    expect(isPrivateNetworkUrl('https://service.internal/feed')).toBe(true)
  })

  it('flags private and link-local IPv4 ranges', () => {
    expect(isPrivateNetworkUrl('http://127.0.0.1/feed')).toBe(true)
    expect(isPrivateNetworkUrl('http://10.1.2.3/feed')).toBe(true)
    expect(isPrivateNetworkUrl('http://172.16.0.9/feed')).toBe(true)
    expect(isPrivateNetworkUrl('http://172.32.0.9/feed')).toBe(false)
    expect(isPrivateNetworkUrl('http://192.168.1.10/feed')).toBe(true)
    expect(isPrivateNetworkUrl('http://169.254.1.1/feed')).toBe(true)
  })

  it('flags IPv6 loopback and unique-local addresses', () => {
    expect(isPrivateNetworkUrl('http://[::1]:8050/feed')).toBe(true)
    expect(isPrivateNetworkUrl('http://[::]/feed')).toBe(true)
    expect(isPrivateNetworkUrl('http://[fd00::1]/feed')).toBe(true)
    expect(isPrivateNetworkUrl('http://[fe80::1]/feed')).toBe(true)
  })

  it('flags unspecified and loopback IPv4 addresses with mixed host casing', () => {
    expect(isPrivateNetworkUrl('http://0.0.0.0/feed')).toBe(true)
    expect(isPrivateNetworkUrl('http://127.255.255.254/feed')).toBe(true)
    expect(isPrivateNetworkUrl('HTTP://LOCALHOST/feed')).toBe(true)
    expect(isPrivateNetworkUrl('https://api.example.internal/feed')).toBe(true)
  })

  it('allows public web addresses', () => {
    expect(isPrivateNetworkUrl('https://g1.globo.com/rss/g1/')).toBe(false)
    expect(isPrivateNetworkUrl('https://8.8.8.8/feed')).toBe(false)
    expect(isPrivateNetworkUrl('https://172.15.255.255/feed')).toBe(false)
    expect(isPrivateNetworkUrl('https://192.169.0.1/feed')).toBe(false)
    expect(isPrivateNetworkUrl('https://[2001:4860:4860::8888]/feed')).toBe(false)
  })

  // Known gaps handled by T-NET (BE-01): IPv4-mapped IPv6, CGNAT and
  // fail-closed handling for malformed URLs.
  it.todo('flags IPv4-mapped IPv6, CGNAT and fails closed on malformed URLs (BE-01)')

  it('treats unparseable input as not private', () => {
    expect(isPrivateNetworkUrl('')).toBe(false)
    expect(isPrivateNetworkUrl('not a url')).toBe(false)
  })
})
