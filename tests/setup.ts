import { afterEach, beforeEach, vi } from 'vitest'

// Deterministic public DNS by default so tests that exercise the URL safety
// layer do not depend on the developer network. Tests that need private
// resolution override this module mock locally.
vi.mock('node:dns/promises', () => ({
  lookup: async () => [{ address: '93.184.216.34', family: 4 }]
}))

// Tests must never reach the real network implicitly: individual tests stub
// fetch for their scenario and everything else fails fast.
function createBlockedFetch() {
  return vi.fn(async () => {
    throw new Error('Unexpected network request in tests')
  })
}

let stubbedBlockedFetch = false

beforeEach(() => {
  const currentFetch = globalThis.fetch as any
  if (
    typeof currentFetch === 'function' &&
    (currentFetch._isMockFunction === true || typeof currentFetch.mock === 'object')
  ) {
    stubbedBlockedFetch = false
    return
  }
  vi.stubGlobal('fetch', createBlockedFetch())
  stubbedBlockedFetch = true
})

afterEach(async () => {
  if (typeof document !== 'undefined') {
    const { cleanup } = await import('@testing-library/react')
    cleanup()
  }
  if (stubbedBlockedFetch) {
    vi.unstubAllGlobals()
    stubbedBlockedFetch = false
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.clear()
    } catch {}
    try {
      window.sessionStorage.clear()
    } catch {}
  }
})
