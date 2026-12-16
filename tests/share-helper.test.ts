import { beforeEach, describe, expect, it, vi } from 'vitest'

const shareState = vi.hoisted(() => ({
  enabled: true,
  open: vi.fn()
}))

vi.mock('momai:sdk', () => ({
  default: {
    locale: 'pt-BR',
    get share() {
      return shareState.enabled ? { open: shareState.open, close: vi.fn() } : undefined
    }
  }
}))

import { canShare, shareArticle } from '../src/services/share-article'

const article = {
  title: 'Novidades no MomAI',
  summary: '',
  url: 'https://momai.dev/news/1'
}

describe('share-article helper', () => {
  beforeEach(() => {
    shareState.enabled = true
    shareState.open.mockReset()
  })

  it('detects whether the host exposes the share bridge', () => {
    expect(canShare()).toBe(true)
    shareState.enabled = false
    expect(canShare()).toBe(false)
  })

  it('awaits sdk.share.open with the article payload and reports success', async () => {
    shareState.open.mockResolvedValue({ shared: true })

    await expect(shareArticle(article)).resolves.toBe(true)
    expect(shareState.open).toHaveBeenCalledWith({
      title: 'Novidades no MomAI',
      text: 'Novidades no MomAI',
      url: 'https://momai.dev/news/1'
    })
  })

  it('returns false when the share is cancelled or rejects', async () => {
    shareState.open.mockResolvedValue({ shared: false })
    await expect(shareArticle(article)).resolves.toBe(false)

    shareState.open.mockRejectedValue(new Error('share failed'))
    await expect(shareArticle(article)).resolves.toBe(false)
  })

  it('never calls a missing share API', async () => {
    shareState.enabled = false

    await expect(shareArticle(article)).resolves.toBe(false)
    expect(shareState.open).not.toHaveBeenCalled()
  })
})
