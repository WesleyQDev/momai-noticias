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
import {
  resolveUserProfile,
  mergeCustomSources,
  sanitizeProfileUpdates,
  clampRetentionDays
} from './src/services/profile.ts'
import { isPrivateIpAddress, isPrivateNetworkUrl } from './src/services/url-safety.ts'
import { safeArticleUrl } from './src/services/safe-url.ts'
import { fetchMarketQuotes, extractTickerArticles, buildTickerFeed } from './src/services/market-ticker.ts'
import type { NewsArticle, FeedSource, UserProfile, CanonicalTopic, SavedArticle } from './src/services/types.ts'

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
          "description": "Tópico específico (ex: 'tecnologia', 'economia', 'ciencia', 'politica', 'esportes', 'games', 'cultura', 'mundo')"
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
  } catch {}
}

// Persistent-worker mode is the only context where this module owns the
// process: it receives IPC commands and keeps timers/state alive. When the
// backend loads the runtime in-process (non-background extensions), global
// handlers would leak into the host process, so they stay disabled here.
const IS_PERSISTENT = process.env.MOMAI_PERSISTENT === 'true'

if (IS_PERSISTENT) {
  process.on('uncaughtException', (err: any) => {
    console.error('[runtime:momai-noticias] Uncaught exception:', err)
  })
  process.on('unhandledRejection', (reason: any) => {
    console.error('[runtime:momai-noticias] Unhandled rejection:', reason)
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
  } catch {}
}

// Load Catalog
let curatedSources: FeedSource[] = []
try {
  const currentDir = typeof __dirname !== 'undefined' ? __dirname : process.cwd()
  const catalogPath = resolveCatalogPath(process.argv[3], currentDir, process.cwd())
  if (catalogPath) {
    curatedSources = JSON.parse(fs.readFileSync(catalogPath, 'utf8'))
  }
} catch (e: any) {
  console.error('[runtime:momai-noticias] Failed to load catalog.json:', e?.message || e)
}

// In-Memory Cache
const inMemoryArticles = new Map<string, NewsArticle>()
const feedHttpCache = new Map<string, { etag?: string; lastModified?: string; lastFetchedAt: number }>()
const ogImageCache = new Map<string, string>()
const embedPolicyCache = new Map<string, { embeddable: boolean; reason?: string }>()
const dnsSafetyCache = new Map<string, { privateHost: boolean; expiresAt: number }>()
const OG_IMAGE_CACHE_MAX = 500
const EMBED_POLICY_CACHE_MAX = 500
const DNS_SAFETY_CACHE_MAX = 500
const DNS_SAFETY_CACHE_TTL_MS = 5 * 60 * 1000
// Scroll sessions for the infinite feed (see src/services/feed-pages.ts).
const feedPageStore = createFeedPageStore()

function setCapped<K, V>(map: Map<K, V>, key: K, value: V, maxEntries: number): void {
  if (!map.has(key) && map.size >= maxEntries) {
    const oldest = map.keys().next().value
    if (oldest !== undefined) map.delete(oldest)
  }
  map.set(key, value)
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
      if (res.status >= 300 && res.status < 400) {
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

// Helper to get or initialize user profile
async function getUserProfile(): Promise<UserProfile> {
  try {
    const profile = await storageBridge.storage.get('news_user_profile')
    if (profile && typeof profile === 'object') {
      return resolveUserProfile(profile, curatedSources)
    }
  } catch {}
  return resolveUserProfile(null, curatedSources)
}

async function saveUserProfile(profile: UserProfile): Promise<void> {
  try {
    await storageBridge.storage.set('news_user_profile', profile)
  } catch (err) {
    console.error('[runtime:momai-noticias] Failed to save profile:', err)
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
  } catch {}
}

async function getSeenArticleIds(): Promise<Set<string>> {
  try {
    const seen = await storageBridge.storage.get('news_seen_articles')
    if (Array.isArray(seen)) {
      return new Set(seen)
    }
  } catch {}
  return new Set()
}

// Fetch single feed with timeout, backoff, and caching headers
export async function fetchSingleFeed(source: FeedSource): Promise<NewsArticle[]> {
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
          // Not modified: keep the validators and refresh the freshness mark so
          // the 15-minute sync filter does not refetch every feed again.
          await discardBody(res)
          const cached = feedHttpCache.get(source.feed)
          feedHttpCache.set(source.feed, {
            etag: cached?.etag,
            lastModified: cached?.lastModified,
            lastFetchedAt: Date.now()
          })
          return []
        }

        if (!res.ok) {
          await discardBody(res)
          const cached = feedHttpCache.get(source.feed)
          const isRateLimited = res.status === 429
          feedHttpCache.set(source.feed, {
            etag: cached?.etag,
            lastModified: cached?.lastModified,
            // Rate-limited feeds (429) get an extra 15-minute penalty to respect provider quotas
            lastFetchedAt: Date.now() + (isRateLimited ? 15 * 60 * 1000 : 0)
          })
          return []
        }

        const etag = res.headers.get('etag') || undefined
        const lastModified = res.headers.get('last-modified') || undefined
        const contentType = res.headers.get('content-type') || ''
        const body = await readLimitedBytes(res, MAX_FEED_XML_BYTES, false)
        const xml = decodeFeedBuffer(body, contentType)
        const parsed = parseFeedXml(xml, source)
        feedHttpCache.set(source.feed, { etag, lastModified, lastFetchedAt: Date.now() })

        // Store in memory (persistence is batched by performSyncActiveFeeds: one
        // storage transaction per sync instead of one per feed).
        for (const article of parsed) {
          inMemoryArticles.set(article.id, article)
        }

        return parsed
      }
    })
  } catch (_err: any) {
    const cached = feedHttpCache.get(source.feed)
    feedHttpCache.set(source.feed, {
      etag: cached?.etag,
      lastModified: cached?.lastModified,
      lastFetchedAt: Date.now()
    })
    return []
  }
}

// Lazy OpenGraph image fetcher
export async function fetchOgImage(url: string): Promise<string | undefined> {
  if (ogImageCache.has(url)) return ogImageCache.get(url)
  if (isPrivateNetworkUrl(url)) return undefined
  try {
    const page = await fetchWithSafeRedirects(url, {
      headers: { 'User-Agent': USER_AGENT },
      timeoutMs: 4000,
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
    const { html, finalUrl } = page

    const ogMatch = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
                    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i) ||
                    html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i)
    if (ogMatch && ogMatch[1]) {
      const rawImg = ogMatch[1].trim().replace(/&amp;/g, '&')
      if (!rawImg) return undefined
      let resolved: string
      try {
        resolved = new URL(rawImg, finalUrl).toString()
      } catch {
        return undefined
      }
      let imageUrl: URL
      try {
        imageUrl = new URL(resolved)
      } catch {
        return undefined
      }
      // Only public http(s) image URLs are stored; data:, javascript: and
      // malformed values are dropped instead of falling back to the raw value.
      if (imageUrl.protocol !== 'http:' && imageUrl.protocol !== 'https:') return undefined
      if (imageUrl.username || imageUrl.password) return undefined
      if (isPrivateNetworkUrl(resolved)) return undefined
      const imgUrl = upgradeImageUrl(resolved) || resolved
      setCapped(ogImageCache, url, imgUrl, OG_IMAGE_CACHE_MAX)
      return imgUrl
    }
  } catch {}
  return undefined
}

type ErrorParams = Record<string, string | number>

// Discover RSS/Atom feed from website URL
export async function discoverFeedUrl(rawSiteUrl: string): Promise<{ ok: boolean; feeds?: { url: string; title?: string }[]; errorCode?: string; errorParams?: ErrorParams }> {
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

    const main = await fetchWithSafeRedirects(target, {
      headers: { 'User-Agent': USER_AGENT },
      timeoutMs: 8000,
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
      if (safeFeeds.length > 0) {
        return { ok: true, feeds: safeFeeds }
      }
    }

    // Try common feed paths
    const urlObj = new URL(finalUrl)
    for (const commonPath of COMMON_FEED_PATHS) {
      try {
        const testUrl = new URL(commonPath, urlObj.origin).toString()
        const probeText = await fetchWithSafeRedirects(testUrl, {
          headers: { 'User-Agent': USER_AGENT },
          timeoutMs: 3000,
          consume: async (testRes) => {
            if (!testRes.ok) {
              await discardBody(testRes)
              return ''
            }
            return readLimitedText(testRes, DISCOVERY_FEED_PROBE_LIMIT_BYTES)
          }
        })
        if (probeText.includes('<rss') || probeText.includes('<feed')) {
          return {
            ok: true,
            feeds: [{ url: testUrl, title: 'Feed RSS' }]
          }
        }
      } catch {}
    }

    return { ok: false, errorCode: 'feed_not_found' }
  } catch (err: any) {
    if (err instanceof SafeFetchError) {
      if (err.code === 'private_url') {
        return { ok: false, errorCode: 'private_url' }
      }
      if (err.code === 'invalid_url') {
        return { ok: false, errorCode: 'invalid_url' }
      }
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
    const isLangMatch = profile.languages && profile.languages.includes(s.language)
    const isFollowed = profile.followedSources && profile.followedSources.includes(s.id)
    const isBlocked = profile.blockedSources && profile.blockedSources.includes(s.id)
    return !isBlocked && (isLangMatch || isFollowed)
  })

  const sourcesToFetch = force
    ? relevantSources
    : relevantSources.filter((s) => {
        const cached = feedHttpCache.get(s.feed)
        if (!cached) return true
        return Date.now() - cached.lastFetchedAt > 15 * 60 * 1000 // 15 mins
      })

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
  const pendingPersistence: NewsArticle[] = []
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

  const PERSIST_CHUNK = 1000
  for (let i = 0; i < pendingPersistence.length; i += PERSIST_CHUNK) {
    try {
      await storageBridge.collections.upsertMany(
        'feed_cache',
        pendingPersistence.slice(i, i + PERSIST_CHUNK)
      )
    } catch {
      break
    }
  }

  emitBreakingAlert(profile, pendingPersistence)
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

// Prune articles older than retention cutoff (retentionDays)
async function pruneOldArticles(retentionDays = 3): Promise<void> {
  const days = clampRetentionDays(retentionDays)
  const now = Date.now()
  const cutoff = now - (days * 24 * 60 * 60 * 1000)

  // Prune in-memory cache
  for (const [id, article] of inMemoryArticles.entries()) {
    if (effectiveArticleTimestamp(article, now) < cutoff) {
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
      const list = await storageBridge.collections.list<NewsArticle>('feed_cache', {
        limit: PAGE_SIZE,
        offset,
        orderBy: 'publishedAt'
      })
      if (!Array.isArray(list) || list.length === 0) break

      let removedCount = 0
      for (const a of list) {
        if (a && a.id && effectiveArticleTimestamp(a, now) < cutoff) {
          await storageBridge.collections.remove('feed_cache', { id: a.id })
          removedCount++
        }
      }

      if (list.length < PAGE_SIZE) break
      // Removed rows shift the next window left; only advance past survivors.
      offset += list.length - removedCount
    }
  } catch {}
}

// Ensure articles are populated from in-memory or collection cache
async function getAllArticles(): Promise<NewsArticle[]> {
  if (inMemoryArticles.size > 0) {
    return Array.from(inMemoryArticles.values())
  }
  try {
    const profile = await getUserProfile()
    const retentionDays = clampRetentionDays(profile.retentionDays)
    const now = Date.now()
    const cutoff = now - (retentionDays * 24 * 60 * 60 * 1000)

    const cached: NewsArticle[] = []
    for (let offset = 0; offset < 2000; offset += 500) {
      const page = await storageBridge.collections.list<NewsArticle>('feed_cache', {
        limit: 500,
        offset,
        orderBy: 'publishedAt'
      })
      if (!Array.isArray(page) || page.length === 0) break
      for (const a of page) {
        if (a && a.id && effectiveArticleTimestamp(a, now) >= cutoff) {
          if (a.image) {
            a.image = upgradeImageUrl(a.image) || a.image
          }
          inMemoryArticles.set(a.id, a)
          cached.push(a)
        }
      }
      if (page.length < 500) break
    }
    if (cached.length > 0) {
      return cached
    }
  } catch {}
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
      return stored as Record<string, 'like' | 'dislike'>
    }
  } catch {}
  return {}
}

async function saveArticleFeedback(map: Record<string, 'like' | 'dislike'>): Promise<void> {
  try {
    const entries = Object.entries(map)
    const trimmed = entries.length > ARTICLE_FEEDBACK_LIMIT
      ? Object.fromEntries(entries.slice(entries.length - ARTICLE_FEEDBACK_LIMIT))
      : map
    await storageBridge.storage.set(ARTICLE_FEEDBACK_KEY, trimmed)
  } catch {}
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
      const isStale = Date.now() - lastSync > 15 * 60 * 1000
      if (cached.length === 0 || isStale) {
        await syncActiveFeeds(cached.length === 0)
        await markLastSync()
      }
    } catch {}
  }, 10000)

  // Periodic background auto-sync & prune (every 15 minutes)
  setInterval(async () => {
    try {
      const profile = await getUserProfile()
      await syncActiveFeeds(false)
      await pruneOldArticles(profile.retentionDays || 3)
      await markLastSync()
    } catch {}
  }, 15 * 60 * 1000)
}

// Execute Tool Handler
async function executeTool(toolName: string, args: Record<string, any> = {}): Promise<any> {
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
        void syncActiveFeeds(true)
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
            .catch(() => {})
        } else if (isSyncRunning) {
          syncing = true
        } else if (isStaleFeed) {
          syncing = true
          syncActiveFeeds(false)
            .then(() => markLastSync())
            .catch(() => {})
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
          const mixed = buildFeedMix(ranked, profile, seenIds, { pageSize: ranked.length, seed: feedSeed })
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
      const sliced: NewsArticle[] = []
      for (const id of page.ids) {
        const article = inMemoryArticles.get(id)
        if (article) sliced.push(article)
      }

      // Background lazy og:image check for top items
      sliced.forEach((a) => {
        if (!a.image && a.url) {
          fetchOgImage(a.url).then((img) => {
            if (img) {
              a.image = img
              inMemoryArticles.set(a.id, a)
            }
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
        directResponseParams: sliced.length === 0 ? {} : { count: sliced.length }
      }
    }

    case 'search_news': {
      const query = String(args?.query || '').trim()
      if (!query) return { ok: false, errorCode: 'query_required' }

      // Search serves the cache immediately; the background refresh must not
      // block the answer because a full sync can outlive the caller timeout.
      void syncActiveFeeds(false)
      const articles = await getAllArticles()

      const normQuery = query.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      const matched = articles.filter((a) => {
        const text = `${a.title} ${a.summary} ${a.sourceName}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        return text.includes(normQuery)
      })

      const limit = Math.min(Math.max(Number(args?.limit) || 10, 1), 30)
      const ranked = rankAndFilterFeed(matched, profile, seenIds, args?.topic)
      const sliced = ranked.slice(0, limit)

      return {
        ok: true,
        query,
        articles: sliced,
        total: matched.length,
        directResponseCode: sliced.length === 0 ? 'search_empty' : 'search_results',
        directResponseParams: sliced.length === 0
          ? { query }
          : { count: matched.length, query }
      }
    }

    case 'get_briefing': {
      let articles = await getAllArticles()
      if (articles.length === 0) {
        await syncActiveFeeds(true)
        articles = await getAllArticles()
      } else {
        // Same as search: refresh in the background, answer from cache now.
        void syncActiveFeeds(false)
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
        directResponseParams: { count: briefing.length }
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
      embedPolicyCache.clear()
      try {
        // Bulk clear when the host supports it; fall back to one remove per item.
        await storageBridge.collections.clear('feed_cache')
      } catch {
        try {
          const list = await storageBridge.collections.list<NewsArticle>('feed_cache')
          for (const a of Array.isArray(list) ? list : []) {
            if (a && a.id) {
              await storageBridge.collections.remove('feed_cache', { id: a.id })
            }
          }
        } catch {}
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
      } catch {}

      let savedCount = 0
      try {
        const saved = await storageBridge.collections.list('saved_articles')
        if (Array.isArray(saved)) savedCount = saved.length
      } catch {}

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
        return {
          ok: true,
          embeddable: false,
          reason: isPrivateNetworkUrl(url) ? 'private_network' : 'invalid_url'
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

      const [quotes, articles] = await Promise.all([
        allowedTypes.includes('quotes') ? fetchMarketQuotes() : Promise.resolve([]),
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
      } catch {}

      const newsItems = extractTickerArticles(all, allowedTypes)
      const items = buildTickerFeed(quotes, newsItems)
      return { ok: true, items, updatedAt: Date.now() }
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
let executeQueue: Promise<void> = Promise.resolve()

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
      // Tool calls run one at a time: overlapping calls would each save a full
      // profile snapshot and the last write would drop the first one.
      executeQueue = executeQueue.then(async () => {
        try {
          const result = await executeTool(toolName, args)
          safeSend({ type: 'response', requestId, result })
        } catch (err: any) {
          safeSend({
            type: 'response',
            requestId,
            result: { ok: false, error: err?.message || String(err) }
          })
        }
      })
    } else if (msg.type === 'shutdown') {
      process.exit(0)
    }
  })

  process.on('disconnect', () => {
    process.exit(0)
  })
}

export default {
  execute: executeTool,
  executeTool,
  tools
}

export { executeTool, executeTool as execute }
