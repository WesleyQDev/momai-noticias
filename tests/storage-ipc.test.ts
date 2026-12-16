import { afterEach, describe, expect, it, vi } from 'vitest'
import { createIpcNewsStorage } from '../storage-ipc'

afterEach(() => {
  vi.useRealTimers()
})

describe('storage IPC bridge', () => {
  it('sends the extension id with every storage request', async () => {
    const previous = process.env.MOMAI_EXTENSION_ID
    process.env.MOMAI_EXTENSION_ID = 'momai-noticias'

    const sent: any[] = []
    let listener: ((msg: any) => void) | null = null
    const bridge = createIpcNewsStorage({
      send: (msg: any) => {
        sent.push(msg)
        if (msg.type === 'storage-request') {
          listener?.({ type: 'storage-response', requestId: msg.requestId, result: { ok: true, value: null } })
        }
      },
      onResponse: (fn) => {
        listener = fn
      }
    })

    try {
      await bridge.storage.get('news_user_profile')
      const request = sent.find((msg) => msg.type === 'storage-request')
      expect(request?.extensionId).toBe('momai-noticias')
    } finally {
      if (previous === undefined) delete process.env.MOMAI_EXTENSION_ID
      else process.env.MOMAI_EXTENSION_ID = previous
    }
  })

  it('rejects when the host answers with an error', async () => {
    let listener: ((msg: any) => void) | null = null
    const bridge = createIpcNewsStorage({
      send: (msg: any) => {
        if (msg.type === 'storage-request') {
          listener?.({ type: 'storage-response', requestId: msg.requestId, result: { ok: false, error: 'quota_exceeded' } })
        }
      },
      onResponse: (fn) => {
        listener = fn
      }
    })

    await expect(bridge.storage.set('k', 1)).rejects.toThrow('quota_exceeded')
  })

  it('does not expose unused storage or collection methods', () => {
    const bridge = createIpcNewsStorage({
      send: () => {},
      onResponse: () => {}
    }) as any

    expect(bridge.sessionFiles).toBeUndefined()
    expect(bridge.storage.getMany).toBeUndefined()
    expect(bridge.storage.migrate).toBeUndefined()
    expect(bridge.storage.listKeys).toBeUndefined()
    expect(bridge.collections.insert).toBeUndefined()
    expect(bridge.collections.search).toBeUndefined()
    expect(typeof bridge.collections.upsertMany).toBe('function')
  })

  it('rejects pending requests after the storage IPC timeout', async () => {
    vi.useFakeTimers()
    const sent: any[] = []
    let listener: (msg: any) => void = () => {}
    const bridge = createIpcNewsStorage({
      send: (msg: any) => {
        sent.push(msg)
      },
      onResponse: (fn) => {
        listener = fn
      },
      timeoutMs: 50
    })

    const request = bridge.storage.get('slow_key')
    const rejection = expect(request).rejects.toThrow('storage IPC timeout: storage.get')
    expect(sent).toHaveLength(1)

    await vi.advanceTimersByTimeAsync(50)
    await rejection

    // A late response for an expired request is ignored safely.
    listener({ type: 'storage-response', requestId: sent[0].requestId, result: { ok: true, value: 'late' } })
  })

  it('rejects immediately when the IPC channel throws while sending', async () => {
    const bridge = createIpcNewsStorage({
      send: () => {
        throw new Error('channel closed')
      },
      onResponse: () => {}
    })

    await expect(bridge.storage.get('k')).rejects.toThrow('channel closed')
  })
})
