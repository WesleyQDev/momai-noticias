import { describe, expect, it } from 'vitest'
import { sanitizeUrl } from '../src/services/feed-parser'
import { extractFeedUrlsFromHtml } from '../src/services/discovery'

describe('article URL sanitization', () => {
  it('keeps http/https and strips tracking params', () => {
    expect(sanitizeUrl('https://example.com/post?utm_source=x&id=2')).toBe('https://example.com/post?id=2')
  })

  it('drops non-web protocols from feed links', () => {
    expect(sanitizeUrl('javascript:alert(1)')).toBe('')
    expect(sanitizeUrl('data:text/html;base64,PHNjcmlwdD4=')).toBe('')
    expect(sanitizeUrl('file:///etc/passwd')).toBe('')
  })

  it('fails closed for relative, protocol-relative and malformed URLs', () => {
    expect(sanitizeUrl('/relative/path')).toBe('')
    expect(sanitizeUrl('//evil.com/x')).toBe('')
    expect(sanitizeUrl('notaurl')).toBe('')
    expect(sanitizeUrl('http://')).toBe('')
    expect(sanitizeUrl('')).toBe('')
  })

  it('removes embedded credentials from accepted URLs', () => {
    expect(sanitizeUrl('https://user:pass@example.com/post?utm_source=x&id=2')).toBe(
      'https://example.com/post?id=2'
    )
    expect(sanitizeUrl('http://user@example.com/post')).toBe('http://example.com/post')
  })
})

describe('feed discovery URL validation', () => {
  it('ignores alternate links that are not web URLs', () => {
    const html = `
      <link rel="alternate" type="application/rss+xml" href="javascript:alert(1)">
      <link rel="alternate" type="application/rss+xml" href="/feed.xml">
    `
    const feeds = extractFeedUrlsFromHtml(html, 'https://example.com/')
    expect(feeds.map((f) => f.feedUrl)).toEqual(['https://example.com/feed.xml'])
  })

  it('ignores alternate links to private hosts or with credentials', () => {
    const html = `
      <link rel="alternate" type="application/rss+xml" href="http://127.0.0.1/feed.xml">
      <link rel="alternate" type="application/rss+xml" href="http://localhost/feed.xml">
      <link rel="alternate" type="application/rss+xml" href="https://user:pass@example.com/feed.xml">
      <link rel="alternate" type="application/rss+xml" href="//cdn.example.com/feed.xml">
    `
    const feeds = extractFeedUrlsFromHtml(html, 'https://example.com/')
    expect(feeds.map((f) => f.feedUrl)).toEqual(['https://cdn.example.com/feed.xml'])
  })
})
