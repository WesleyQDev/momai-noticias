// runtime.ts
// MomAI Notícias persistent background worker
// Handles feed collection, caching, ranking, feed discovery, and IPC tools for Assistant and UI

import fs from 'node:fs'
import path from 'node:path'
import { lookup as dnsLookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { parseFeedXml, sanitizeUrl, extractImageFromHtml, decodeFeedBuffer, upgradeImageUrl, MAX_FEED_XML_BYTES } from './src/services/feed-parser.ts'
import { extractFeedUrlsFromHtml, COMMON_FEED_PATHS } from './src/services/discovery.ts'
import { resolveCatalogPath } from './src/services/catalog-path.ts'
import { rankAndFilterFeed, scoreFeedArticles, applyDiversityLimit, decayAffinities } from './src/services/ranking.ts'
import { createFeedPageStore, readFeedPage } from './src/services/feed-pages.ts'
import { resolveFeedSeed, shouldReuseSession } from './src/services/feed-shuffle.ts'
import { evaluateEmbedPolicy } from './src/services/embed-policy.ts'
import { buildFeedMix, spreadSameCategory, ensureFirstOfTopicHasPhoto } from './src/services/feed-mix.ts'
import { extractInterestTerms } from './src/services/interest-terms.ts'
import { classifyTextToTopics } from './src/services/categories.ts'
import { resolveUserProfile, mergeCustomSources, sanitizeProfileUpdates, clampRetentionDays } from './src/services/profile.ts'
import { isPrivateIpAddress, isPrivateNetworkUrl } from './src/services/url-safety.ts'
import { safeArticleUrl } from './src/services/safe-url.ts'
import { fetchMarketQuotes, fetchMarketQuotesSnapshot, extractTickerArticles, buildTickerFeed } from './src/services/market-ticker.ts'
import type { NewsArticle, FeedSource, UserProfile, CanonicalTopic, SavedArticle } from './src/services/types.ts'

function logError(message: string, err?: unknown): void {
  console.error(`[runtime:momai-noticias] ${message}`, err)
}

function logWarn(message: string): void {
  console.warn(`[runtime:momai-noticias] ${message}`)
}

interface ToolParameterSchema {
  type: 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object'
  description?: string
  enum?: Array<string | number | boolean>
  items?: ToolParameterSchema
  properties?: Record<string, ToolParameterSchema>
  required?: string[]
}

export interface RuntimeToolDefinition {
  name: string
  description: string
  parameters: {
    type: 'object'
    properties: Record<string, ToolParameterSchema>
    required?: string[]
  }
  permission: 'allow' | 'ask' | 'deny'
  uiOnly?: boolean
}

// Tool declarations mirror manifest.tools (the host inspects this list to
// validate/hydrate the contract); tests/manifest.test.ts keeps both in sync.
export const tools: RuntimeToolDefinition[] = [
  {
    "name": "get_feed",
    "description": "Retorna o feed personalizado ou filtrado por tópico/idioma com base nos interesses do usuário.",
    "parameters": {
      "type": "object",
      "properties": {
        "topic": {
          "type": "string",
          "description": "Tópico específico (ex: 'tecnologia', 'economia', 'politica', 'ciencia', 'esportes', 'cultura', 'games', 'saude', 'mundo', 'geral')"
        },
        "language": {
          "type": "string",
          "description": "Código do idioma (ex: 'pt-BR', 'en-US', 'es')"
        },
        "limit": {
          "type": "number",
          "description": "Quantidade máxima de notícias (padrão: 40, máx: 100)"
        },
        "onlyFollowed": {
          "type": "boolean",
          "description": "Se true, filtra apenas fontes seguidas explicitamente"
        },
        "offset": {
          "type": "number",
          "description": "Deslocamento da pagina no feed"
        },
        "cursor": {
          "type": "string",
          "description": "Cursor da sessao de scroll infinito"
        },
        "session": {
          "type": "boolean",
          "description": "Se true, abre/mantem uma sessao paginada do feed"
        },
        "refresh": {
          "type": "boolean",
          "description": "Se true, ignora a sessao anterior e gera uma nova ordenacao variada"
        },
        "seed": {
          "type": "string",
          "description": "Semente opcional para variar a ordenacao mantendo a relevancia"
        }
      }
    },
    "permission": "allow"
  },
  {
    "name": "search_news",
    "description": "Pesquisa artigos de notícias no catálogo e índice local por palavra-chave ou termo.",
    "parameters": {
      "type": "object",
      "required": [
        "query"
      ],
      "properties": {
        "query": {
          "type": "string",
          "description": "Termo ou palavra-chave para buscar no título e resumo das notícias"
        },
        "topic": {
          "type": "string",
          "description": "Filtro opcional de tópico"
        },
        "limit": {
          "type": "number",
          "description": "Quantidade máxima de resultados (padrão: 10)"
        }
      }
    },
    "permission": "allow"
  },
  {
    "name": "get_briefing",
    "description": "Retorna um resumo das principais notícias do dia agrupadas por tópicos de interesse.",
    "parameters": {
      "type": "object",
      "properties": {
        "limitPerTopic": {
          "type": "number",
          "description": "Quantidade de notícias por tópico (padrão: 3)"
        }
      }
    },
    "permission": "allow"
  },
  {
    "name": "list_sources",
    "description": "Lista todas as fontes de notícias disponíveis no catálogo e fontes personalizadas do usuário.",
    "parameters": {
      "type": "object",
      "properties": {
        "language": {
          "type": "string",
          "description": "Filtrar por idioma (ex: 'pt-BR', 'en-US')"
        }
      }
    },
    "permission": "allow"
  },
  {
    "name": "add_custom_source",
    "description": "Adiciona uma nova fonte de notícias a partir de URL do site ou feed RSS.",
    "parameters": {
      "type": "object",
      "required": [
        "url"
      ],
      "properties": {
        "url": {
          "type": "string",
          "description": "URL do site ou do feed RSS/Atom"
        },
        "title": {
          "type": "string",
          "description": "Nome personalizado para a fonte (opcional)"
        },
        "language": {
          "type": "string",
          "description": "Idioma da fonte (ex: 'pt-BR')"
        }
      }
    },
    "permission": "allow"
  },
  {
    "name": "save_article",
    "description": "Salva uma notícia na lista de artigos salvos do usuário.",
    "parameters": {
      "type": "object",
      "required": [
        "articleId"
      ],
      "properties": {
        "articleId": {
          "type": "string",
          "description": "ID do artigo a ser salvo"
        }
      }
    },
    "permission": "allow"
  },
  {
    "name": "remove_saved_article",
    "description": "Remove uma notícia da lista de salvos.",
    "parameters": {
      "type": "object",
      "required": [
        "articleId"
      ],
      "properties": {
        "articleId": {
          "type": "string",
          "description": "ID do artigo a ser removido"
        }
      }
    },
    "permission": "allow"
  },
  {
    "name": "get_ticker_data",
    "description": "Retorna cotações de mercado (dólar, euro, ibovespa) e manchetes urgentes ou pesquisas para a faixa ticker.",
    "parameters": {
      "type": "object",
      "properties": {}
    },
    "permission": "allow"
  },
  {
    "name": "check_article_embed",
    "description": "Verifica se a URL de um artigo pode ser exibida no leitor interno, bloqueando endereços de rede privada.",
    "parameters": {
      "type": "object",
      "required": [
        "url"
      ],
      "properties": {
        "url": {
          "type": "string",
          "description": "URL do artigo a ser verificada para exibição no leitor interno"
        }
      }
    },
    "permission": "allow",
    "uiOnly": true
  },
  {
    "name": "clear_cache",
    "description": "Limpa o cache de artigos em memória e persistente e os metadados de requisição dos feeds.",
    "parameters": {
      "type": "object",
      "properties": {}
    },
    "permission": "allow",
    "uiOnly": true
  },
  {
    "name": "discover_feed",
    "description": "Descobre possíveis feeds RSS/Atom a partir da URL de um site ou blog para cadastrar uma fonte personalizada.",
    "parameters": {
      "type": "object",
      "required": [
        "url"
      ],
      "properties": {
        "url": {
          "type": "string",
          "description": "URL do site, blog ou feed a ser analisada"
        }
      }
    },
    "permission": "allow",
    "uiOnly": true
  },
  {
    "name": "get_cache_stats",
    "description": "Retorna estatísticas do cache de notícias: artigos em cache, salvos, retenção e última sincronização.",
    "parameters": {
      "type": "object",
      "properties": {}
    },
    "permission": "allow",
    "uiOnly": true
  },
  {
    "name": "get_feed_feedback",
    "description": "Retorna as reações (like/dislike) salvas por artigo para uso da interface.",
    "parameters": {
      "type": "object",
      "properties": {}
    },
    "permission": "allow",
    "uiOnly": true
  },
  {
    "name": "get_profile",
    "description": "Retorna o perfil de leitura atual do usuário, incluindo idiomas, interesses, fontes e afinidades.",
    "parameters": {
      "type": "object",
      "properties": {}
    },
    "permission": "allow",
    "uiOnly": true
  },
  {
    "name": "list_saved_articles",
    "description": "Lista os artigos salvos pelo usuário em ordem decrescente de salvamento.",
    "parameters": {
      "type": "object",
      "properties": {}
    },
    "permission": "allow",
    "uiOnly": true
  },
  {
    "name": "prune_cache",
    "description": "Remove do cache persistente os artigos mais antigos que o período de retenção informado.",
    "parameters": {
      "type": "object",
      "properties": {
        "retentionDays": {
          "type": "number",
          "description": "Dias de retenção (padrão: o valor do perfil do usuário ou 3)"
        }
      }
    },
    "permission": "allow",
    "uiOnly": true
  },
  {
    "name": "record_interaction",
    "description": "Registra uma interação do usuário com um artigo (click, view ou save) para atualizar artigos vistos e afinidades.",
    "parameters": {
      "type": "object",
      "required": [
        "type",
        "articleId"
      ],
      "properties": {
        "type": {
          "type": "string",
          "enum": [
            "click",
            "view",
            "save"
          ],
          "description": "Tipo de interação do usuário"
        },
        "articleId": {
          "type": "string",
          "description": "ID do artigo com o qual o usuário interagiu"
        },
        "sourceId": {
          "type": "string",
          "description": "ID da fonte do artigo (opcional)"
        },
        "topics": {
          "type": "array",
          "items": {
            "type": "string"
          },
          "description": "Tópicos canônicos do artigo (opcional)"
        },
        "title": {
          "type": "string",
          "description": "Título do artigo para extração de termos de afinidade (opcional)"
        }
      }
    },
    "permission": "allow",
    "uiOnly": true
  },
  {
    "name": "refresh_feeds",
    "description": "Força a sincronização dos feeds ativos e retorna o total de artigos disponíveis no cache.",
    "parameters": {
      "type": "object",
      "properties": {}
    },
    "permission": "allow",
    "uiOnly": true
  },
  {
    "name": "set_article_feedback",
    "description": "Define ou remove a reação (like/dislike) de um artigo e ajusta a afinidade aprendida do usuário.",
    "parameters": {
      "type": "object",
      "required": [
        "articleId"
      ],
      "properties": {
        "articleId": {
          "type": "string",
          "description": "ID do artigo a receber a reação"
        },
        "type": {
          "type": "string",
          "enum": [
            "like",
            "dislike"
          ],
          "description": "Reação a aplicar; envie null ou omita para remover a reação"
        },
        "sourceId": {
          "type": "string",
          "description": "ID da fonte do artigo (opcional)"
        },
        "topics": {
          "type": "array",
          "items": {
            "type": "string"
          },
          "description": "Tópicos canônicos do artigo (opcional)"
        },
        "title": {
          "type": "string",
          "description": "Título do artigo para extração de termos de afinidade (opcional)"
        }
      }
    },
    "permission": "allow",
    "uiOnly": true
  },
  {
    "name": "update_profile",
    "description": "Atualiza campos do perfil de leitura do usuário a partir da interface, como idiomas, interesses, fontes e retenção.",
    "parameters": {
      "type": "object",
      "required": [
        "updates"
      ],
      "properties": {
        "updates": {
          "type": "object",
          "description": "Campos parciais do perfil a atualizar",
          "properties": {
            "onboardingCompleted": {
              "type": "boolean",
              "description": "Se o onboarding foi concluído"
            },
            "languages": {
              "type": "array",
              "items": {
                "type": "string"
              },
              "description": "Idiomas selecionados pelo usuário"
            },
            "interests": {
              "type": "array",
              "items": {
                "type": "string"
              },
              "description": "Tópicos de interesse do usuário"
            },
            "followedSources": {
              "type": "array",
              "items": {
                "type": "string"
              },
              "description": "IDs das fontes seguidas"
            },
            "blockedSources": {
              "type": "array",
              "items": {
                "type": "string"
              },
              "description": "IDs das fontes bloqueadas"
            },
            "mutedKeywords": {
              "type": "array",
              "items": {
                "type": "string"
              },
              "description": "Palavras-chave silenciadas"
            },
            "customSources": {
              "type": "array",
              "items": {
                "type": "object",
                "description": "Fonte personalizada cadastrada pelo usuário"
              },
              "description": "Fontes personalizadas do usuário"
            },
            "retentionDays": {
              "type": "number",
              "description": "Dias de retenção de artigos no cache (1 a 30)"
            },
            "autoSyncIntervalMinutes": {
              "type": "number",
              "description": "Intervalo de sincronização automática em minutos"
            },
            "tickerTypes": {
              "type": "array",
              "items": {
                "type": "string"
              },
              "description": "Tipos de conteúdo exibidos na faixa de notícias"
            }
          }
        }
      }
    },
    "permission": "allow",
    "uiOnly": true
  }
]

function safeSend(msg: any) {
  try {
    if (typeof process.send === 'function') {
      process.send(msg)
    }
  } catch (err) {
    logError('Failed to send IPC message:', err)
  }
}

// Persistent-worker mode is the only context where this module owns the
// process: it receives IPC commands and keeps timers/state alive. When the
// backend loads the runtime in-process (non-background extensions), global
// handlers would leak into the host process, so they stay disabled here.
const IS_PERSISTENT = process.env.MOMAI_PERSISTENT === 'true'

export function handleFatalUncaughtException(error: unknown, exit: (code: number) => never = process.exit): void {
  logError('Uncaught exception:', error)
  exit(1)
}

if (IS_PERSISTENT) {
  process.on('uncaughtException', (err: any) => {
    // The worker state is unknown after an uncaught exception; exit so the
    // host supervisor restarts a clean worker instead of serving stale data.
    handleFatalUncaughtException(err)
  })
  process.on('unhandledRejection', (reason: any) => {
    logError('Unhandled rejection:', reason)
  })
}
import { createIpcNewsStorage } from './storage-ipc.ts'

let storageResponseListener: ((msg: any) => void) | null = null
const storageBridge = createIpcNewsStorage({
  send: safeSend,
  onResponse: (listener) => {
    storageResponseListener = listener
  }
})

// Routes a host storage response to the bridge. The IPC handler uses it and
// the integration tests call it directly, since they cannot emit on the
// process 'message' channel without colliding with the test runner.
export function handleStorageResponse(msg: any): void {
  try {
    storageResponseListener?.(msg)
  } catch (err) {
    logError('Failed to route storage response:', err)
  }
}

function isWebUrl(value: string): boolean {
  try {
    const parsed = new URL(value)
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && !parsed.username && !parsed.password
  } catch {
    return false
  }
}

export function validateCatalogSources(raw: unknown): { sources: FeedSource[]; rejected: number } {
  if (!Array.isArray(raw)) return { sources: [], rejected: 1 }
  const sources: FeedSource[] = []
  const seenIds = new Set<string>()
  let rejected = 0

  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') {
      rejected += 1
      continue
    }
    const record = entry as Record<string, any>
    const id = typeof record.id === 'string' ? record.id.trim() : ''
    const feed = typeof record.feed === 'string' ? record.feed.trim() : ''
    const language = typeof record.language === 'string' ? record.language.trim() : ''
    const topics: CanonicalTopic[] = Array.isArray(record.topics)
      ? record.topics
        .filter((t: unknown) => typeof t === 'string' && t.trim())
        .map((t: string) => t.trim() as CanonicalTopic)
      : []
    if (!id || !language || topics.length === 0 || !isWebUrl(feed) || seenIds.has(id)) {
      rejected += 1
      continue
    }
    const title = typeof record.title === 'string' && record.title.trim() ? record.title.trim() : id
    const homepage = typeof record.homepage === 'string' && isWebUrl(record.homepage.trim())
      ? record.homepage.trim()
      : new URL(feed).origin
    const source: FeedSource = { id, title, homepage, feed, language, topics }
    if (typeof record.region === 'string' && record.region.trim()) source.region = record.region.trim()
    if (typeof record.isCustom === 'boolean') source.isCustom = record.isCustom
    if (typeof record.enabled === 'boolean') source.enabled = record.enabled
    seenIds.add(id)
    sources.push(source)
  }

  return { sources, rejected }
}

// Load Catalog
let curatedSources: FeedSource[] = []
try {
  const currentDir = typeof __dirname !== 'undefined' ? __dirname : process.cwd()
  const catalogPath = resolveCatalogPath(process.argv[3], currentDir, process.cwd())
  if (catalogPath) {
    const parsedCatalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'))
    const validation = validateCatalogSources(parsedCatalog)
    curatedSources = validation.sources
    if (!Array.isArray(parsedCatalog)) {
      logError('Catalog must be a JSON array; ignoring catalog.')
    } else if (validation.rejected > 0) {
      logWarn(`Catalog: discarded ${validation.rejected} invalid or duplicate entries.`)
    }
  }
} catch (e: any) {
  logError('Failed to load catalog.json:', e?.message || e)
}

// In-Memory Cache
export const FEED_CACHE_SCHEMA_VERSION = 2
const MAX_STORED_ARTICLES_READ = 2000
// Storage cap for feed_cache, equal to the cold-load read cap: only the
// newest articles are kept. Age retention alone does not bound the row
// count (many sources inside retentionDays can exceed the cap), which left
// every cold load truncated (and warning) until the excess aged out.
const FEED_CACHE_MAX_ARTICLES = MAX_STORED_ARTICLES_READ
const PERSIST_CHUNK = 1000
const IN_MEMORY_ARTICLES_MAX = 5000
const FEED_HTTP_CACHE_MAX = 500
const AFFINITY_MAX_ENTRIES = 200
type StoredArticle = NewsArticle & { fetchedAt?: number; schemaVersion?: number }
interface FeedHttpCacheEntry {
  etag?: string
  lastModified?: string
  lastFetchedAt: number
  nextRetryAt?: number
}
const inMemoryArticles = new Map<string, StoredArticle>()
const feedHttpCache = new Map<string, FeedHttpCacheEntry>()
const dnsSafetyCache = new Map<string, { privateHost: boolean; expiresAt: number }>()
const OG_IMAGE_CACHE_MAX = 500
const OG_IMAGE_SUCCESS_TTL_MS = 24 * 60 * 60 * 1000
const OG_IMAGE_FAILURE_TTL_MS = 10 * 60 * 1000
const OG_IMAGE_CONCURRENCY = 3
const OG_FETCH_TIMEOUT_MS = 4000
type OgImageCacheEntry = { url?: string; expiresAt: number }
const ogImageCache = new Map<string, OgImageCacheEntry>()
const ogImageInFlight = new Map<string, Promise<string | undefined>>()
const ogImageQueue: Array<() => void> = []
let ogImageActive = 0
const embedPolicyCache = new Map<string, { embeddable: boolean; reason?: string }>()
const EMBED_POLICY_CACHE_MAX = 500
const DNS_SAFETY_CACHE_MAX = 500
const DNS_SAFETY_CACHE_TTL_MS = 5 * 60 * 1000
// Scroll sessions for the infinite feed (see src/services/feed-pages.ts).
let feedPageStore = createFeedPageStore()

function closeAllFeedPageSessions(): void {
  feedPageStore = createFeedPageStore()
}

function setCapped<K, V>(map: Map<K, V>, key: K, value: V, maxEntries: number): void {
  if (map.has(key)) map.delete(key)
  const limit = Math.max(1, maxEntries)
  while (map.size >= limit) {
    const oldest = map.keys().next().value
    if (oldest === undefined) break
    map.delete(oldest)
  }
  map.set(key, value)
}

function getCapped<K, V>(map: Map<K, V>, key: K): V | undefined {
  const value = map.get(key)
  if (value === undefined) return undefined
  map.delete(key)
  map.set(key, value)
  return value
}

function capAffinityMap(
  map: Record<string, number> | undefined,
  maxEntries = AFFINITY_MAX_ENTRIES
): Record<string, number> {
  if (!map || typeof map !== 'object') return {}
  const entries = Object.entries(map)
    .map(([key, value]) => [key, Number(value)] as [string, number])
    .filter(([key, value]) => key && Number.isFinite(value))
  if (entries.length <= maxEntries) return Object.fromEntries(entries)
  entries.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
  return Object.fromEntries(entries.slice(0, maxEntries))
}

const OG_HTML_LIMIT_BYTES = 128 * 1024
const DISCOVERY_HTML_LIMIT_BYTES = 1024 * 1024
const DISCOVERY_FEED_PROBE_LIMIT_BYTES = 256 * 1024
const MAX_REDIRECTS = 5

class ResponseTooLargeError extends Error {
  constructor(message = 'Response body exceeds size limit') {
    super(message)
    this.name = 'ResponseTooLargeError'
  }
}

class SafeFetchError extends Error {
  code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'SafeFetchError'
    this.code = code
  }
}

async function discardBody(res: Response): Promise<void> {
  try {
    const body = res.body as ReadableStream<Uint8Array> | null
    if (body && typeof body.cancel === 'function') {
      await body.cancel()
    }
  } catch {}
}

// Reads at most maxBytes from a response. Strict mode rejects larger bodies
// (feeds); truncate mode keeps the beginning (HTML head/discovery).
async function readLimitedBytes(res: Response, maxBytes: number, truncate: boolean): Promise<Buffer> {
  const body = res.body as ReadableStream<Uint8Array> | null
  if (!body || typeof (body as any).getReader !== 'function') {
    let buffer: Buffer
    if (typeof res.arrayBuffer === 'function') {
      buffer = Buffer.from(await res.arrayBuffer())
    } else {
      buffer = Buffer.from(await res.text(), 'utf8')
    }
    if (buffer.length > maxBytes) {
      if (!truncate) throw new ResponseTooLargeError()
      return buffer.subarray(0, maxBytes)
    }
    return buffer
  }

  const reader = body.getReader()
  const chunks: Buffer[] = []
  let total = 0
  try {
    while (true) {
      if (truncate && total >= maxBytes) break
      const { done, value } = await reader.read()
      if (done) break
      if (!value || value.length === 0) continue
      const chunk = Buffer.from(value)
      if (truncate) {
        const remaining = maxBytes - total
        if (remaining <= 0) break
        if (chunk.length > remaining) {
          chunks.push(chunk.subarray(0, remaining))
          total += remaining
          break
        }
        chunks.push(chunk)
        total += chunk.length
      } else {
        if (total + chunk.length > maxBytes) throw new ResponseTooLargeError()
        chunks.push(chunk)
        total += chunk.length
      }
    }
  } finally {
    try {
      await reader.cancel()
    } catch {}
  }
  return Buffer.concat(chunks, total)
}

// Reads only the beginning of an HTML response: article pages can be several
// megabytes and all the og:image meta tags live in the <head>.
export async function readLimitedText(res: Response, maxBytes: number): Promise<string> {
  const buffer = await readLimitedBytes(res, maxBytes, true)
  return buffer.toString('utf8')
}

async function isResolvedHostPrivate(hostname: string): Promise<boolean> {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (!host) return true
  if (isIP(host) !== 0) return isPrivateIpAddress(host)

  const now = Date.now()
  const cached = dnsSafetyCache.get(host)
  if (cached && cached.expiresAt > now) return cached.privateHost

  try {
    const addresses = await dnsLookup(host, { all: true, verbatim: true })
    if (!Array.isArray(addresses) || addresses.length === 0) return true
    const privateHost = addresses.some((entry) => isPrivateIpAddress(String(entry?.address || '')))
    setCapped(
      dnsSafetyCache,
      host,
      { privateHost, expiresAt: now + DNS_SAFETY_CACHE_TTL_MS },
      DNS_SAFETY_CACHE_MAX
    )
    return privateHost
  } catch {
    // Fail closed: if the host cannot be resolved we do not fetch it.
    return true
  }
}

async function validateRemoteUrl(
  rawUrl: string
): Promise<
  | { ok: true; url: string }
  | { ok: false; errorCode: 'invalid_url' | 'private_url'; error: string }
> {
  let parsed: URL
  try {
    parsed = new URL(String(rawUrl || '').trim())
  } catch {
    return { ok: false, errorCode: 'invalid_url', error: 'URL inválida.' }
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, errorCode: 'invalid_url', error: 'Apenas URLs http/https são permitidas.' }
  }
  if (parsed.username || parsed.password) {
    return { ok: false, errorCode: 'invalid_url', error: 'URL com credenciais não permitida.' }
  }
  if (!parsed.hostname) {
    return { ok: false, errorCode: 'invalid_url', error: 'URL inválida.' }
  }
  if (isPrivateNetworkUrl(parsed.toString())) {
    return { ok: false, errorCode: 'private_url', error: 'Endereço de rede privada não permitido.' }
  }
  const hostname = parsed.hostname.replace(/^\[|\]$/g, '')
  if (await isResolvedHostPrivate(hostname)) {
    return { ok: false, errorCode: 'private_url', error: 'Endereço de rede privada não permitido.' }
  }
  return { ok: true, url: parsed.toString() }
}

// Fetches with manual redirect handling: every hop is validated (scheme,
// credentials, private/literal host and DNS resolution) and the timeout stays
// active until the caller finishes consuming the body.
async function fetchWithSafeRedirects<T>(
  rawUrl: string,
  options: {
    headers?: Record<string, string>
    timeoutMs: number
    maxRedirects?: number
    consume: (res: Response, finalUrl: string) => Promise<T>
  }
): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs)
  try {
    let currentUrl = rawUrl
    const maxRedirects = options.maxRedirects ?? MAX_REDIRECTS
    for (let redirects = 0; ; redirects++) {
      const validation = await validateRemoteUrl(currentUrl)
      if (!validation.ok) throw new SafeFetchError(validation.errorCode, validation.error)
      currentUrl = validation.url
      const res = await fetch(currentUrl, {
        headers: options.headers,
        redirect: 'manual',
        signal: controller.signal
      })
      if (res.status >= 300 && res.status < 400 && res.status !== 304) {
        const location = res.headers.get('location')
        await discardBody(res)
        if (!location) throw new SafeFetchError('invalid_redirect', 'Redirecionamento sem destino.')
        if (redirects >= maxRedirects) throw new SafeFetchError('too_many_redirects', 'Muitos redirecionamentos.')
        try {
          currentUrl = new URL(location, currentUrl).toString()
        } catch {
          throw new SafeFetchError('invalid_redirect', 'Destino de redirecionamento inválido.')
        }
        continue
      }
      return await options.consume(res, currentUrl)
    }
  } finally {
    clearTimeout(timer)
  }
}

const USER_AGENT = 'MomAI-News-Reader/1.0 (+https://github.com/WesleyQDev/momai)'
const FETCH_TIMEOUT_MS = 15000
const FEED_REFRESH_INTERVAL_MS = 15 * 60 * 1000
const FEED_RATE_LIMIT_RETRY_MS = 15 * 60 * 1000
const FEED_ERROR_RETRY_MS = 60 * 1000

function finiteTimestamp(value: unknown): number {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? n : 0
}

function articleFreshnessTimestamp(article: { publishedAt?: unknown; fetchedAt?: unknown }): number {
  return finiteTimestamp(article.publishedAt) || finiteTimestamp(article.fetchedAt)
}

function isArticleExpired(article: { publishedAt?: unknown; fetchedAt?: unknown }, cutoff: number): boolean {
  const now = Date.now()
  const published = finiteTimestamp(article.publishedAt)
  const effective =
    published > 0 && published <= now
      ? published
      : finiteTimestamp(article.fetchedAt) > 0
        ? Math.min(finiteTimestamp(article.fetchedAt), now)
        : 0
  return effective === 0 || effective < cutoff
}

function migrateStoredArticle(article: StoredArticle): { article: StoredArticle; changed: boolean } {
  const fetchedAt = finiteTimestamp(article.fetchedAt)
  const needsFetchedAt = fetchedAt === 0
  const needsVersion = article.schemaVersion !== FEED_CACHE_SCHEMA_VERSION
  if (!needsFetchedAt && !needsVersion) return { article, changed: false }
  return {
    article: {
      ...article,
      fetchedAt: fetchedAt || finiteTimestamp(article.publishedAt) || Date.now(),
      schemaVersion: FEED_CACHE_SCHEMA_VERSION
    },
    changed: true
  }
}

// Helper to get or initialize user profile
async function getUserProfile(): Promise<UserProfile> {
  try {
    const profile = await storageBridge.storage.get('news_user_profile')
    if (profile && typeof profile === 'object') {
      return resolveUserProfile(profile, curatedSources)
    }
  } catch (err) {
    logError('Failed to read profile; using defaults:', err)
  }
  return resolveUserProfile(null, curatedSources)
}

async function saveUserProfile(profile: UserProfile): Promise<void> {
  profile.affinityBySource = capAffinityMap(profile.affinityBySource)
  profile.affinityByTopic = capAffinityMap(profile.affinityByTopic)
  profile.affinityByTerm = capAffinityMap(profile.affinityByTerm)
  try {
    await storageBridge.storage.set('news_user_profile', profile)
  } catch (err) {
    logError('Failed to save profile:', err)
    throw err
  }
}

// Refreshes only the sync mark from a fresh read, so a sync that finished
// while tool calls changed the profile cannot overwrite those changes with a
// stale snapshot.
async function markLastSync(): Promise<void> {
  try {
    const current = await getUserProfile()
    current.lastSyncAt = Date.now()
    await saveUserProfile(current)
  } catch (err) {
    logError('Failed to update lastSyncAt:', err)
  }
}

async function getSeenArticleIds(): Promise<Set<string>> {
  try {
    const seen = await storageBridge.storage.get('news_seen_articles')
    if (Array.isArray(seen)) {
      return new Set(seen.slice(-500))
    }
  } catch (err) {
    logError('Failed to read seen article ids:', err)
  }
  return new Set()
}

function shouldFetchSource(feedUrl: string, now: number): boolean {
  const cached = feedHttpCache.get(feedUrl)
  if (!cached) return true
  if (cached.nextRetryAt !== undefined) return now >= cached.nextRetryAt
  return now - cached.lastFetchedAt > FEED_REFRESH_INTERVAL_MS
}

// Fetch single feed with timeout, backoff, and caching headers
// Fetch single feed with timeout, backoff, and caching headers
export async function fetchSingleFeed(source: FeedSource): Promise<StoredArticle[]> {
  try {
    const headers: Record<string, string> = {
      'User-Agent': USER_AGENT,
      'Accept': 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*'
    }

    const cachedHeaders = feedHttpCache.get(source.feed)
    if (cachedHeaders?.etag) headers['If-None-Match'] = cachedHeaders.etag
    if (cachedHeaders?.lastModified) headers['If-Modified-Since'] = cachedHeaders.lastModified

    return await fetchWithSafeRedirects(source.feed, {
      headers,
      timeoutMs: FETCH_TIMEOUT_MS,
      consume: async (res) => {
        if (res.status === 304) {
          await discardBody(res)
          setCapped(feedHttpCache, source.feed, {
            etag: cachedHeaders?.etag,
            lastModified: cachedHeaders?.lastModified,
            lastFetchedAt: Date.now()
          }, FEED_HTTP_CACHE_MAX)
          return []
        }

        if (!res.ok) {
          await discardBody(res)
          const now = Date.now()
          const isRateLimited = res.status === 429
          setCapped(feedHttpCache, source.feed, {
            etag: cachedHeaders?.etag,
            lastModified: cachedHeaders?.lastModified,
            lastFetchedAt: now,
            nextRetryAt: now + (isRateLimited ? FEED_RATE_LIMIT_RETRY_MS : FEED_ERROR_RETRY_MS)
          }, FEED_HTTP_CACHE_MAX)
          if (!isRateLimited) {
            logWarn(`Feed ${source.id} responded HTTP ${res.status}; retrying later.`)
          }
          return []
        }

        const etag = res.headers.get('etag') || undefined
        const lastModified = res.headers.get('last-modified') || undefined
        const fetchedAt = Date.now()
        setCapped(feedHttpCache, source.feed, {
          etag,
          lastModified,
          lastFetchedAt: fetchedAt
        }, FEED_HTTP_CACHE_MAX)

        const contentType = res.headers.get('content-type') || ''
        const body = await readLimitedBytes(res, MAX_FEED_XML_BYTES, false)
        const xml = decodeFeedBuffer(body, contentType)
        const parsed = parseFeedXml(xml, source)
        const stamped: StoredArticle[] = parsed.map((article) => ({
          ...article,
          fetchedAt,
          schemaVersion: FEED_CACHE_SCHEMA_VERSION
        }))

        // Store in memory (persistence is batched by performSyncActiveFeeds: one
        // storage transaction per sync instead of one per feed).
        for (const article of stamped) {
          setCapped(inMemoryArticles, article.id, article, IN_MEMORY_ARTICLES_MAX)
        }
        return stamped
      }
    })
  } catch (err: any) {
    logError(`Failed to fetch feed ${source.id} (${source.feed}):`, err?.message || err)
    const cached = feedHttpCache.get(source.feed)
    const now = Date.now()
    setCapped(feedHttpCache, source.feed, {
      etag: cached?.etag,
      lastModified: cached?.lastModified,
      lastFetchedAt: now,
      nextRetryAt: now + FEED_ERROR_RETRY_MS
    }, FEED_HTTP_CACHE_MAX)
    return []
  }
}

// Lazy OpenGraph image fetcher with positive/negative TTL and in-flight dedup
function extractOgImageFromHtml(html: string, pageUrl: string): string | undefined {
  const ogMatch = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
                  html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i) ||
                  html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i)
  if (!ogMatch || !ogMatch[1]) return undefined

  const rawImg = ogMatch[1].trim().replace(/&amp;/g, '&')
  if (!rawImg) return undefined
  let resolved: string
  try {
    resolved = new URL(rawImg, pageUrl).toString()
  } catch {
    return undefined
  }
  let parsed: URL
  try {
    parsed = new URL(resolved)
  } catch {
    return undefined
  }
  // Only public http(s) image URLs are stored; data:, javascript: and
  // malformed values are dropped instead of falling back to the raw value.
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined
  if (parsed.username || parsed.password) return undefined
  if (isPrivateNetworkUrl(resolved)) return undefined
  return upgradeImageUrl(resolved) || resolved
}

async function performOgImageFetch(url: string): Promise<string | undefined> {
  try {
    const page = await fetchWithSafeRedirects(url, {
      headers: { 'User-Agent': USER_AGENT },
      timeoutMs: OG_FETCH_TIMEOUT_MS,
      consume: async (res, finalUrl) => {
        if (!res.ok) {
          await discardBody(res)
          return undefined
        }
        const html = await readLimitedText(res, OG_HTML_LIMIT_BYTES)
        return { html, finalUrl }
      }
    })
    if (!page) return undefined
    return extractOgImageFromHtml(page.html, page.finalUrl)
  } catch {
    // OG lookup is best-effort and its failures are cached like a missing image.
    return undefined
  }
}

export async function fetchOgImage(url: string): Promise<string | undefined> {
  if (!url || isPrivateNetworkUrl(url)) return undefined
  const now = Date.now()
  const cached = ogImageCache.get(url)
  if (cached) {
    if (now < cached.expiresAt) {
      getCapped(ogImageCache, url)
      return cached.url
    }
    ogImageCache.delete(url)
  }
  const existing = ogImageInFlight.get(url)
  if (existing) return existing

  const task = performOgImageFetch(url)
    .then((result) => {
      const ttl = result ? OG_IMAGE_SUCCESS_TTL_MS : OG_IMAGE_FAILURE_TTL_MS
      setCapped(ogImageCache, url, { url: result, expiresAt: Date.now() + ttl }, OG_IMAGE_CACHE_MAX)
      return result
    })
    .finally(() => {
      ogImageInFlight.delete(url)
    })
  ogImageInFlight.set(url, task)
  return task
}

function scheduleOgImageFetch(url: string, onResult: (image: string | undefined) => void): void {
  const start = () => {
    ogImageActive += 1
    fetchOgImage(url)
      .then(onResult)
      .catch((err) => logError('OG image lookup failed:', err))
      .finally(() => {
        ogImageActive -= 1
        const next = ogImageQueue.shift()
        if (next) next()
      })
  }
  if (ogImageActive < OG_IMAGE_CONCURRENCY) start()
  else ogImageQueue.push(start)
}

const DISCOVERY_BUDGET_MS = 6000
const DISCOVERY_PAGE_TIMEOUT_MS = 4000
const DISCOVERY_PROBE_TIMEOUT_MS = 2000
const DISCOVERY_PROBE_CONCURRENCY = 3

function discoveryTimeoutError(): { ok: false; errorCode: string; error: string } {
  return { ok: false, errorCode: 'discovery_timeout', error: 'Tempo esgotado ao procurar o feed.' }
}

async function probeCommonFeedPaths(origin: string, deadline: number): Promise<string | null> {
  let nextIndex = 0
  let found: string | null = null
  const worker = async () => {
    while (!found && nextIndex < COMMON_FEED_PATHS.length) {
      const remaining = deadline - Date.now()
      if (remaining <= 0) return
      const commonPath = COMMON_FEED_PATHS[nextIndex++]
      const testUrl = new URL(commonPath, origin).toString()
      try {
        const probeText = await fetchWithSafeRedirects(testUrl, {
          headers: { 'User-Agent': USER_AGENT },
          timeoutMs: Math.min(DISCOVERY_PROBE_TIMEOUT_MS, remaining),
          consume: async (testRes) => {
            if (!testRes.ok) {
              await discardBody(testRes)
              return ''
            }
            return readLimitedText(testRes, DISCOVERY_FEED_PROBE_LIMIT_BYTES)
          }
        })
        if (probeText.includes('<rss') || probeText.includes('<feed')) {
          found = testUrl
          return
        }
      } catch {
        // Missing/failed common paths are expected; keep probing within budget.
      }
    }
  }
  const workers = Array.from(
    { length: Math.min(DISCOVERY_PROBE_CONCURRENCY, COMMON_FEED_PATHS.length) },
    () => worker()
  )
  await Promise.all(workers)
  return found
}

type ErrorParams = Record<string, string | number>

// Discover RSS/Atom feed from website URL within a bounded time budget
export async function discoverFeedUrl(
  rawSiteUrl: string,
  budgetMs = DISCOVERY_BUDGET_MS
): Promise<{ ok: boolean; feeds?: { url: string; title?: string }[]; error?: string; errorCode?: string; errorParams?: ErrorParams }> {
  const deadline = Date.now() + Math.max(100, budgetMs)
  try {
    let target = String(rawSiteUrl || '').trim()
    if (!target) {
      return { ok: false, errorCode: 'invalid_url', error: 'URL inválida.' }
    }
    if (!/^https?:\/\//i.test(target)) {
      if (/^[a-z][a-z0-9+.-]*:/i.test(target)) {
        return { ok: false, errorCode: 'invalid_url', error: 'Apenas URLs http/https são permitidas.' }
      }
      target = 'https://' + target
    }

    // User/assistant supplied URLs must not reach internal services.
    if (isPrivateNetworkUrl(target)) {
      return { ok: false, errorCode: 'private_url' }
    }

    const pageTimeout = Math.min(DISCOVERY_PAGE_TIMEOUT_MS, deadline - Date.now())
    if (pageTimeout <= 0) return discoveryTimeoutError()
    const main = await fetchWithSafeRedirects(target, {
      headers: { 'User-Agent': USER_AGENT },
      timeoutMs: pageTimeout,
      consume: async (res, finalUrl) => {
        if (!res.ok) {
          await discardBody(res)
          return { ok: false as const, status: res.status, finalUrl, contentType: '', text: '' }
        }
        const contentType = res.headers.get('content-type') || ''
        const text = await readLimitedText(res, DISCOVERY_HTML_LIMIT_BYTES)
        return { ok: true as const, status: res.status, finalUrl, contentType, text }
      }
    })

    if (!main.ok) {
      return { ok: false, errorCode: 'source_http_error', errorParams: { status: main.status } }
    }

    const { contentType, text, finalUrl } = main

    // If the URL itself is already XML/RSS
    if (contentType.includes('xml') || text.includes('<rss') || text.includes('<feed')) {
      return {
        ok: true,
        feeds: [{ url: finalUrl, title: 'Feed RSS' }]
      }
    }

    // Extract from HTML <link rel="alternate"> and revalidate every candidate
    // (including DNS) before handing it back to the caller.
    const extracted = extractFeedUrlsFromHtml(text, finalUrl)
    if (extracted.length > 0) {
      const safeFeeds: { url: string; title?: string }[] = []
      for (const feed of extracted) {
        const validation = await validateRemoteUrl(feed.feedUrl)
        if (!validation.ok) continue
        safeFeeds.push({ url: validation.url, title: feed.title || 'Feed Descoberto' })
      }
      if (safeFeeds.length > 0) return { ok: true, feeds: safeFeeds }
    }

    // Try common feed paths within the remaining budget.
    if (Date.now() >= deadline) return discoveryTimeoutError()
    const urlObj = new URL(finalUrl)
    const commonUrl = await probeCommonFeedPaths(urlObj.origin, deadline)
    if (commonUrl) {
      return { ok: true, feeds: [{ url: commonUrl, title: 'Feed RSS' }] }
    }

    return { ok: false, errorCode: 'feed_not_found' }
  } catch (err: any) {
    if (Date.now() >= deadline || err?.name === 'AbortError') return discoveryTimeoutError()
    if (err instanceof SafeFetchError) {
      if (err.code === 'private_url') return { ok: false, errorCode: 'private_url' }
      if (err.code === 'invalid_url') return { ok: false, errorCode: 'invalid_url' }
    }
    return {
      ok: false,
      errorCode: 'discovery_failed',
      ...(err?.message ? { errorParams: { message: String(err.message) } } : {})
    }
  }
}

// Fetch all active feeds based on user profile


const BREAKING_ALERT_WINDOW_MS = 90 * 60 * 1000
const BREAKING_ALERT_MAX_IDS = 500
const emittedBreakingIds = new Set<string>()

// Emits at most one urgent-news event per sync, only for a fresh article from
// a source the user follows. Automations listening to news_breaking_alert get
// a real signal without a notification storm.
function emitBreakingAlert(profile: UserProfile, articles: NewsArticle[]): void {
  const followed = new Set(profile.followedSources || [])
  if (followed.size === 0) return

  const now = Date.now()
  const cutoff = now - BREAKING_ALERT_WINDOW_MS
  let candidate: NewsArticle | null = null
  for (const article of articles) {
    if (!article.id || !followed.has(article.sourceId)) continue
    // Future-dated entries are not trusted as breaking news.
    if (!article.publishedAt || article.publishedAt > now || article.publishedAt < cutoff) continue
    if (emittedBreakingIds.has(article.id)) continue
    if (!candidate || article.publishedAt > candidate.publishedAt) candidate = article
  }
  if (!candidate) return

  emittedBreakingIds.add(candidate.id)
  if (emittedBreakingIds.size > BREAKING_ALERT_MAX_IDS) {
    const oldest = emittedBreakingIds.values().next().value
    if (oldest !== undefined) emittedBreakingIds.delete(oldest)
  }
  safeSend({
    type: 'event',
    eventType: 'news_breaking_alert',
    data: { title: candidate.title, sourceName: candidate.sourceName, url: candidate.url }
  })
}

async function performSyncActiveFeeds(force: boolean): Promise<void> {
  const profile = await getUserProfile()
  const allSources = [...curatedSources, ...(profile.customSources || [])]

  // Filter sources relevant to user languages or explicitly followed
  const relevantSources = allSources.filter((s) => {
    if (s.enabled === false) return false
    const isLangMatch = profile.languages && profile.languages.includes(s.language)
    const isFollowed = profile.followedSources && profile.followedSources.includes(s.id)
    const isBlocked = profile.blockedSources && profile.blockedSources.includes(s.id)
    return !isBlocked && (isLangMatch || isFollowed)
  })

  const now = Date.now()
  const sourcesToFetch = force
    ? relevantSources
    : relevantSources.filter((s) => shouldFetchSource(s.feed, now))

  // Prioritize primary portals and followed sources first so headline and top feed are ready rapidly
  const sortedSources = [...sourcesToFetch].sort((a, b) => {
    const aFollowed = profile.followedSources?.includes(a.id) ? 1 : 0
    const bFollowed = profile.followedSources?.includes(b.id) ? 1 : 0
    if (aFollowed !== bFollowed) return bFollowed - aFollowed
    const aMain = (a.topics?.includes('geral') || a.id.includes('geral') || a.id.includes('g1') || a.id.includes('folha') || a.id.includes('bbc') || a.id.includes('uol')) ? 1 : 0
    const bMain = (b.topics?.includes('geral') || b.id.includes('geral') || b.id.includes('g1') || b.id.includes('folha') || b.id.includes('bbc') || b.id.includes('uol')) ? 1 : 0
    return bMain - aMain
  })

  // Concurrency-limited fetch (max 5 simultaneous). Articles are persisted
  // once at the end (chunked) so a 25-feed sync costs one storage transaction
  // instead of 25 synchronous SQLite writes on the host event loop.
  const batchSize = 5
  const pendingPersistence: StoredArticle[] = []
  for (let i = 0; i < sortedSources.length; i += batchSize) {
    const batch = sortedSources.slice(i, i + batchSize)
    const results = await Promise.all(batch.map((s) => fetchSingleFeed(s)))
    for (const parsed of results) {
      if (parsed.length > 0) pendingPersistence.push(...parsed)
    }
    safeSend({
      type: 'event',
      eventType: 'news_feed_updated',
      data: { count: inMemoryArticles.size, batchIndex: i }
    })
  }

  let failedChunks = 0
  for (let i = 0; i < pendingPersistence.length; i += PERSIST_CHUNK) {
    try {
      await storageBridge.collections.upsertMany(
        'feed_cache',
        pendingPersistence.slice(i, i + PERSIST_CHUNK)
      )
    } catch (err) {
      failedChunks += 1
      logError(`Failed to persist feed_cache chunk at offset ${i}:`, err)
    }
  }
  if (failedChunks > 0) {
    logWarn(`feed_cache persistence failed for ${failedChunks} chunk(s) in this sync.`)
  }

  emitBreakingAlert(profile, pendingPersistence)

  // Bound the persisted cache, not just the in-memory one: fresh articles
  // inside retention can otherwise accumulate past the read cap and make
  // every following cold load truncate.
  try {
    await trimFeedCacheToLimit()
  } catch (err) {
    logError('Failed to trim excess feed_cache articles:', err)
  }
}

let syncInFlight: Promise<void> | null = null
let syncForcePending = false

// Serializes feed syncs: concurrent callers share the run already in flight,
// and a forced request arriving mid-run schedules one follow-up pass instead of
// a parallel fetch storm (startup preload + first get_feed + UI refresh).
function syncActiveFeeds(force = false): Promise<void> {
  if (force) syncForcePending = true
  if (!syncInFlight) {
    syncInFlight = (async () => {
      try {
        do {
          const runForce = syncForcePending
          syncForcePending = false
          await performSyncActiveFeeds(runForce)
        } while (syncForcePending)
      } finally {
        syncInFlight = null
      }
    })()
  }
  return syncInFlight
}

// Effective timestamp used for retention/pruning. Missing or future published
// dates are not trusted as "forever fresh": fall back to the fetch timestamp
// (or 0 when neither is usable, so the entry is pruned).
function effectiveArticleTimestamp(article: NewsArticle, now = Date.now()): number {
  const published = Number(article?.publishedAt)
  if (Number.isFinite(published) && published > 0 && published <= now) return published
  const fetched = Number(article?.fetchedAt)
  if (Number.isFinite(fetched) && fetched > 0) return Math.min(fetched, now)
  return 0
}

// Deletes feed_cache rows beyond FEED_CACHE_MAX_ARTICLES. Excess rows are
// read at the cap offset in the same publishedAt DESC order the cold-load
// read uses, so the rows removed are exactly the ones a capped read would
// truncate (the oldest). saved_articles is a separate collection holding
// its own copies and is never touched here.
async function trimFeedCacheToLimit(maxArticles = FEED_CACHE_MAX_ARTICLES): Promise<number> {
  const PAGE_SIZE = 500
  const MAX_PAGES = 100
  let removed = 0
  for (let page = 0; page < MAX_PAGES; page++) {
    const excess = await storageBridge.collections.list<StoredArticle>('feed_cache', {
      limit: PAGE_SIZE,
      offset: maxArticles,
      orderBy: 'publishedAt'
    })
    if (!Array.isArray(excess) || excess.length === 0) break

    let removedInPage = 0
    for (const article of excess) {
      if (!article?.id) continue
      await storageBridge.collections.remove('feed_cache', { id: article.id })
      inMemoryArticles.delete(article.id)
      removedInPage += 1
    }
    removed += removedInPage

    // A partial page means the excess is gone. A full page pulls the next
    // excess rows into the cap-offset window, so the loop re-reads there.
    if (removedInPage === 0 || excess.length < PAGE_SIZE) break
  }
  return removed
}

// Prune articles older than retention cutoff (retentionDays)
async function pruneOldArticles(retentionDays = 3): Promise<void> {
  const days = clampRetentionDays(retentionDays)
  const cutoff = Date.now() - (days * 24 * 60 * 60 * 1000)

  // Prune in-memory cache (including articles without a publication date).
  for (const [id, article] of Array.from(inMemoryArticles.entries())) {
    if (isArticleExpired(article, cutoff)) {
      inMemoryArticles.delete(id)
    }
  }

  // Prune feed_cache collection page by page. The cutoff may sit beyond the
  // first page, so the scan must continue until the collection is exhausted
  // instead of stopping at the first page without old articles.
  const PAGE_SIZE = 500
  const MAX_PAGES = 100
  try {
    let offset = 0
    for (let page = 0; page < MAX_PAGES; page++) {
      const list = await storageBridge.collections.list<StoredArticle>('feed_cache', {
        limit: PAGE_SIZE,
        offset,
        orderBy: 'publishedAt'
      })
      if (!Array.isArray(list) || list.length === 0) break

      let removedCount = 0
      for (const a of list) {
        if (a && a.id && isArticleExpired(a, cutoff)) {
          await storageBridge.collections.remove('feed_cache', { id: a.id })
          removedCount++
        }
      }

      if (list.length < PAGE_SIZE) break
      // Removed rows shift the next window left; only advance past survivors.
      offset += list.length - removedCount
    }

    // Age retention does not bound the row count: also enforce the storage
    // cap so fresh-but-excess articles cannot accumulate past the read cap.
    await trimFeedCacheToLimit()
  } catch (err) {
    logError('Failed to prune feed_cache:', err)
    throw err
  } finally {
    closeAllFeedPageSessions()
  }
}

// Ensure articles are populated from in-memory or collection cache
async function getAllArticles(): Promise<StoredArticle[]> {
  if (inMemoryArticles.size > 0) {
    return Array.from(inMemoryArticles.values())
  }
  try {
    const profile = await getUserProfile()
    const retentionDays = clampRetentionDays(profile.retentionDays)
    const cutoff = Date.now() - (retentionDays * 24 * 60 * 60 * 1000)

    const cached: StoredArticle[] = []
    const migrated: StoredArticle[] = []
    let truncated = false
    for (let offset = 0; offset < MAX_STORED_ARTICLES_READ; offset += 500) {
      const page = await storageBridge.collections.list<StoredArticle>('feed_cache', {
        limit: 500,
        offset,
        orderBy: 'publishedAt'
      })
      if (!Array.isArray(page) || page.length === 0) break
      for (const raw of page) {
        if (!raw || !raw.id) continue
        const result = migrateStoredArticle(raw)
        const article = result.article
        if (isArticleExpired(article, cutoff)) continue
        if (result.changed) migrated.push(article)
        if (article.image) {
          article.image = upgradeImageUrl(article.image) || article.image
        }
        setCapped(inMemoryArticles, article.id, article, IN_MEMORY_ARTICLES_MAX)
        cached.push(article)
      }
      if (page.length < 500) break
      if (offset + 500 >= MAX_STORED_ARTICLES_READ) {
        try {
          const extra = await storageBridge.collections.list<StoredArticle>('feed_cache', {
            limit: 1,
            offset: MAX_STORED_ARTICLES_READ,
            orderBy: 'publishedAt'
          })
          if (Array.isArray(extra) && extra.length > 0) truncated = true
        } catch (err) {
          logError('Failed to check feed_cache truncation:', err)
        }
      }
    }
    if (truncated) {
      // The cache grew past the read cap during a previous session. Trim
      // the excess oldest rows now instead of warning on every cold load;
      // a trim failure must not lose the articles just loaded.
      try {
        await trimFeedCacheToLimit()
      } catch (err) {
        logError('Failed to trim excess feed_cache articles:', err)
      }
    }
    if (migrated.length > 0) {
      for (let i = 0; i < migrated.length; i += PERSIST_CHUNK) {
        try {
          await storageBridge.collections.upsertMany('feed_cache', migrated.slice(i, i + PERSIST_CHUNK))
        } catch (err) {
          logError('Failed to persist migrated feed_cache articles:', err)
        }
      }
    }
    if (cached.length > 0) {
      return cached
    }
  } catch (err) {
    logError('Failed to load articles from feed_cache:', err)
  }
  return []
}

// Explicit like/dislike per article: drives the learned affinities and hides
// what the user rejected.
const ARTICLE_FEEDBACK_KEY = 'news_article_feedback'
const ARTICLE_FEEDBACK_LIMIT = 500

async function getArticleFeedback(): Promise<Record<string, 'like' | 'dislike'>> {
  try {
    const stored = await storageBridge.storage.get(ARTICLE_FEEDBACK_KEY)
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
      const entries = Object.entries(stored as Record<string, 'like' | 'dislike'>)
        .filter(([, value]) => value === 'like' || value === 'dislike')
      return Object.fromEntries(entries.slice(-ARTICLE_FEEDBACK_LIMIT)) as Record<string, 'like' | 'dislike'>
    }
  } catch (err) {
    logError('Failed to read article feedback:', err)
  }
  return {}
}

async function saveArticleFeedback(map: Record<string, 'like' | 'dislike'>): Promise<void> {
  try {
    const entries = Object.entries(map)
    const trimmed = entries.length > ARTICLE_FEEDBACK_LIMIT
      ? Object.fromEntries(entries.slice(entries.length - ARTICLE_FEEDBACK_LIMIT))
      : map
    await storageBridge.storage.set(ARTICLE_FEEDBACK_KEY, trimmed)
  } catch (err) {
    logError('Failed to save article feedback:', err)
    throw err
  }
}

function feedbackWeight(type: 'like' | 'dislike' | null): number {
  return type === 'like' ? 3 : type === 'dislike' ? -3 : 0
}

// Fades what the feed learned before applying today's signal, so interests
// drift with the user instead of locking into old habits forever.
function applyAffinityDelta(
  target: UserProfile,
  signal: { sourceId?: any; topics?: any; terms?: string[] },
  delta: number
): void {
  if (delta === 0) return

  const now = Date.now()
  const daysSinceLast = target.lastInteractionAt
    ? (now - target.lastInteractionAt) / (24 * 60 * 60 * 1000)
    : 0
  target.affinityBySource = decayAffinities(target.affinityBySource, daysSinceLast)
  target.affinityByTopic = decayAffinities(target.affinityByTopic, daysSinceLast)
  target.affinityByTerm = decayAffinities(target.affinityByTerm || {}, daysSinceLast)
  target.lastInteractionAt = now

  const sourceId = signal.sourceId ? String(signal.sourceId) : ''
  if (sourceId) {
    target.affinityBySource[sourceId] = (target.affinityBySource[sourceId] || 0) + delta
  }
  if (Array.isArray(signal.topics)) {
    for (const topic of signal.topics) {
      target.affinityByTopic[topic] = (target.affinityByTopic[topic] || 0) + delta
    }
  }
  for (const term of signal.terms || []) {
    target.affinityByTerm[term] = (target.affinityByTerm[term] || 0) + delta
  }
  target.affinityBySource = capAffinityMap(target.affinityBySource)
  target.affinityByTopic = capAffinityMap(target.affinityByTopic)
  target.affinityByTerm = capAffinityMap(target.affinityByTerm)
}

// Escapes untrusted feed/profile text before interpolating it into the
// assistant-facing markdown summary. Structured fields keep the raw values.
export function escapeMarkdownText(value: unknown, maxLength = 200): string {
  const clean = String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const truncated = clean.length > maxLength ? `${clean.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…` : clean
  return truncated.replace(/[\\`*_{}\[\]()#+!|~<>]/g, '\\$&')
}

// Title terms are what the user actually reacted to; the cached article is the
// source of truth, with the UI-provided title as fallback.
function resolveArticleTerms(articleId: string, providedTitle?: any): string[] {
  const cached = articleId ? inMemoryArticles.get(articleId) : undefined
  const title = String(cached?.title || providedTitle || '')
  return title ? extractInterestTerms(title) : []
}

// Background initial preload & auto-prune on startup. These timers only make
// sense in the long-lived worker process; in-process runtimes would leak them
// into the host.
if (IS_PERSISTENT) {
  // Preload and initial sync on background startup (staggered to avoid boot contention)
  setTimeout(async () => {
    try {
      const profile = await getUserProfile()
      const cached = await getAllArticles()
      await pruneOldArticles(profile.retentionDays || 3)
      const lastSync = profile.lastSyncAt || 0
      const isStale = Date.now() - lastSync > FEED_REFRESH_INTERVAL_MS
      if (cached.length === 0 || isStale) {
        await syncActiveFeeds(cached.length === 0)
        await markLastSync()
      }
    } catch (err) {
      logError('Startup preload failed:', err)
    }
  }, 10000)

  // Periodic background auto-sync & prune (every 15 minutes)
  setInterval(async () => {
    try {
      const profile = await getUserProfile()
      await syncActiveFeeds(false)
      await pruneOldArticles(profile.retentionDays || 3)
      await markLastSync()
    } catch (err) {
      logError('Periodic sync failed:', err)
    }
  }, 15 * 60 * 1000)
}

async function reloadArticleFromStorage(id: string): Promise<StoredArticle | undefined> {
  if (!id) return undefined
  const cached = await storageBridge.collections.list<StoredArticle>('feed_cache', {
    where: { id },
    limit: 1
  })
  const raw = Array.isArray(cached) ? cached[0] : undefined
  if (!raw || !raw.id) return undefined
  const article = migrateStoredArticle(raw).article
  if (article.image) {
    article.image = upgradeImageUrl(article.image) || article.image
  }
  setCapped(inMemoryArticles, article.id, article, IN_MEMORY_ARTICLES_MAX)
  return article
}

async function resolvePageArticles(ids: string[]): Promise<{ articles: StoredArticle[]; missing: number }> {
  const resolved = await Promise.all(ids.map(async (id) => {
    const inMemory = getCapped(inMemoryArticles, id)
    if (inMemory) return inMemory
    try {
      return await reloadArticleFromStorage(id)
    } catch (err) {
      logError(`Failed to reload article ${id} from feed_cache:`, err)
      return undefined
    }
  }))
  const articles = resolved.filter((article): article is StoredArticle => Boolean(article))
  return { articles, missing: ids.length - articles.length }
}

function formatMarkdownArticleLine(article: NewsArticle, index: number): string {
  return `${index + 1}. **${escapeMarkdownText(article.title)}** (${escapeMarkdownText(article.sourceName, 80)})`
}

const MUTATING_TOOLS = new Set([
  'add_custom_source',
  'save_article',
  'remove_saved_article',
  'update_profile',
  'set_article_feedback',
  'record_interaction',
  'clear_cache',
  'prune_cache',
  'refresh_feeds'
])

let writeQueue: Promise<void> = Promise.resolve()

function withWriteLock<T>(task: () => Promise<T>): Promise<T> {
  const run = writeQueue.then(() => task())
  writeQueue = run.then(() => undefined, () => undefined)
  return run
}

export async function executeTool(toolName: string, args: Record<string, any> = {}): Promise<any> {
  if (MUTATING_TOOLS.has(toolName)) {
    return withWriteLock(() => executeToolInternal(toolName, args))
  }
  return executeToolInternal(toolName, args)
}

// Execute Tool Handler
async function executeToolInternal(toolName: string, args: Record<string, any> = {}): Promise<any> {
  const profile = await getUserProfile()
  const seenIds = await getSeenArticleIds()

  switch (toolName) {
    case 'get_feed': {
      let articles = await getAllArticles()
      let syncing = false

      const limit = Math.min(Math.max(Number(args?.limit) || 40, 1), 100)
      const offset = Math.max(0, Math.floor(Number(args?.offset)) || 0)
      const requestedCursor = typeof args?.cursor === 'string' ? args.cursor : ''
      const isRefresh = Boolean(args?.refresh)
      const feedSeed = resolveFeedSeed({ seed: args?.seed, refresh: isRefresh })

      if (articles.length === 0) {
        // Nothing cached yet: start syncing and wait briefly for the first batch
        // so the headline and first elements load as fast as possible without
        // waiting for every single remote feed to finish.
        syncing = true
        void syncActiveFeeds(true).catch((err) => logError('Background feed sync failed:', err))
        const start = Date.now()
        while (inMemoryArticles.size === 0 && Date.now() - start < 1200 && syncInFlight) {
          await new Promise((r) => setTimeout(r, 60))
        }
        articles = await getAllArticles()
      } else {
        // Serve the cached feed immediately and refresh in the background.
        const isSyncRunning = syncInFlight !== null
        const lastSync = profile.lastSyncAt || 0
        const isStaleFeed = Date.now() - lastSync > 2 * 60 * 1000
        if (isRefresh) {
          syncing = true
          syncActiveFeeds(true)
            .then(() => markLastSync())
            .catch((err) => logError('Refresh feed sync failed:', err))
        } else if (isSyncRunning) {
          syncing = true
        } else if (isStaleFeed) {
          syncing = true
          syncActiveFeeds(false)
            .then(() => markLastSync())
            .catch((err) => logError('Background feed sync failed:', err))
        }
      }

      // Only callers that page the feed open a scroll session; one-shot reads
      // (sidebar highlights, assistant calls) just take the top of the ranking.
      // A refresh always starts a new ranking snapshot instead of replaying it.
      let session = shouldReuseSession({ refresh: isRefresh, cursor: requestedCursor })
        ? feedPageStore.get(requestedCursor)
        : null
      let pageOffset = offset
      let rankedIds: string[] = []
      if (!session) {
        const isTopicFilter = args?.topic && args.topic !== 'all' && args.topic !== 'paravoce'
        // The feed mix reorders and applies its own diversity/photo pass, so a
        // polished ranking would just be recomputed below. Topic-filtered feeds
        // keep rankAndFilterFeed's polish and are not polished a second time.
        const ranked = rankAndFilterFeed(
          articles,
          profile,
          seenIds,
          args?.topic,
          args?.language,
          Boolean(args?.onlyFollowed),
          feedSeed,
          { applyPolish: !isTopicFilter }
        )
        if (isTopicFilter) {
          rankedIds = ranked.map((a) => a.id)
        } else {
          // Mix personal / variety / explore so the main feed does not become a bubble
          // and keeps testing subjects the user has not reacted to yet.
          const mixed = buildFeedMix(ranked, profile, undefined, { pageSize: ranked.length, seed: feedSeed })
          rankedIds = ensureFirstOfTopicHasPhoto(spreadSameCategory(mixed.articles)).map((a) => a.id)
        }
        if (args?.session === true) {
          session = feedPageStore.open(rankedIds)
          // An expired cursor restarts at the top; the UI de-duplicates by id.
          if (requestedCursor) pageOffset = 0
        }
      }

      const sourceIds = session ? session.ids : rankedIds
      const page = readFeedPage(sourceIds, pageOffset, limit)
      const { articles: sliced, missing } = await resolvePageArticles(page.ids)
      if (session && missing > 0) {
        // Pruned/cleared snapshot entries are unrecoverable; drop the session
        // instead of serving silent gaps with a stale hasMore flag.
        feedPageStore.close(session.cursor)
        session = null
      }

      // Background lazy og:image check for top items (deduped and bounded).
      sliced.forEach((a) => {
        if (!a.image && a.url) {
          scheduleOgImageFetch(a.url, (img) => {
            if (!img) return
            const current = inMemoryArticles.get(a.id) || a
            a.image = img
            setCapped(inMemoryArticles, a.id, { ...current, image: img }, IN_MEMORY_ARTICLES_MAX)
          })
        }
      })

      return {
        ok: true,
        articles: sliced,
        total: sourceIds.length,
        hasMore: page.hasMore,
        ...(session ? { cursor: session.cursor, nextOffset: page.nextOffset, offset: pageOffset } : {}),
        syncing,
        directResponseCode: sliced.length === 0 ? 'feed_empty' : 'feed_results',
        directResponseParams: sliced.length === 0 ? {} : { count: sliced.length },
        directResponse: sliced.slice(0, 5).map((a, i) => formatMarkdownArticleLine(a, i)).join('\n')
      }
    }

    case 'search_news': {
      const query = String(args?.query || '').trim()
      if (!query) return { ok: false, errorCode: 'query_required' }

      // Search serves the cache immediately; the background refresh must not
      // block the answer because a full sync can outlive the caller timeout.
      void syncActiveFeeds(false).catch((err) => logError('Background feed sync failed:', err))
      const articles = await getAllArticles()

      const normQuery = query.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      const matched = articles.filter((a) => {
        const text = `${a.title} ${a.summary} ${a.sourceName}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        return text.includes(normQuery)
      })

      const limit = Math.min(Math.max(Number(args?.limit) || 10, 1), 30)
      const ranked = rankAndFilterFeed(matched, profile, seenIds, args?.topic)
      const sliced = ranked.slice(0, limit)
      const escapedQuery = escapeMarkdownText(query)

      return {
        ok: true,
        query,
        articles: sliced,
        total: matched.length,
        directResponseCode: sliced.length === 0 ? 'search_empty' : 'search_results',
        directResponseParams: sliced.length === 0
          ? { query }
          : { count: matched.length, query },
        directResponse: [escapedQuery, ...sliced.slice(0, 5).map((a, i) => formatMarkdownArticleLine(a, i))].join('\n')
      }
    }

    case 'get_briefing': {
      let articles = await getAllArticles()
      if (articles.length === 0) {
        await syncActiveFeeds(true)
        articles = await getAllArticles()
      } else {
        // Same as search: refresh in the background, answer from cache now.
        void syncActiveFeeds(false).catch((err) => logError('Background feed sync failed:', err))
      }

      const limitPerTopic = Math.min(Math.max(Number(args?.limitPerTopic) || 3, 1), 6)
      const topics = profile.interests && profile.interests.length > 0
        ? profile.interests
        : (['tecnologia', 'economia', 'mundo', 'ciencia'] as CanonicalTopic[])

      const briefing: { topic: CanonicalTopic; articles: NewsArticle[] }[] = []

      // Score the whole corpus once and reuse it for every topic instead of
      // re-scoring thousands of articles per topic.
      const scored = scoreFeedArticles(articles, profile, seenIds)

      for (const t of topics) {
        const rankedForTopic = ensureFirstOfTopicHasPhoto(
          applyDiversityLimit(scored.filter((article) => (article.canonicalTopics || []).includes(t)))
        )
        if (rankedForTopic.length > 0) {
          briefing.push({
            topic: t,
            articles: rankedForTopic.slice(0, limitPerTopic)
          })
        }
      }

      return {
        ok: true,
        briefing,
        generatedAt: Date.now(),
        directResponseCode: 'briefing_results',
        directResponseParams: { count: briefing.length },
        directResponse: briefing
          .flatMap((section) => section.articles)
          .slice(0, 10)
          .map((a, i) => formatMarkdownArticleLine(a, i))
          .join('\n')
      }
    }

    case 'list_sources': {
      const allSources = [...curatedSources, ...(profile.customSources || [])]
      let filtered = allSources
      if (args?.language) {
        filtered = filtered.filter((s) => s.language === args.language)
      }
      return {
        ok: true,
        sources: filtered.map((s) => ({
          ...s,
          isFollowed: profile.followedSources.includes(s.id),
          isBlocked: profile.blockedSources.includes(s.id)
        }))
      }
    }

    case 'add_custom_source': {
      const url = String(args?.url || '').trim()
      if (!url) return { ok: false, errorCode: 'url_required' }

      const discovery = await discoverFeedUrl(url)
      if (!discovery.ok || !discovery.feeds || discovery.feeds.length === 0) {
        return {
          ok: false,
          errorCode: discovery.errorCode || 'feed_not_found',
          ...(discovery.errorParams ? { errorParams: discovery.errorParams } : {})
        }
      }

      const feedInfo = discovery.feeds[0]
      let fallbackTitle = ''
      try {
        fallbackTitle = new URL(feedInfo.url).hostname.replace(/^www\./, '')
      } catch {}
      const title = args?.title || feedInfo.title || fallbackTitle || 'RSS'
      const language = args?.language || profile.languages[0] || 'pt-BR'

      const existing = (profile.customSources || []).find(
        (s) => s.feed === feedInfo.url || (s.homepage && s.homepage.toLowerCase() === url.toLowerCase())
      )
      if (existing) {
        if (!profile.followedSources.includes(existing.id)) {
          const updatedFollowed = Array.from(new Set([...profile.followedSources, existing.id]))
          await saveUserProfile({ ...profile, followedSources: updatedFollowed })
        }
        return {
          ok: true,
          source: existing,
          directResponseCode: 'source_exists',
          directResponseParams: { title: existing.title }
        }
      }

      const customId = `custom-${Date.now()}`
      const newSource: FeedSource = {
        id: customId,
        title,
        homepage: url,
        feed: feedInfo.url,
        language,
        topics: ['geral'],
        isCustom: true,
        enabled: true
      }

      const updatedCustom = mergeCustomSources(profile.customSources, [newSource])
      const updatedFollowed = Array.from(new Set([...profile.followedSources, customId]))
      const updatedProfile = { ...profile, customSources: updatedCustom, followedSources: updatedFollowed }
      await saveUserProfile(updatedProfile)

      // Test fetch
      const initialFetch = await fetchSingleFeed(newSource)

      return {
        ok: true,
        source: newSource,
        fetchedCount: initialFetch.length,
        directResponseCode: 'source_added',
        directResponseParams: { title }
      }
    }

    case 'save_article': {
      const articleId = String(args?.articleId || '')
      if (!articleId) return { ok: false, errorCode: 'article_id_required' }

      let article = inMemoryArticles.get(articleId)
      if (!article) {
        const cached = await storageBridge.collections.list<NewsArticle>('feed_cache', {
          where: { id: articleId },
          limit: 1
        })
        if (cached && cached[0]) article = cached[0]
      }

      if (!article) {
        return { ok: false, errorCode: 'article_not_found' }
      }

      const savedItem: SavedArticle = {
        ...article,
        savedAt: Date.now()
      }

      await storageBridge.collections.upsert('saved_articles', { id: articleId }, savedItem)

      safeSend({
        type: 'event',
        eventType: 'news_article_saved',
        data: { articleId, title: article.title }
      })

      return {
        ok: true,
        saved: true,
        directResponseCode: 'article_saved',
        directResponseParams: { title: article.title }
      }
    }

    case 'remove_saved_article': {
      const articleId = String(args?.articleId || '')
      if (!articleId) return { ok: false, errorCode: 'article_id_required' }

      await storageBridge.collections.remove('saved_articles', { id: articleId })
      return { ok: true, removed: true, directResponseCode: 'article_removed' }
    }

    case 'list_saved_articles': {
      const list = await storageBridge.collections.list('saved_articles')
      const sorted = (list || []).sort((a: SavedArticle, b: SavedArticle) => (b.savedAt || 0) - (a.savedAt || 0))
      return {
        ok: true,
        articles: sorted,
        total: sorted.length
      }
    }

    case 'get_profile': {
      return { ok: true, profile }
    }

    case 'update_profile': {
      const hasUpdatesField =
        args && typeof args === 'object' && Object.prototype.hasOwnProperty.call(args, 'updates')
      const rawUpdates = hasUpdatesField ? (args as any).updates : args
      const validation = sanitizeProfileUpdates(rawUpdates)
      if (!validation.ok || !validation.updates) {
        return { ok: false, error: validation.error || 'Atualização de perfil inválida.' }
      }
      const updates = validation.updates
      // A caller saving a form may hold a snapshot older than a source just
      // added through add_custom_source; merging by id keeps both.
      const mergedCustomSources = Object.prototype.hasOwnProperty.call(updates, 'customSources')
        ? mergeCustomSources(profile.customSources, updates.customSources)
        : profile.customSources
      const updatedProfile = resolveUserProfile(
        {
          ...profile,
          ...updates,
          customSources: mergedCustomSources,
          version: profile.version
        },
        curatedSources
      )
      await saveUserProfile(updatedProfile)
      return { ok: true, profile: updatedProfile }
    }

    case 'get_feed_feedback': {
      return { ok: true, feedback: await getArticleFeedback() }
    }

    case 'set_article_feedback': {
      const articleId = String(args?.articleId || '').trim()
      if (!articleId) return { ok: false, errorCode: 'article_id_required' }

      const requested = args?.type
      const type: 'like' | 'dislike' | null =
        requested === 'like' || requested === 'dislike' ? requested : null

      const map = await getArticleFeedback()
      const previous = map[articleId] || null
      if (type) map[articleId] = type
      else delete map[articleId]
      await saveArticleFeedback(map)

      // Turning a reaction on/off shifts the learned affinity by the delta only.
      const delta = feedbackWeight(type) - feedbackWeight(previous)
      if (delta !== 0) {
        applyAffinityDelta(
          profile,
          { sourceId: args?.sourceId, topics: args?.topics, terms: resolveArticleTerms(articleId, args?.title) },
          delta
        )
        await saveUserProfile(profile)
      }

      return { ok: true, feedback: map, type, previous }
    }

    case 'record_interaction': {
      const { type, articleId, sourceId, topics } = args
      if (articleId) {
        seenIds.add(articleId)
        // Keep up to 500 recent seen ids
        const recentSeen = Array.from(seenIds).slice(-500)
        await storageBridge.storage.set('news_seen_articles', recentSeen)
      }

      const weight = type === 'save' ? 2 : type === 'click' ? 1 : type === 'view' ? 0.5 : 0
      if (weight > 0) {
        applyAffinityDelta(
          profile,
          { sourceId, topics, terms: resolveArticleTerms(String(articleId || ''), args?.title) },
          weight
        )
        await saveUserProfile(profile)
      }

      return { ok: true }
    }

    case 'clear_cache': {
      const clearedCount = inMemoryArticles.size
      inMemoryArticles.clear()
      feedHttpCache.clear()
      ogImageCache.clear()
      ogImageInFlight.clear()
      ogImageQueue.length = 0
      embedPolicyCache.clear()
      closeAllFeedPageSessions()
      try {
        // Bulk clear when the host supports it; fall back to one remove per item.
        await storageBridge.collections.clear('feed_cache')
      } catch (clearErr) {
        logError('Bulk clear of feed_cache failed; falling back to per-item removal:', clearErr)
        try {
          const list = await storageBridge.collections.list<NewsArticle>('feed_cache')
          for (const a of Array.isArray(list) ? list : []) {
            if (a && a.id) {
              await storageBridge.collections.remove('feed_cache', { id: a.id })
            }
          }
        } catch (fallbackErr) {
          logError('Failed to clear feed_cache:', fallbackErr)
          throw fallbackErr
        }
      }
      return {
        ok: true,
        clearedCount,
        directResponseCode: 'cache_cleared',
        directResponseParams: { count: clearedCount }
      }
    }

    case 'get_cache_stats': {
      let cachedCount = inMemoryArticles.size
      try {
        const cached = await storageBridge.collections.list('feed_cache')
        if (Array.isArray(cached) && cached.length > cachedCount) {
          cachedCount = cached.length
        }
      } catch (err) {
        logError('Failed to read feed_cache stats:', err)
      }

      let savedCount = 0
      try {
        const saved = await storageBridge.collections.list('saved_articles')
        if (Array.isArray(saved)) savedCount = saved.length
      } catch (err) {
        logError('Failed to read saved_articles stats:', err)
      }

      return {
        ok: true,
        cachedCount,
        savedCount,
        retentionDays: profile.retentionDays || 3,
        autoSyncIntervalMinutes: profile.autoSyncIntervalMinutes || 15,
        lastSyncAt: profile.lastSyncAt || Date.now()
      }
    }

    case 'prune_cache': {
      const days =
        args?.retentionDays !== undefined
          ? clampRetentionDays(args.retentionDays)
          : clampRetentionDays(profile.retentionDays)
      await pruneOldArticles(days)
      return { ok: true, retentionDays: days }
    }

    case 'refresh_feeds': {
      await syncActiveFeeds(true)
      await markLastSync()
      const articles = await getAllArticles()
      return { ok: true, totalArticles: articles.length }
    }

    case 'discover_feed': {
      const url = String(args?.url || '')
      return discoverFeedUrl(url)
    }

    // Used by the in-app reader before embedding a page. Inspect the target's
    // framing headers (X-Frame-Options / CSP frame-ancestors) with the same
    // public-URL guard used by the rest of the worker, following redirects
    // manually so a hop cannot reach a private address. Fail closed: network
    // errors, timeouts and redirect loops leave the embed blocked.
    case 'check_article_embed': {
      const url = String(args?.url || '').trim()
      if (!url) return { ok: false, errorCode: 'url_required' }

      const safeUrl = safeArticleUrl(url)
      if (!safeUrl) {
        let privateTarget = false
        try {
          const parsed = new URL(url)
          privateTarget =
            (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
            isPrivateNetworkUrl(url)
        } catch {}
        return {
          ok: true,
          embeddable: false,
          reason: privateTarget ? 'private_network' : 'invalid_url'
        }
      }

      const cached = embedPolicyCache.get(safeUrl)
      if (cached) return { ok: true, ...cached }

      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 8000)
      let finalResponse: Response | null = null
      let failureReason: string | undefined
      let currentUrl = safeUrl

      try {
        const requestPage = (target: string, method: 'HEAD' | 'GET') =>
          fetch(target, {
            method,
            headers: { 'User-Agent': USER_AGENT },
            redirect: 'manual',
            signal: controller.signal
          })

        for (let hop = 0; hop <= 3; hop++) {
          let res = await requestPage(currentUrl, 'HEAD')
          if (res.status === 403 || res.status === 405 || res.status === 501 || res.status === 400) {
            try {
              await res.body?.cancel()
            } catch {}
            res = await requestPage(currentUrl, 'GET')
          }

          if (res.status >= 300 && res.status < 400) {
            try {
              await res.body?.cancel()
            } catch {}
            const location = res.headers.get('location')
            if (!location) {
              failureReason = 'invalid_redirect'
              break
            }
            let resolved: string
            try {
              resolved = new URL(location, currentUrl).toString()
            } catch {
              failureReason = 'invalid_redirect'
              break
            }
            const nextUrl = safeArticleUrl(resolved)
            if (!nextUrl) {
              failureReason = isPrivateNetworkUrl(resolved) ? 'private_network' : 'invalid_redirect'
              break
            }
            if (hop === 3) {
              failureReason = 'too_many_redirects'
              break
            }
            currentUrl = nextUrl
            continue
          }

          finalResponse = res
          break
        }
      } catch {
        failureReason = controller.signal.aborted ? 'timeout' : 'unreachable'
      } finally {
        clearTimeout(timer)
      }

      if (!finalResponse) {
        return { ok: true, embeddable: false, reason: failureReason || 'unreachable' }
      }

      try {
        await finalResponse.body?.cancel()
      } catch {}

      if (!finalResponse.ok) {
        return { ok: true, embeddable: false, reason: `http_${finalResponse.status}` }
      }

      const policy = evaluateEmbedPolicy({
        xFrameOptions: finalResponse.headers.get('x-frame-options'),
        contentSecurityPolicy: finalResponse.headers.get('content-security-policy')
      })
      setCapped(embedPolicyCache, safeUrl, policy, EMBED_POLICY_CACHE_MAX)
      return { ok: true, ...policy }
    }

    case 'get_ticker_data': {
      const profile = await getUserProfile()
      const allowedTypes = profile.tickerTypes || ['quotes', 'polls', 'urgent', 'headlines']
      const emptySnapshot: Awaited<ReturnType<typeof fetchMarketQuotesSnapshot>> = {
        quotes: [],
        updatedAt: Date.now(),
        stale: false
      }

      const [quoteSnapshot, articles] = await Promise.all([
        allowedTypes.includes('quotes') ? fetchMarketQuotesSnapshot(4000) : Promise.resolve(emptySnapshot),
        getAllArticles()
      ])
      let all = articles
      try {
        const recentCache = await storageBridge.collections.list<NewsArticle>('feed_cache', {
          limit: 100,
          orderBy: 'publishedAt'
        })
        if (Array.isArray(recentCache) && recentCache.length > 0) {
          const map = new Map<string, NewsArticle>()
          for (const a of all) if (a?.id) map.set(a.id, a)
          for (const a of recentCache) if (a?.id) map.set(a.id, a)
          all = Array.from(map.values())
        }
      } catch (err) {
        logError('Failed to read recent feed_cache articles for ticker:', err)
      }

      const newsItems = extractTickerArticles(all, allowedTypes)
      const items = buildTickerFeed(quoteSnapshot.quotes, newsItems)
      return {
        ok: true,
        items,
        updatedAt: quoteSnapshot.updatedAt,
        stale: quoteSnapshot.stale
      }
    }

    default:
      return { ok: false, errorCode: 'unknown_tool', errorParams: { tool: toolName } }
  }
}

// Persistent workers are forked by the host straight from
// manifest.backgroundScript and must announce readiness/liveness: without the
// 'ready' signal the host waits 45s and then restarts the worker mid-sync.
// Everything below owns only the forked worker process; an in-process runtime
// must not touch the host process globals or IPC channel.
if (IS_PERSISTENT) {
  safeSend({ type: 'ready' })
  setInterval(() => safeSend({ type: 'heartbeat', timestamp: Date.now() }), 30000)

  // Process incoming IPC messages from MomAI extension host
  process.on('message', (msg: any) => {
    if (!msg || typeof msg !== 'object') return
    if (msg.type === 'storage-response') {
      handleStorageResponse(msg)
      return
    }
    if (msg.type === 'execute') {
      const { requestId, payload } = msg
      const { toolName, args } = payload || {}
      // Writes are serialized inside executeTool; reads run concurrently so a
      // slow network command cannot block every other tool call.
      void executeTool(toolName, args)
        .then((result) => safeSend({ type: 'response', requestId, result }))
        .catch((err: any) => safeSend({
          type: 'response',
          requestId,
          result: { ok: false, error: err?.message || String(err) }
        }))
    } else if (msg.type === 'shutdown') {
      process.exit(0)
    }
  })

  process.on('disconnect', () => {
    process.exit(0)
  })
}

export const __testing = {
  resetState(): void {
    inMemoryArticles.clear()
    feedHttpCache.clear()
    ogImageCache.clear()
    ogImageInFlight.clear()
    ogImageQueue.length = 0
    ogImageActive = 0
    embedPolicyCache.clear()
    feedPageStore = createFeedPageStore()
    emittedBreakingIds.clear()
    syncInFlight = null
    syncForcePending = false
    writeQueue = Promise.resolve()
  },
  discoverFeedUrl,
  fetchOgImage,
  shouldFetchSource,
  getFeedCacheEntry: (url: string) => feedHttpCache.get(url),
  deleteInMemoryArticle: (id: string) => inMemoryArticles.delete(id),
  getInMemoryArticle: (id: string) => inMemoryArticles.get(id),
  inMemorySize: () => inMemoryArticles.size,
  setCapped,
  capAffinityMap,
  trimFeedCacheToLimit,
  cacheLimits: {
    MAX_STORED_ARTICLES_READ,
    FEED_CACHE_MAX_ARTICLES,
    IN_MEMORY_ARTICLES_MAX,
    FEED_HTTP_CACHE_MAX,
    OG_IMAGE_CACHE_MAX,
    AFFINITY_MAX_ENTRIES
  }
}

export default {
  execute: executeTool,
  executeTool,
  tools
}

export { executeTool as execute }
