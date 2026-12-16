// src/services/url-safety.ts
// Guards user/assistant supplied URLs from reaching private network targets
// (SSRF). The check is synchronous and fail-closed: unparseable URLs and
// non-web schemes are treated as unsafe. Hostnames are checked literally here;
// callers that perform network requests should also resolve DNS before
// fetching so a public name pointing to a private address is rejected.

const BLOCKED_HOST_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.home.arpa',
  '.lan',
  '.intranet',
  '.corp',
  '.private'
]

type IPv4Octets = [number, number, number, number]

function parseIPv4(host: string): IPv4Octets | null {
  const parts = host.split('.')
  if (parts.length !== 4) return null
  const nums: number[] = []
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null
    const n = Number(part)
    if (n < 0 || n > 255) return null
    nums.push(n)
  }
  return nums as IPv4Octets
}

function isPrivateIPv4(octets: IPv4Octets): boolean {
  const [a, b, c] = octets
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 100 && b >= 64 && b <= 127) return true // CGNAT 100.64.0.0/10
  if (a === 169 && b === 254) return true // link-local
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true
  if (a === 198 && (b === 18 || b === 19)) return true // benchmarking
  if (a === 198 && b === 51 && c === 100) return true // documentation
  if (a === 203 && b === 0 && c === 113) return true // documentation
  if (a >= 224) return true // multicast, reserved and broadcast
  return false
}

function parseIPv6(host: string): number[] | null {
  let value = host.toLowerCase()
  const zoneIndex = value.indexOf('%')
  if (zoneIndex !== -1) value = value.slice(0, zoneIndex)
  if (!value.includes(':')) return null

  // Embedded IPv4 tail (e.g. ::ffff:127.0.0.1) is represented as two groups.
  let tailGroups: number[] = []
  const lastColon = value.lastIndexOf(':')
  const tail = value.slice(lastColon + 1)
  if (tail.includes('.')) {
    const v4 = parseIPv4(tail)
    if (!v4) return null
    tailGroups = [(v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]]
    value = value.slice(0, lastColon + 1) + '0:0'
  }

  const halves = value.split('::')
  if (halves.length > 2) return null

  const parseGroups = (part: string): number[] | null => {
    if (!part) return []
    const groups: number[] = []
    for (const group of part.split(':')) {
      if (!/^[0-9a-f]{1,4}$/.test(group)) return null
      groups.push(parseInt(group, 16))
    }
    return groups
  }

  const left = parseGroups(halves[0])
  const right = halves.length === 2 ? parseGroups(halves[1]) : []
  if (!left || !right) return null

  let groups: number[]
  if (halves.length === 2) {
    const missing = 8 - (left.length + right.length)
    if (missing < 0) return null
    groups = [...left, ...new Array<number>(missing).fill(0), ...right]
  } else {
    if (left.length !== 8) return null
    groups = left
  }

  if (tail.includes('.') && tailGroups.length === 2) {
    groups[6] = tailGroups[0]
    groups[7] = tailGroups[1]
  }

  return groups
}

function ipv4FromLastGroups(groups: number[]): IPv4Octets {
  return [
    (groups[6] >> 8) & 0xff,
    groups[6] & 0xff,
    (groups[7] >> 8) & 0xff,
    groups[7] & 0xff
  ]
}

function isPrivateIPv6(groups: number[]): boolean {
  if (groups.length !== 8) return true
  const firstFiveZero =
    groups[0] === 0 && groups[1] === 0 && groups[2] === 0 && groups[3] === 0 && groups[4] === 0

  // IPv4-mapped (::ffff:0:0/96) and IPv4-compatible (::/96) addresses,
  // including :: and ::1.
  if (firstFiveZero && (groups[5] === 0xffff || groups[5] === 0)) {
    return isPrivateIPv4(ipv4FromLastGroups(groups))
  }

  // Unique local fc00::/7, link-local fe80::/10, deprecated site-local
  // fec0::/10 and multicast ff00::/8.
  if ((groups[0] & 0xfe00) === 0xfc00) return true
  if ((groups[0] & 0xffc0) === 0xfe80) return true
  if ((groups[0] & 0xffc0) === 0xfec0) return true
  if ((groups[0] & 0xff00) === 0xff00) return true

  return false
}

export function isPrivateIpAddress(host: string): boolean {
  const value = String(host || '')
    .trim()
    .replace(/^\[|\]$/g, '')
    .toLowerCase()
  if (!value) return true
  const v4 = parseIPv4(value)
  if (v4) return isPrivateIPv4(v4)
  if (value.includes(':')) {
    const v6 = parseIPv6(value)
    return v6 ? isPrivateIPv6(v6) : true
  }
  return true
}

export function isPrivateNetworkUrl(rawUrl: string): boolean {
  try {
    if (!rawUrl || typeof rawUrl !== 'string') return true
    const parsed = new URL(rawUrl.trim())
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return true
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
    if (!host) return true
    if (host === 'localhost' || host.endsWith('.localhost')) return true
    if (BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) return true

    const ipv4 = parseIPv4(host)
    if (ipv4) return isPrivateIPv4(ipv4)
    if (host.includes(':')) return isPrivateIpAddress(host)

    // Single-label names may resolve through a local search domain.
    if (!host.includes('.')) return true
    return false
  } catch {
    return true
  }
}
