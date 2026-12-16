// src/services/feed-parser.ts
import { createHash } from 'node:crypto'
import { XMLParser } from 'fast-xml-parser'
import type { NewsArticle, FeedSource } from './types'
import { classifyTextToTopics } from './categories.ts'
import { isPrivateNetworkUrl } from './url-safety.ts'

export const MAX_FEED_ITEMS = 200
export const MAX_FEED_XML_BYTES = 5 * 1024 * 1024

export function sanitizeUrl(rawUrl: string): string {
  if (!rawUrl || typeof rawUrl !== 'string') return ''
  try {
    const unescaped = rawUrl.split('&amp;').join('&').trim()
    const parsed = new URL(unescaped)
    // Article links are opened in the in-app reader and in external windows:
    // anything that is not a web URL (javascript:, data:, file:) is dropped.
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return ''
    // Never leak embedded credentials through persisted links or hrefs.
    parsed.username = ''
    parsed.password = ''
    const trackingParams = [
      'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
      'fbclid', 'gclid', 'msclkid', 'mc_cid', 'mc_eid', '_ga', '_gl', 'ref'
    ]
    for (const param of trackingParams) {
      parsed.searchParams.delete(param)
      parsed.searchParams.delete(`amp;${param}`)
    }
    let clean = parsed.toString()
    if (clean.endsWith('?')) clean = clean.slice(0, -1)
    return clean
  } catch {
    // Fail closed: relative, protocol-relative and malformed URLs cannot be
    // safely opened without a trusted base and are dropped.
    return ''
  }
}

const HTML_ENTITIES: Record<string, string> = {
  '&nbsp;': ' ',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&atilde;': 'ã',
  '&Atilde;': 'Ã',
  '&ccedil;': 'ç',
  '&Ccedil;': 'Ç',
  '&eacute;': 'é',
  '&Eacute;': 'É',
  '&aacute;': 'á',
  '&Aacute;': 'Á',
  '&iacute;': 'í',
  '&Iacute;': 'Í',
  '&oacute;': 'ó',
  '&Oacute;': 'Ó',
  '&uacute;': 'ú',
  '&Uacute;': 'Ú',
  '&acirc;': 'â',
  '&Acirc;': 'Â',
  '&ecirc;': 'ê',
  '&Ecirc;': 'Ê',
  '&icirc;': 'î',
  '&Icirc;': 'Î',
  '&ocirc;': 'ô',
  '&Ocirc;': 'Ô',
  '&ucirc;': 'û',
  '&Ucirc;': 'Û',
  '&otilde;': 'õ',
  '&Otilde;': 'Õ',
  '&agrave;': 'à',
  '&Agrave;': 'À',
  '&ordm;': 'º',
  '&ordf;': 'ª',
  '&bull;': '•',
  '&hellip;': '...',
  '&ndash;': '–',
  '&mdash;': '—',
  '&lsquo;': '‘',
  '&rsquo;': '’',
  '&ldquo;': '“',
  '&rdquo;': '”'
}

function decodeNumericEntity(codePoint: number): string {
  if (!Number.isInteger(codePoint) || codePoint < 0 || codePoint > 0x10ffff) return ''
  if (codePoint >= 0xd800 && codePoint <= 0xdfff) return ''
  try {
    return String.fromCodePoint(codePoint)
  } catch {
    return ''
  }
}

export function stripHtml(htmlStr: string): string {
  if (!htmlStr || typeof htmlStr !== 'string') return ''
  let clean = htmlStr
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, ' ')

  for (const [entity, replacement] of Object.entries(HTML_ENTITIES)) {
    clean = clean.split(entity).join(replacement)
  }

  // Handle decimal &#227; and hex &#xE3; entities, including code points
  // above the BMP (e.g. emoji).
  clean = clean
    .replace(/&#(\d+);/g, (_, dec) => decodeNumericEntity(parseInt(dec, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => decodeNumericEntity(parseInt(hex, 16)))

  // Strip media and formatting tags that may have been entity-escaped (e.g. &lt;img ...&gt;)
  clean = clean.replace(/<\/?(img|picture|source|figure|figcaption|a|p|div|span|br|iframe)[^>]*>/gi, ' ')
  clean = clean.replace(/\s+/g, ' ').trim()

  return clean
}

import { upgradeImageUrl } from './image-utils.ts'
export { upgradeImageUrl }

function resolveImageUrl(rawUrl: string, baseUrl?: string): string | undefined {
  if (!rawUrl || typeof rawUrl !== 'string') return undefined
  const trimmed = rawUrl.trim().replace(/&amp;/g, '&')
  if (!trimmed) return undefined
  if (/^(?:data|javascript|vbscript|file|blob):/i.test(trimmed)) return undefined
  try {
    let parsed: URL
    if (trimmed.startsWith('//')) {
      parsed = baseUrl ? new URL(trimmed, baseUrl) : new URL(`https:${trimmed}`)
    } else if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
      parsed = new URL(trimmed)
    } else if (baseUrl) {
      parsed = new URL(trimmed, baseUrl)
    } else {
      return undefined
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined
    if (!parsed.hostname) return undefined
    if (parsed.username || parsed.password) return undefined
    const resolved = parsed.toString()
    if (isPrivateNetworkUrl(resolved)) return undefined
    return resolved
  } catch {
    return undefined
  }
}

function upgradeResolvedImageUrl(url: string, baseUrl?: string): string | undefined {
  const resolved = resolveImageUrl(url, baseUrl)
  return resolved ? upgradeImageUrl(resolved) : undefined
}

export function extractMediaImage(
  mediaContent: any,
  mediaThumbnail: any,
  enclosure: any,
  rawSummary: string,
  baseUrl?: string
): string | undefined {
  // 1. media:content (array or single object)
  if (mediaContent) {
    const list = Array.isArray(mediaContent) ? mediaContent : [mediaContent]
    const imageItems = list.filter((m: any) => {
      const type = String(m?.['@_type'] || '')
      const medium = String(m?.['@_medium'] || '')
      const url = extractStringValue(m?.['@_url'] || m?.['@_href'] || m?.['#text'] || '')
      if (!url) return false
      if (medium === 'video' || medium === 'audio') return false
      if (type.startsWith('video/') || type.startsWith('audio/')) return false
      return true
    })
    if (imageItems.length > 0) {
      imageItems.sort((a: any, b: any) => {
        const wA = parseInt(a?.['@_width'] || '0', 10) || 0
        const wB = parseInt(b?.['@_width'] || '0', 10) || 0
        return wB - wA
      })
      const url = extractStringValue(
        imageItems[0]?.['@_url'] || imageItems[0]?.['@_href'] || imageItems[0]?.['#text'] || ''
      )
      if (url) {
        const upgraded = upgradeResolvedImageUrl(url, baseUrl)
        if (upgraded) return upgraded
      }
    }
  }

  // 2. enclosure (RSS uses @_url, Atom uses @_href on rel="enclosure" links)
  if (enclosure) {
    const list = Array.isArray(enclosure) ? enclosure : [enclosure]
    const imageEnclosure = list.find((e: any) => {
      const type = String(e?.['@_type'] || '')
      const url = extractStringValue(e?.['@_url'] || e?.['@_href'] || '')
      return type.startsWith('image/') || /\.(jpe?g|png|webp|gif|avif)(?:\?|$)/i.test(url)
    })
    if (imageEnclosure) {
      const url = extractStringValue(
        imageEnclosure['@_url'] || imageEnclosure['@_href'] || imageEnclosure['#text'] || ''
      )
      if (url) {
        const upgraded = upgradeResolvedImageUrl(url, baseUrl)
        if (upgraded) return upgraded
      }
    }
  }

  // 3. media:thumbnail
  if (mediaThumbnail) {
    const list = Array.isArray(mediaThumbnail) ? mediaThumbnail : [mediaThumbnail]
    list.sort((a: any, b: any) => {
      const wA = parseInt(a?.['@_width'] || '0', 10) || 0
      const wB = parseInt(b?.['@_width'] || '0', 10) || 0
      return wB - wA
    })
    const url = extractStringValue(list[0]?.['@_url'] || list[0]?.['@_href'] || list[0]?.['#text'] || '')
    if (url) {
      const upgraded = upgradeResolvedImageUrl(url, baseUrl)
      if (upgraded) return upgraded
    }
  }

  // 4. HTML description / content
  const htmlImg = extractImageFromHtml(rawSummary, baseUrl)
  if (htmlImg) {
    const upgraded = upgradeImageUrl(htmlImg)
    if (upgraded) return upgraded
  }

  return undefined
}

function extractTagAttribute(tag: string, names: string[]): string | undefined {
  for (const name of names) {
    const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`, 'i'))
    if (match && match[1] && match[1].trim()) return match[1].trim()
  }
  return undefined
}

export function extractImageFromHtml(htmlStr: string, baseUrl?: string): string | undefined {
  if (!htmlStr || typeof htmlStr !== 'string') return undefined
  const imgTags = htmlStr.match(/<img\b[^>]*>/gi)
  if (!imgTags) return undefined
  for (const tag of imgTags) {
    const candidates: string[] = []
    const lazySrc = extractTagAttribute(tag, ['data-src', 'data-lazy-src', 'data-original'])
    if (lazySrc) candidates.push(lazySrc)
    const src = extractTagAttribute(tag, ['src'])
    if (src) candidates.push(src)
    const srcset = extractTagAttribute(tag, ['srcset', 'data-srcset'])
    if (srcset) {
      const firstCandidate = srcset.split(',')[0]?.trim().split(/\s+/)[0]
      if (firstCandidate) candidates.push(firstCandidate)
    }
    for (const candidate of candidates) {
      const resolved = resolveImageUrl(candidate, baseUrl)
      if (resolved) return resolved
    }
  }
  return undefined
}

function parseDateToTimestamp(rawDate: any, now = Date.now()): number {
  // Missing/invalid dates are represented as 0 ("unknown"), never as now:
  // otherwise the article would keep full freshness forever. Future-dated
  // entries are clamped to the fetch time so they age normally from ingestion.
  if (!rawDate) return 0
  const d = new Date(rawDate)
  const time = d.getTime()
  if (!Number.isFinite(time) || time <= 0) return 0
  return time > now ? now : time
}

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  trimValues: true,
  cdataPropName: '__cdata',
  processEntities: false
})

export function decodeFeedBuffer(buffer: Buffer, contentType = ''): string {
  let isIso = /charset\s*=\s*(iso-8859-1|latin1|windows-1252)/i.test(contentType)
  if (!isIso) {
    const startStr = buffer.subarray(0, 150).toString('ascii')
    if (/encoding\s*=\s*["'](iso-8859-1|latin1|windows-1252)["']/i.test(startStr)) {
      isIso = true
    }
  }

  if (isIso) {
    return new TextDecoder('iso-8859-1').decode(buffer)
  }

  // Decode as strict UTF-8 so malformed byte sequences fall back to latin1
  // while legitimate U+FFFD characters remain untouched.
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  } catch {
    try {
      return new TextDecoder('iso-8859-1').decode(buffer)
    } catch {
      return new TextDecoder('utf-8').decode(buffer)
    }
  }
}

export function extractStringValue(val: any): string {
  if (val === undefined || val === null) return ''
  if (typeof val === 'string') return val
  if (typeof val === 'object') {
    if (val.__cdata !== undefined) return extractStringValue(val.__cdata)
    if (val['#text'] !== undefined) return extractStringValue(val['#text'])
    if (val['@_url'] !== undefined) return extractStringValue(val['@_url'])
    if (val.url !== undefined) return extractStringValue(val.url)
    if (val.name !== undefined) return extractStringValue(val.name)
    if (val.title !== undefined) return extractStringValue(val.title)
  }
  return String(val)
}

// A base64 prefix of the guid is shared by every article of the same site
// (e.g. all https://g1.globo.com/... URLs), which collapsed each feed into a
// single cache entry. A digest of the full guid keeps ids unique and stable.
function buildArticleId(guid: string, sourceId?: string): string {
  const digest = createHash('sha256').update(guid).digest('hex').slice(0, 24)
  return `${sourceId || 'src'}-${digest}`
}

export function parseFeedXml(xmlContent: string, source: Partial<FeedSource>): NewsArticle[] {
  if (!xmlContent || typeof xmlContent !== 'string') return []
  if (Buffer.byteLength(xmlContent, 'utf8') > MAX_FEED_XML_BYTES) return []

  const fetchedAt = Date.now()
  const parsed = xmlParser.parse(xmlContent)
  const articles: NewsArticle[] = []

  // Check RSS 2.0 / RSS 0.9 / RSS 1.0
  const channel = parsed?.rss?.channel || parsed?.rdf?.channel || parsed?.channel
  if (channel) {
    const rawItems = channel.item || parsed?.['rdf:RDF']?.item || []
    const items = Array.isArray(rawItems) ? rawItems : [rawItems]

    for (const item of items) {
      if (articles.length >= MAX_FEED_ITEMS) break
      if (!item) continue

      const rawTitle = extractStringValue(item.title)
      const title = stripHtml(rawTitle)
      if (!title) continue

      let rawUrl = item.link
      if (typeof rawUrl === 'object') {
        rawUrl = rawUrl?.['@_href'] || rawUrl?.__cdata || rawUrl?.['#text'] || ''
      }
      const url = sanitizeUrl(extractStringValue(rawUrl))
      if (!url) continue

      const rawSummary = extractStringValue(item.description || item['content:encoded'] || '')
      const rawContent = extractStringValue(item['content:encoded'] || item.content || item.description || '')
      const summary = stripHtml(rawSummary).slice(0, 320)

      // Media / Image detection
      const image = extractMediaImage(
        item['media:content'],
        item['media:thumbnail'],
        item.enclosure,
        rawContent || rawSummary,
        url
      )

      // Categories
      const rawCategories = item.category ? (Array.isArray(item.category) ? item.category : [item.category]) : []
      const categories = rawCategories.map((c: any) => extractStringValue(c)).filter(Boolean)

      const publishedAt = parseDateToTimestamp(
        item.pubDate || item['dc:date'] || item.date,
        fetchedAt
      )
      const guid = extractStringValue(item.guid || url)

      const canonicalTopics = classifyTextToTopics(title, summary, categories, source.topics)

      const rawAuthor = extractStringValue(item['dc:creator'] || item.author?.name || item.author)
      const sourceTitle = extractStringValue(source.title || channel.title || 'Notícias')

      articles.push({
        id: buildArticleId(guid, source.id),
        title,
        url,
        summary,
        image,
        publishedAt,
        fetchedAt,
        categories,
        canonicalTopics,
        sourceId: source.id || 'custom',
        sourceName: sourceTitle,
        language: source.language || 'pt-BR',
        author: rawAuthor || undefined
      })
    }
  }

  // Check Atom Feed
  const feed = parsed?.feed
  if (feed) {
    const rawEntries = feed.entry || []
    const entries = Array.isArray(rawEntries) ? rawEntries : [rawEntries]

    for (const entry of entries) {
      if (articles.length >= MAX_FEED_ITEMS) break
      if (!entry) continue

      const rawTitle = extractStringValue(entry.title)
      const title = stripHtml(rawTitle)
      if (!title) continue

      let rawUrl = ''
      if (Array.isArray(entry.link)) {
        const alt = entry.link.find((l: any) => l?.['@_rel'] === 'alternate') || entry.link[0]
        rawUrl = alt?.['@_href'] || alt?.['#text'] || alt?.__cdata || ''
      } else if (typeof entry.link === 'object') {
        rawUrl = entry.link?.['@_href'] || entry.link?.['#text'] || entry.link?.__cdata || ''
      } else {
        rawUrl = String(entry.link || '')
      }
      const url = sanitizeUrl(extractStringValue(rawUrl))
      if (!url) continue

      const rawSummary = extractStringValue(entry.summary || entry.content || '')
      const rawContent = extractStringValue(entry.content || entry.summary || '')
      const summary = stripHtml(rawSummary).slice(0, 320)

      // Atom enclosures are <link rel="enclosure" href="..."> (or image-typed
      // links); passing every alternate link here used to be a dead path.
      let atomEnclosure: any = entry.enclosure
      if (!atomEnclosure) {
        if (Array.isArray(entry.link)) {
          const links = entry.link.filter(
            (l: any) =>
              l?.['@_rel'] === 'enclosure' || String(l?.['@_type'] || '').toLowerCase().startsWith('image/')
          )
          if (links.length > 0) atomEnclosure = links
        } else if (
          entry.link &&
          typeof entry.link === 'object' &&
          (entry.link['@_rel'] === 'enclosure' ||
            String(entry.link['@_type'] || '').toLowerCase().startsWith('image/'))
        ) {
          atomEnclosure = entry.link
        }
      }

      const image = extractMediaImage(
        entry['media:content'],
        entry['media:thumbnail'],
        atomEnclosure,
        rawContent || rawSummary,
        url
      )

      const rawCats = entry.category ? (Array.isArray(entry.category) ? entry.category : [entry.category]) : []
      const categories = rawCats.map((c: any) => extractStringValue(c?.['@_term'] || c?.['@_label'] || c)).filter(Boolean)

      const publishedAt = parseDateToTimestamp(entry.published || entry.updated, fetchedAt)
      const guid = extractStringValue(entry.id || url)

      const canonicalTopics = classifyTextToTopics(title, summary, categories, source.topics)
      const rawAuthor = extractStringValue(entry.author?.name || entry.author)
      const feedTitle = extractStringValue(source.title || feed.title || 'Notícias')

      articles.push({
        id: buildArticleId(guid, source.id),
        title,
        url,
        summary,
        image,
        publishedAt,
        fetchedAt,
        categories,
        canonicalTopics,
        sourceId: source.id || 'custom',
        sourceName: feedTitle,
        language: source.language || 'pt-BR',
        author: rawAuthor || undefined
      })
    }
  }

  return articles
}
