import { describe, expect, it, vi, afterEach } from 'vitest'
import { copyTextToClipboard } from '../src/services/clipboard'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('copyTextToClipboard', () => {
  it('awaits the Clipboard API and reports success', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })

    await expect(copyTextToClipboard('https://momai.dev/news/1')).resolves.toBe(true)
    expect(writeText).toHaveBeenCalledWith('https://momai.dev/news/1')
  })

  it('returns false for empty text without touching the clipboard', async () => {
    const writeText = vi.fn()
    vi.stubGlobal('navigator', { clipboard: { writeText } })

    await expect(copyTextToClipboard('')).resolves.toBe(false)
    expect(writeText).not.toHaveBeenCalled()
  })

  it('falls back to execCommand when the Clipboard API rejects', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'))
    const execCommand = vi.fn().mockReturnValue(true)
    const appendChild = vi.fn()
    const textarea = {
      value: '',
      style: {} as Record<string, string>,
      setAttribute: vi.fn(),
      select: vi.fn(),
      setSelectionRange: vi.fn(),
      remove: vi.fn()
    }
    const documentStub = {
      body: { appendChild },
      createElement: vi.fn().mockReturnValue(textarea),
      execCommand
    }
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    vi.stubGlobal('document', documentStub)

    await expect(copyTextToClipboard('https://momai.dev/news/2')).resolves.toBe(true)
    expect(execCommand).toHaveBeenCalledWith('copy')
    expect(appendChild).toHaveBeenCalledWith(textarea)
    expect(textarea.remove).toHaveBeenCalled()
  })

  it('returns false when both clipboard paths fail', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'))
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    vi.stubGlobal('document', undefined)

    await expect(copyTextToClipboard('https://momai.dev/news/3')).resolves.toBe(false)
  })

  it('returns false when no clipboard API exists', async () => {
    vi.stubGlobal('navigator', {})
    vi.stubGlobal('document', undefined)

    await expect(copyTextToClipboard('https://momai.dev/news/4')).resolves.toBe(false)
  })
})
