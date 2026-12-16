// src/services/api.ts
// Frontend API client to communicate with the momai-noticias worker
import sdk from 'momai:sdk'
import type {
  FeedResponse,
  BriefingResponse,
  FeedSource,
  UserProfile,
  NewsArticle,
  SavedArticle,
  ArticleFeedback,
  TickerResponse
} from './types'

const COALESCED_READ_COMMANDS = new Set([
  'list_saved_articles',
  'get_feed_feedback',
  'get_profile',
  'list_sources',
  'get_ticker_data'
])

const inFlightReadCommands = new Map<string, Promise<any>>()

function canonicalStringify(value: unknown, seen = new WeakSet<object>()): string {
  if (value === null) return 'null'
  const type = typeof value
  if (type === 'string' || type === 'number' || type === 'boolean') return JSON.stringify(value)
  if (type === 'bigint') return JSON.stringify(String(value))
  if (type === 'undefined' || type === 'function' || type === 'symbol') return 'null'
  if (value instanceof Date) return JSON.stringify(value.toISOString())
  if (Array.isArray(value)) {
    if (seen.has(value)) return '"[Circular]"'
    seen.add(value)
    const out = `[${value.map((item) => canonicalStringify(item, seen)).join(',')}]`
    seen.delete(value)
    return out
  }
  if (type === 'object') {
    const object = value as Record<string, unknown>
    if (seen.has(object)) return '"[Circular]"'
    seen.add(object)
    const entries = Object.keys(object)
      .filter((key) => object[key] !== undefined && typeof object[key] !== 'function' && typeof object[key] !== 'symbol')
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalStringify(object[key], seen)}`)
    seen.delete(object)
    return `{${entries.join(',')}}`
  }
  return 'null'
}

function buildReadKey(toolName: string, args: Record<string, any>): string {
  return `${toolName}:${canonicalStringify(args ?? {})}`
}

function cloneResult<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value
  try {
    if (typeof structuredClone === 'function') return structuredClone(value)
  } catch {
    // Fall through to JSON clone for values structuredClone cannot handle.
  }
  try {
    return JSON.parse(JSON.stringify(value)) as T
  } catch {
    return value
  }
}

export async function executeCommand<T = any>(toolName: string, args: Record<string, any> = {}, timeoutMs = 25000): Promise<T> {
  const shouldCoalesce = COALESCED_READ_COMMANDS.has(toolName)
  const key = shouldCoalesce ? buildReadKey(toolName, args) : ''
  if (shouldCoalesce) {
    const existing = inFlightReadCommands.get(key)
    if (existing) return cloneResult(await existing) as T
  }

  const request = (async () => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort()
        reject(new Error('Request timed out'))
      }, timeoutMs)
    })
    if (timer && typeof (timer as any).unref === 'function') (timer as any).unref()
    try {
      const res = await Promise.race([
        sdk.api.post(
          '/extensions/momai-noticias/command',
          { toolName, args, timeoutMs },
          { signal: controller.signal }
        ),
        timeoutPromise
      ])
      const data = res?.data !== undefined ? res.data : res
      return data as T
    } catch (err: any) {
      const serverError = controller.signal.aborted
        ? 'Request timed out'
        : err?.response?.data?.error || err?.response?.data?.message || err?.message || String(err)
      console.error(`[momai-noticias:api] Command ${toolName} failed:`, serverError)
      return { ok: false, error: serverError } as T
    } finally {
      if (timer) clearTimeout(timer)
    }
  })()

  if (shouldCoalesce) {
    inFlightReadCommands.set(key, request)
    void request.then(() => {
      if (inFlightReadCommands.get(key) === request) inFlightReadCommands.delete(key)
    })
  }

  return cloneResult(await request) as T
}

export const newsApi = {
  getFeed: (params: {
    topic?: string
    language?: string
    limit?: number
    onlyFollowed?: boolean
    session?: boolean
    cursor?: string
    offset?: number
    refresh?: boolean
    seed?: string
  } = {}) => executeCommand<FeedResponse>('get_feed', params),

  searchNews: (query: string, limit = 30) =>
    executeCommand<FeedResponse & { query: string }>('search_news', { query, limit }),

  getBriefing: (limitPerTopic = 3) =>
    executeCommand<BriefingResponse>('get_briefing', { limitPerTopic }),

  listSources: (language?: string) =>
    executeCommand<{ ok: boolean; sources: (FeedSource & { isFollowed: boolean; isBlocked: boolean })[] }>('list_sources', { language }),

  addCustomSource: (url: string, title?: string, language?: string) =>
    executeCommand<{ ok: boolean; source?: FeedSource; error?: string; errorCode?: string; errorParams?: Record<string, string | number> }>('add_custom_source', { url, title, language }),

  discoverFeed: (url: string) =>
    executeCommand<{ ok: boolean; feeds?: { url: string; title?: string }[]; errorCode?: string; errorParams?: Record<string, string | number>; error?: string }>('discover_feed', { url }),

  checkArticleEmbed: (url: string) =>
    executeCommand<{ ok: boolean; embeddable?: boolean; reason?: string; error?: string }>('check_article_embed', { url }),

  saveArticle: (articleId: string) =>
    executeCommand<{ ok: boolean; saved?: boolean; error?: string }>('save_article', { articleId }),

  removeSavedArticle: (articleId: string) =>
    executeCommand<{ ok: boolean; removed?: boolean }>('remove_saved_article', { articleId }),

  listSavedArticles: () =>
    executeCommand<{ ok: boolean; articles: SavedArticle[]; total: number }>('list_saved_articles'),

  getProfile: () =>
    executeCommand<{ ok: boolean; profile: UserProfile }>('get_profile'),

  updateProfile: (updates: Partial<UserProfile>) =>
    executeCommand<{ ok: boolean; profile: UserProfile }>('update_profile', { updates }),

  recordInteraction: (data: {
    type: 'click' | 'view' | 'save'
    articleId: string
    sourceId?: string
    topics?: string[]
    title?: string
  }) => executeCommand<{ ok: boolean }>('record_interaction', data),

  getFeedFeedback: () =>
    executeCommand<{ ok: boolean; feedback: Record<string, ArticleFeedback> }>('get_feed_feedback'),

  setArticleFeedback: (data: {
    articleId: string
    type: ArticleFeedback | null
    sourceId?: string
    topics?: string[]
    title?: string
  }) => executeCommand<{ ok: boolean; feedback?: Record<string, ArticleFeedback>; error?: string }>('set_article_feedback', data),

  refreshFeeds: () =>
    executeCommand<{ ok: boolean; totalArticles: number }>('refresh_feeds', {}, 35000),

  getTickerData: () =>
    executeCommand<TickerResponse>('get_ticker_data', {}, 15000)
}
