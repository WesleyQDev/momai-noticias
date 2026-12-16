import { describe, it, expect } from 'vitest'
import {
  MAX_FEED_ITEMS,
  MAX_FEED_XML_BYTES,
  decodeFeedBuffer,
  extractImageFromHtml,
  parseFeedXml,
  stripHtml
} from '../src/services/feed-parser'

describe('feed parser hardening', () => {
  it('limits the number of parsed items per feed', () => {
    const items = Array.from(
      { length: MAX_FEED_ITEMS + 50 },
      (_, i) => `<item><title>Notícia ${i}</title><link>https://example.com/${i}</link><guid>${i}</guid></item>`
    ).join('')
    const xml = `<?xml version="1.0"?><rss version="2.0"><channel><title>Fonte</title>${items}</channel></rss>`
    const articles = parseFeedXml(xml, { id: 'src', title: 'Fonte', language: 'pt-BR', topics: [] })
    expect(articles).toHaveLength(MAX_FEED_ITEMS)
    expect(articles[MAX_FEED_ITEMS - 1].title).toBe(`Notícia ${MAX_FEED_ITEMS - 1}`)
  })

  it('rejects oversized feed payloads', () => {
    const huge = 'x'.repeat(MAX_FEED_XML_BYTES + 1)
    expect(parseFeedXml(huge, {})).toEqual([])
  })

  it('extracts Atom enclosure images from link rel=enclosure href', () => {
    const atomXml = `<?xml version="1.0" encoding="utf-8"?>
    <feed xmlns="http://www.w3.org/2005/Atom">
      <title>Atom Site</title>
      <entry>
        <title>Notícia com enclosure</title>
        <link rel="alternate" type="text/html" href="https://example.com/post"/>
        <link rel="enclosure" type="image/jpeg" href="https://cdn.example.com/foto.jpg"/>
        <id>urn:example:1</id>
        <summary>Resumo</summary>
      </entry>
    </feed>`
    const articles = parseFeedXml(atomXml, { id: 'atom', title: 'Atom', language: 'pt-BR', topics: [] })
    expect(articles).toHaveLength(1)
    expect(articles[0].url).toBe('https://example.com/post')
    expect(articles[0].image).toBe('https://cdn.example.com/foto.jpg')
  })

  it('resolves protocol-relative HTML images against the article URL', () => {
    const rssXml = `<?xml version="1.0"?>
    <rss version="2.0"><channel><title>Site</title>
      <item>
        <title>Notícia com imagem protocol-relative</title>
        <link>https://example.com/news/post</link>
        <guid>guid-1</guid>
        <description><![CDATA[<p>Texto</p><img data-src="//cdn.example.com/foto.jpg">]]></description>
      </item>
    </channel></rss>`
    const articles = parseFeedXml(rssXml, { id: 'site', title: 'Site', language: 'pt-BR', topics: [] })
    expect(articles).toHaveLength(1)
    expect(articles[0].image).toBe('https://cdn.example.com/foto.jpg')
  })

  it('extractImageFromHtml supports data-src, srcset and protocol-relative URLs', () => {
    expect(
      extractImageFromHtml(
        '<img src="data:image/gif;base64,AAAA" data-src="/img/foto.jpg">',
        'https://example.com/news/post'
      )
    ).toBe('https://example.com/img/foto.jpg')
    expect(
      extractImageFromHtml(
        '<img srcset="//cdn.example.com/a.jpg 1x, //cdn.example.com/b.jpg 2x">',
        'http://example.com/news/post'
      )
    ).toBe('http://cdn.example.com/a.jpg')
    expect(
      extractImageFromHtml(
        '<img src="javascript:alert(1)"><img src="//cdn.example.com/ok.jpg">',
        'https://example.com/'
      )
    ).toBe('https://cdn.example.com/ok.jpg')
    expect(extractImageFromHtml('<img src="data:image/png;base64,AAAA">')).toBeUndefined()
  })

  it('decodes numeric entities above the BMP and drops invalid code points', () => {
    expect(stripHtml('A &#x1F600; B')).toBe('A 😀 B')
    expect(stripHtml('A &#128512; B')).toBe('A 😀 B')
    expect(stripHtml('A&#x110000;B')).toBe('AB')
    expect(stripHtml('A&#xD83D;B')).toBe('AB')
  })

  it('preserves legitimate U+FFFD in valid UTF-8 and falls back to latin1 for invalid bytes', () => {
    const validUtf8 = Buffer.from('texto \uFFFD ok', 'utf8')
    expect(decodeFeedBuffer(validUtf8)).toBe('texto \uFFFD ok')

    const invalidUtf8 = Buffer.from([0x63, 0x61, 0x66, 0xe9])
    expect(decodeFeedBuffer(invalidUtf8)).toBe('café')
  })
})
