import { describe, expect, it, vi } from 'vitest'

vi.mock('momai:sdk', () => ({
  default: {
    locale: 'pt-BR',
    share: { open: vi.fn() },
    api: { post: vi.fn() }
  },
  getSDK: () => ({ registry: { registerRenderer: vi.fn() } }),
  useExtensionVisibility: () => true
}))

vi.mock('momai:events', () => ({
  useExtensionEvents: () => ({ events: [], latestEvent: null, clearEvents: vi.fn() })
}))

import { renderToStaticMarkup } from 'react-dom/server'
import { ArticleReaderView, EMBED_IFRAME_SANDBOX } from '../src/components/ArticleReaderView'
import { ChatNewsCard } from '../src/components/ChatNewsCard'
import { ChatBriefingCard } from '../src/components/ChatBriefingCard'
import { sanitizeIncomingArticle } from '../src/page'
import { mapHeadlineItems } from '../src/widgets/services/headlineItems'
import type { NewsArticle } from '../src/services/types'

function article(overrides: Partial<NewsArticle> = {}): NewsArticle {
  return {
    id: 'art-1',
    title: 'Titulo seguro',
    summary: 'Resumo',
    url: 'https://example.com/news/1',
    publishedAt: 1700000000000,
    categories: [],
    canonicalTopics: ['tecnologia'],
    sourceId: 'source-1',
    sourceName: 'Fonte',
    language: 'pt-BR',
    ...overrides
  }
}

describe('safe URL sinks in chat cards', () => {
  it('omits unsafe hrefs in ChatNewsCard', () => {
    const html = renderToStaticMarkup(
      <ChatNewsCard
        data={{
          articles: [
            article({ id: 'bad-js', url: 'javascript:alert(1)' }),
            article({ id: 'bad-local', url: 'http://localhost:8050/admin' }),
            article({ id: 'good', url: 'https://example.com/news/1' })
          ]
        }}
      />
    )

    expect(html).not.toContain('javascript:')
    expect(html).not.toContain('localhost:8050')
    expect(html).toContain('href="https://example.com/news/1"')
  })

  it('omits unsafe hrefs in ChatBriefingCard links', () => {
    const html = renderToStaticMarkup(
      <ChatBriefingCard
        data={{
          ok: true,
          generatedAt: 1,
          briefing: [
            {
              topic: 'tecnologia',
              topicLabel: 'Tecnologia',
              articles: [
                article({ id: 'bad-data', url: 'data:text/html,<script>alert(1)</script>' }),
                article({ id: 'good', url: 'https://example.com/news/2' })
              ]
            }
          ]
        }}
      />
    )

    expect(html).not.toContain('data:text/html')
    expect(html).toContain('href="https://example.com/news/2"')
  })
})

describe('ArticleReaderView external surface', () => {
  it('starts in checking and never mounts the iframe before validation', () => {
    const html = renderToStaticMarkup(
      <ArticleReaderView
        article={article()}
        isSaved={false}
        onToggleSave={() => {}}
        onBack={() => {}}
      />
    )

    expect(html).not.toContain('<iframe')
    expect(html).not.toContain('javascript:')
    expect(html).toContain('🔒')
  })

  it('blocks unsafe URLs and does not show the lock for plain http', () => {
    const unsafe = renderToStaticMarkup(
      <ArticleReaderView
        article={article({ url: 'javascript:alert(1)' })}
        isSaved={false}
        onToggleSave={() => {}}
        onBack={() => {}}
      />
    )
    expect(unsafe).not.toContain('<iframe')
    expect(unsafe).not.toContain('javascript:')
    expect(unsafe).not.toContain('🔒')

    const plainHttp = renderToStaticMarkup(
      <ArticleReaderView
        article={article({ url: 'http://example.com/news/1' })}
        isSaved={false}
        onToggleSave={() => {}}
        onBack={() => {}}
      />
    )
    expect(plainHttp).not.toContain('<iframe')
    expect(plainHttp).not.toContain('🔒')
  })

  it('keeps iframe sandbox minimal', () => {
    expect(EMBED_IFRAME_SANDBOX).toBe('allow-same-origin allow-scripts')
    expect(EMBED_IFRAME_SANDBOX).not.toContain('allow-popups')
    expect(EMBED_IFRAME_SANDBOX).not.toContain('allow-forms')
    expect(EMBED_IFRAME_SANDBOX).not.toContain('allow-downloads')
    expect(EMBED_IFRAME_SANDBOX).not.toContain('allow-presentation')
  })
})

describe('incoming article validation', () => {
  it('accepts valid public articles and normalizes the URL', () => {
    const result = sanitizeIncomingArticle({
      id: 'art-1',
      title: 'Titulo',
      url: ' https://example.com/news/1 ',
      summary: 'Resumo',
      publishedAt: 123,
      categories: ['mundo', 2],
      canonicalTopics: ['mundo', null],
      sourceId: 's1',
      sourceName: 'Fonte',
      image: 'https://example.com/img.jpg'
    })

    expect(result).toMatchObject({
      id: 'art-1',
      title: 'Titulo',
      url: 'https://example.com/news/1',
      summary: 'Resumo',
      publishedAt: 123,
      categories: ['mundo'],
      canonicalTopics: ['mundo'],
      sourceId: 's1',
      sourceName: 'Fonte',
      language: 'pt-BR',
      image: 'https://example.com/img.jpg'
    })
  })

  it('rejects missing objects, empty payloads and unsafe or private URLs', () => {
    expect(sanitizeIncomingArticle(null)).toBeNull()
    expect(sanitizeIncomingArticle('https://example.com')).toBeNull()
    expect(sanitizeIncomingArticle({ id: 'a', title: 'A', url: '' })).toBeNull()
    expect(sanitizeIncomingArticle({ id: 'a', title: 'A', url: 'javascript:alert(1)' })).toBeNull()
    expect(sanitizeIncomingArticle({ id: 'a', title: 'A', url: 'http://127.0.0.1/' })).toBeNull()
    expect(
      sanitizeIncomingArticle({ id: 'a', title: 'A', url: 'https://user:pass@example.com/' })
    ).toBeNull()
    expect(sanitizeIncomingArticle({ url: 'https://example.com' })).toBeNull()
  })
})

describe('headlineItems URL validation', () => {
  it('sanitizes widget article URLs and clears unsafe ones', () => {
    const rows = mapHeadlineItems([
      { id: 'a', title: 'A', url: 'https://example.com/a', sourceName: 'Fonte' },
      { id: 'b', title: 'B', url: 'javascript:alert(1)', sourceName: 'Fonte' },
      { id: 'c', title: 'C', url: 'http://192.168.0.5/admin', sourceName: 'Fonte' }
    ])

    expect(rows[0].url).toBe('https://example.com/a')
    expect(rows[0].article?.url).toBe('https://example.com/a')
    expect(rows[1].url).toBe('')
    expect(rows[1].article?.url).toBe('')
    expect(rows[2].url).toBe('')
    expect(rows[2].article?.url).toBe('')
  })
})
