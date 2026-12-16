// Shared in-memory host emulation for worker integration tests. The runtime
// talks to the host over the same storage IPC protocol in production, so the
// harness answers those requests synchronously and mirrors the host
// collections semantics (where/orderBy/order/limit/offset).
import type { UserProfile } from '../../src/services/types'

type StoredRow = { rowId: number; item: any }

export interface RuntimeTestHost {
  storage: Map<string, any>
  collections: Map<string, Map<string, StoredRow>>
  sent: Array<Record<string, any>>
  runtime: any
  install(): void
  restore(): void
  setStorage(key: string, value: any): void
  getStorage(key: string): any
  seed(collection: string, item: any): void
  getItem(collection: string, id: string): any
  ids(collection: string): string[]
  tableSize(collection: string): number
  clearAll(): void
}

export function makeProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    version: 1,
    onboardingCompleted: true,
    // A language without curated sources keeps background syncs empty unless
    // a test explicitly adds a followed custom source.
    languages: ['xx'],
    interests: ['tecnologia'],
    followedSources: [],
    blockedSources: [],
    mutedKeywords: [],
    customSources: [],
    affinityBySource: {},
    affinityByTopic: {},
    affinityByTerm: {},
    retentionDays: 3,
    autoSyncIntervalMinutes: 15,
    lastSyncAt: Date.now(),
    tickerTypes: ['quotes', 'polls', 'urgent', 'headlines'],
    ...overrides
  }
}

export function createRuntimeTestHost(): RuntimeTestHost {
  const storage = new Map<string, any>()
  const collections = new Map<string, Map<string, StoredRow>>()
  const sent: Array<Record<string, any>> = []
  let seq = 0
  let originalHadSend = false
  let originalSend: any

  const host: RuntimeTestHost = {
    storage,
    collections,
    sent,
    runtime: null,
    install,
    restore,
    setStorage,
    getStorage,
    seed,
    getItem,
    ids,
    tableSize,
    clearAll
  }

  function table(name: string): Map<string, StoredRow> {
    let t = collections.get(name)
    if (!t) {
      t = new Map()
      collections.set(name, t)
    }
    return t
  }

  function setRow(name: string, key: string, item: any): void {
    const t = table(name)
    const existing = t.get(key)
    if (existing) {
      existing.item = item
    } else {
      t.set(key, { rowId: ++seq, item })
    }
  }

  function matchesWhere(item: any, where: Record<string, any>): boolean {
    return Object.entries(where).every(([key, value]) => item?.[key] === value)
  }

  function listCollection(name: string, filter?: any): any[] {
    const t = collections.get(name)
    if (!t) return []
    let entries = Array.from(t.entries()).map(([key, row]) => ({ key, row }))

    const where = filter?.where
    if (where && typeof where === 'object') {
      entries = entries.filter(({ row }) => matchesWhere(row.item, where))
    } else if (filter && typeof filter === 'object') {
      const reserved = new Set(['where', 'limit', 'offset', 'order', 'orderBy'])
      const direct = Object.entries(filter).filter(
        ([key, value]) => !reserved.has(key) && value !== undefined
      )
      if (direct.length > 0) {
        const directWhere = Object.fromEntries(direct)
        entries = entries.filter(({ row }) => matchesWhere(row.item, directWhere))
      }
    }

    const orderBy = typeof filter?.orderBy === 'string' ? filter.orderBy : 'id'
    const direction = filter?.order === 'asc' ? 1 : -1
    const valueOf = ({ row }: { row: StoredRow }) =>
      orderBy === 'id' ? row.rowId : row.item?.[orderBy]

    entries.sort((a, b) => {
      const av = valueOf(a)
      const bv = valueOf(b)
      if (av !== bv) {
        if (av === undefined || av === null) return 1
        if (bv === undefined || bv === null) return -1
        return (av < bv ? -1 : 1) * direction
      }
      return (a.row.rowId - b.row.rowId) * direction
    })

    const offset = Math.max(Number(filter?.offset) || 0, 0)
    const limit = Math.min(Math.max(Number(filter?.limit) || 50, 1), 500)
    return entries.slice(offset, offset + limit).map(({ row }) => row.item)
  }

  function removeByFilter(name: string, filter?: any): void {
    const t = collections.get(name)
    if (!t) return
    if (!filter || typeof filter !== 'object') {
      t.clear()
      return
    }
    const where = filter.where && typeof filter.where === 'object' ? filter.where : filter
    for (const [key, row] of Array.from(t.entries())) {
      if (matchesWhere(row.item, where) || where.id === key) {
        t.delete(key)
      }
    }
  }

  function respond(msg: any): void {
    const [area, method] = String(msg.method).split('.')
    const args = Array.isArray(msg.args) ? msg.args : []
    let result: any
    try {
      if (area === 'storage') {
        if (method === 'get') result = { ok: true, value: storage.get(args[0]) ?? null }
        else if (method === 'set') {
          storage.set(args[0], args[1])
          result = { ok: true, value: undefined }
        } else if (method === 'delete') {
          storage.delete(args[0])
          result = { ok: true, value: undefined }
        } else if (method === 'getMany') {
          const keys = Array.isArray(args[0]) ? args[0] : []
          result = { ok: true, value: Object.fromEntries(keys.map((k: string) => [k, storage.get(k) ?? null])) }
        } else {
          result = { ok: true, value: undefined }
        }
      } else if (area === 'collections') {
        const name = String(args[0] || '')
        if (method === 'list') {
          result = { ok: true, value: listCollection(name, args[1]) }
        } else if (method === 'count') {
          result = { ok: true, value: listCollection(name, { ...(args[1] || {}), limit: 500 }).length }
        } else if (method === 'upsertMany') {
          for (const item of args[1] || []) {
            if (item?.id) setRow(name, String(item.id), item)
          }
          result = { ok: true, value: undefined }
        } else if (method === 'upsert') {
          const item = args[2]
          const key = item?.id ?? args[1]?.id
          if (key !== undefined) setRow(name, String(key), item)
          result = { ok: true, value: undefined }
        } else if (method === 'insert') {
          const item = args[1]
          const key = item?.id ?? `auto-${++seq}`
          setRow(name, String(key), item)
          result = { ok: true, value: { id: key } }
        } else if (method === 'remove') {
          removeByFilter(name, args[1])
          result = { ok: true, value: undefined }
        } else if (method === 'clear') {
          table(name).clear()
          result = { ok: true, value: undefined }
        } else if (method === 'search') {
          result = { ok: true, value: [] }
        } else {
          result = { ok: true, value: undefined }
        }
      } else {
        result = { ok: true, value: undefined }
      }
    } catch (err: any) {
      result = { ok: false, error: err?.message || String(err) }
    }
    host.runtime?.handleStorageResponse({ type: 'storage-response', requestId: msg.requestId, result })
  }

  function send(msg: any): boolean {
    sent.push(msg)
    if (msg?.type === 'storage-request') respond(msg)
    return true
  }

  function install(): void {
    const proc = process as any
    originalHadSend = Object.prototype.hasOwnProperty.call(proc, 'send')
    originalSend = proc.send
    proc.send = send
  }

  function restore(): void {
    const proc = process as any
    if (originalHadSend) proc.send = originalSend
    else delete proc.send
  }

  function setStorage(key: string, value: any): void {
    storage.set(key, value)
  }

  function getStorage(key: string): any {
    return storage.get(key)
  }

  function seed(collection: string, item: any): void {
    if (!item || item.id === undefined) throw new Error('seed() requires an item with an id')
    setRow(collection, String(item.id), item)
  }

  function getItem(collection: string, id: string): any {
    return collections.get(collection)?.get(id)?.item
  }

  function ids(collection: string): string[] {
    return Array.from(collections.get(collection)?.keys() ?? [])
  }

  function tableSize(collection: string): number {
    return collections.get(collection)?.size ?? 0
  }

  function clearAll(): void {
    storage.clear()
    collections.clear()
    sent.length = 0
  }

  return host
}
