// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { mockShareOpen, checkArticleEmbedMock } = vi.hoisted(() => ({
  mockShareOpen: vi.fn().mockResolvedValue({ shared: true }),
  checkArticleEmbedMock: vi.fn().mockResolvedValue({ ok: true, embeddable: true })
}))

vi.mock('momai:sdk', () => ({
  default: {
    locale: 'pt-BR',
    share: {
      open: mockShareOpen,
      close: vi.fn()
    }
  },
  getSDK: () => ({
    registry: { registerRenderer: vi.fn() }
  })
}))

vi.mock('../src/services/api', () => ({
  newsApi: {
    checkArticleEmbed: checkArticleEmbedMock
  }
}))

import { act, fireEvent, render, screen } from '@testing-library/react'
import { NewsLead } from '../src/components/NewsLead'
import { NewsListItem } from '../src/components/NewsListItem'
import { ArticleReaderView } from '../src/components/ArticleReaderView'
import { ChatNewsCard } from '../src/components/ChatNewsCard'
import type { NewsArticle } from '../src/services/types'

const sampleArticle: NewsArticle = {
  id: 'test-1',
  title: 'Novidades no MomAI',
  summary: 'Resumo sobre a nova funcionalidade de compartilhamento',
  url: 'https://momai.dev/news/1',
  publishedAt: Date.now(),
  categories: [],
  canonicalTopics: ['tecnologia'],
  sourceId: 'momai-blog',
  sourceName: 'MomAI Blog',
  language: 'pt-BR'
}

const expectedShare = {
  title: sampleArticle.title,
  text: sampleArticle.summary,
  url: sampleArticle.url
}

describe('momai-noticias share integration', () => {
  beforeEach(() => {
    mockShareOpen.mockClear()
  })

  it('opens the host share sheet when the NewsLead share button is clicked', () => {
    const onArticleClick = vi.fn()
    render(
      <NewsLead
        article={sampleArticle}
        isSaved={false}
        onToggleSave={() => {}}
        onArticleClick={onArticleClick}
      />
    )

    const button = screen.getByTitle('Compartilhar')
    fireEvent.click(button)

    expect(mockShareOpen).toHaveBeenCalledTimes(1)
    expect(mockShareOpen).toHaveBeenCalledWith(expectedShare)
    expect(onArticleClick).not.toHaveBeenCalled()
  })

  it('opens the host share sheet when the NewsListItem share button is clicked', () => {
    const onArticleClick = vi.fn()
    render(
      <NewsListItem
        article={sampleArticle}
        isSaved={false}
        onToggleSave={() => {}}
        onArticleClick={onArticleClick}
      />
    )

    fireEvent.click(screen.getByTitle('Compartilhar'))

    expect(mockShareOpen).toHaveBeenCalledTimes(1)
    expect(mockShareOpen).toHaveBeenCalledWith(expectedShare)
    expect(onArticleClick).not.toHaveBeenCalled()
  })

  it('opens the host share sheet when the ArticleReaderView share button is clicked', () => {
    render(
      <ArticleReaderView
        article={sampleArticle}
        isSaved={false}
        onToggleSave={() => {}}
        onBack={() => {}}
      />
    )

    fireEvent.click(screen.getByTitle('Compartilhar'))

    expect(mockShareOpen).toHaveBeenCalledTimes(1)
    expect(mockShareOpen).toHaveBeenCalledWith(expectedShare)
  })

  it('opens the host share sheet when the ChatNewsCard share button is clicked', () => {
    render(<ChatNewsCard data={{ articles: [sampleArticle] }} />)

    fireEvent.click(screen.getByTitle('Compartilhar'))

    expect(mockShareOpen).toHaveBeenCalledTimes(1)
    expect(mockShareOpen).toHaveBeenCalledWith(expectedShare)
  })

  it('copies the article link and resets the feedback after the timeout', async () => {
    vi.useFakeTimers()
    const writeText = vi.fn().mockResolvedValue(undefined)
    const originalDescriptor = Object.getOwnPropertyDescriptor(window.navigator, 'clipboard')
    Object.defineProperty(window.navigator, 'clipboard', {
      configurable: true,
      value: { writeText }
    })
    try {
      render(
        <NewsLead
          article={sampleArticle}
          isSaved={false}
          onToggleSave={() => {}}
          onArticleClick={() => {}}
        />
      )

      await act(async () => {
        fireEvent.click(screen.getByTitle('Copiar link'))
      })
      expect(writeText).toHaveBeenCalledWith(sampleArticle.url)
      expect(screen.getByTitle('Link copiado!')).toBeTruthy()

      act(() => {
        vi.advanceTimersByTime(2000)
      })
      expect(screen.getByTitle('Copiar link')).toBeTruthy()
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(window.navigator, 'clipboard', originalDescriptor)
      } else {
        delete (window.navigator as any).clipboard
      }
      vi.useRealTimers()
    }
  })
})

afterEach(() => {
  vi.useRealTimers()
})
