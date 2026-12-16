import { beforeEach, describe, expect, it, vi } from 'vitest'

const hoisted = vi.hoisted(() => ({
  getFeed: vi.fn()
}))

vi.mock('../src/services/api', () => ({
  newsApi: {
    getFeed: hoisted.getFeed
  }
}))

import { fetchHeadlineStories } from '../src/widgets/services/widgetNews'

beforeEach(() => {
  hoisted.getFeed.mockReset()
})

describe('headlines widget news service errors', () => {
  it('throws the localizable headline error code instead of a raw runtime message', async () => {
    hoisted.getFeed.mockResolvedValue({
      ok: false,
      error: 'Falha localizada no worker',
      errorCode: 'feed_unavailable'
    })

    await expect(fetchHeadlineStories(5)).rejects.toThrow('feed_unavailable')
  })

  it('uses the generic headlines_unavailable code when no errorCode is present', async () => {
    hoisted.getFeed.mockResolvedValue({ ok: false, error: 'Load failed.' })

    await expect(fetchHeadlineStories(5)).rejects.toThrow('headlines_unavailable')
  })
})
