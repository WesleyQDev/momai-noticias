import { describe, expect, it } from 'vitest'
import { isPrivateIpAddress, isPrivateNetworkUrl } from '../src/services/url-safety'

describe('isPrivateNetworkUrl', () => {
  it('flags localhost and local names', () => {
    expect(isPrivateNetworkUrl('http://localhost:8050/feed')).toBe(true)
    expect(isPrivateNetworkUrl('http://foo.localhost/feed')).toBe(true)
    expect(isPrivateNetworkUrl('https://printer.local/feed')).toBe(true)
    expect(isPrivateNetworkUrl('https://service.internal/feed')).toBe(true)
    expect(isPrivateNetworkUrl('http://intranet/feed')).toBe(true)
  })

  it('flags private and link-local IPv4 ranges', () => {
    expect(isPrivateNetworkUrl('http://127.0.0.1/feed')).toBe(true)
    expect(isPrivateNetworkUrl('http://10.1.2.3/feed')).toBe(true)
    expect(isPrivateNetworkUrl('http://100.64.0.1/feed')).toBe(true)
    expect(isPrivateNetworkUrl('http://100.127.255.254/feed')).toBe(true)
    expect(isPrivateNetworkUrl('http://100.128.0.1/feed')).toBe(false)
    expect(isPrivateNetworkUrl('http://172.16.0.9/feed')).toBe(true)
    expect(isPrivateNetworkUrl('http://172.32.0.9/feed')).toBe(false)
    expect(isPrivateNetworkUrl('http://192.168.1.10/feed')).toBe(true)
    expect(isPrivateNetworkUrl('http://169.254.1.1/feed')).toBe(true)
    expect(isPrivateNetworkUrl('http://2130706433/feed')).toBe(true)
    expect(isPrivateNetworkUrl('http://0x7f000001/feed')).toBe(true)
  })

  it('flags IPv6 loopback, unique-local, link-local and IPv4-mapped addresses', () => {
    expect(isPrivateNetworkUrl('http://[::1]:8050/feed')).toBe(true)
    expect(isPrivateNetworkUrl('http://[::]/feed')).toBe(true)
    expect(isPrivateNetworkUrl('http://[fd00::1]/feed')).toBe(true)
    expect(isPrivateNetworkUrl('http://[fe80::1]/feed')).toBe(true)
    expect(isPrivateNetworkUrl('http://[ff02::1]/feed')).toBe(true)
    expect(isPrivateNetworkUrl('http://[::ffff:127.0.0.1]/feed')).toBe(true)
    expect(isPrivateNetworkUrl('http://[::ffff:10.0.0.1]/feed')).toBe(true)
    expect(isPrivateNetworkUrl('http://[::ffff:8.8.8.8]/feed')).toBe(false)
  })

  it('allows public web addresses', () => {
    expect(isPrivateNetworkUrl('https://g1.globo.com/rss/g1/')).toBe(false)
    expect(isPrivateNetworkUrl('https://8.8.8.8/feed')).toBe(false)
  })

  it('fails closed for unparseable input and non-web schemes', () => {
    expect(isPrivateNetworkUrl('')).toBe(true)
    expect(isPrivateNetworkUrl('not a url')).toBe(true)
    expect(isPrivateNetworkUrl('http://')).toBe(true)
    expect(isPrivateNetworkUrl('javascript:alert(1)')).toBe(true)
    expect(isPrivateNetworkUrl('file:///etc/passwd')).toBe(true)
  })

  it('classifies DNS-resolved IP literals including IPv4-mapped IPv6', () => {
    expect(isPrivateIpAddress('127.0.0.1')).toBe(true)
    expect(isPrivateIpAddress('100.64.0.1')).toBe(true)
    expect(isPrivateIpAddress('::1')).toBe(true)
    expect(isPrivateIpAddress('::ffff:127.0.0.1')).toBe(true)
    expect(isPrivateIpAddress('8.8.8.8')).toBe(false)
    expect(isPrivateIpAddress('not-an-ip')).toBe(true)
  })
})
