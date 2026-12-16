import { afterEach, beforeEach, vi } from 'vitest'

// Tests must never reach the real network implicitly: individual tests stub
// fetch for their scenario and everything else fails fast.
function createBlockedFetch() {
  return vi.fn(async () => {
    throw new Error('Unexpected network request in tests')
  })
}

beforeEach(() => {
  vi.stubGlobal('fetch', createBlockedFetch())
})

afterEach(async () => {
  if (typeof document !== 'undefined') {
    const { cleanup } = await import('@testing-library/react')
    cleanup()
  }
  vi.unstubAllGlobals()
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.clear()
    } catch {}
    try {
      window.sessionStorage.clear()
    } catch {}
  }
})
