import { describe, expect, it } from 'vitest'
import { safeArticleUrl } from '../src/services/safe-url'

describe('safeArticleUrl', () => {
  it('accepts public http and https URLs and trims surrounding whitespace', () => {
    expect(safeArticleUrl('https://example.com/news/1?x=1#top')).toBe(
      'https://example.com/news/1?x=1#top'
    )
    expect(safeArticleUrl('  http://example.com/news  ')).toBe('http://example.com/news')
    expect(safeArticleUrl('https://news.example.com:8443/story')).toBe(
      'https://news.example.com:8443/story'
    )
  })

  it('rejects non-http(s) protocols, relative paths and malformed values', () => {
    expect(safeArticleUrl('javascript:alert(1)')).toBeNull()
    expect(safeArticleUrl('JaVaScRiPt:alert(1)')).toBeNull()
    expect(safeArticleUrl('data:text/html,<h1>x</h1>')).toBeNull()
    expect(safeArticleUrl('file:///etc/passwd')).toBeNull()
    expect(safeArticleUrl('ftp://example.com/file')).toBeNull()
    expect(safeArticleUrl('//example.com/news')).toBeNull()
    expect(safeArticleUrl('/news/1')).toBeNull()
    expect(safeArticleUrl('not a url')).toBeNull()
    expect(safeArticleUrl('')).toBeNull()
    expect(safeArticleUrl('   ')).toBeNull()
    expect(safeArticleUrl(null)).toBeNull()
    expect(safeArticleUrl(undefined)).toBeNull()
    expect(safeArticleUrl(42)).toBeNull()
    expect(safeArticleUrl({ toString: () => 'https://example.com' })).toBeNull()
  })

  it('rejects URLs carrying embedded credentials', () => {
    expect(safeArticleUrl('https://user:pass@example.com/news')).toBeNull()
    expect(safeArticleUrl('https://user@example.com/news')).toBeNull()
    expect(safeArticleUrl('http://:pass@example.com/news')).toBeNull()
  })

  it('rejects private network hosts and local names', () => {
    expect(safeArticleUrl('http://localhost:8050/admin')).toBeNull()
    expect(safeArticleUrl('http://127.0.0.1/')).toBeNull()
    expect(safeArticleUrl('http://10.0.0.2/feed')).toBeNull()
    expect(safeArticleUrl('http://172.16.1.3/feed')).toBeNull()
    expect(safeArticleUrl('http://192.168.0.10/feed')).toBeNull()
    expect(safeArticleUrl('http://169.254.169.254/latest/meta-data/')).toBeNull()
    expect(safeArticleUrl('http://[::1]:8050/feed')).toBeNull()
    expect(safeArticleUrl('http://[fd00::1]/feed')).toBeNull()
    expect(safeArticleUrl('https://printer.local/feed')).toBeNull()
    expect(safeArticleUrl('https://service.internal/feed')).toBeNull()
  })
})
