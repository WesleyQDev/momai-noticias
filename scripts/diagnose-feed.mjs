// Diagnostic script — traces article count through the production feed pipeline
import { readFileSync } from 'node:fs'
import { decodeFeedBuffer, parseFeedXml } from '../src/services/feed-parser.ts'
import { deduplicateArticles } from '../src/services/ranking.ts'

const catalog = JSON.parse(readFileSync(new URL('../sources/catalog.json', import.meta.url), 'utf8'))
const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'))
const UA = `MomAI-News-Reader/${manifest.version || '0.0.0'} (+https://github.com/WesleyQDev/momai)`
const DEFAULT_LANGUAGE = 'pt-BR'
const DEFAULT_CONCURRENCY = 5
const FETCH_TIMEOUT_MS = 9000
const MAX_FEED_BYTES = 5 * 1024 * 1024

function parseArgs(argv) {
  let language = DEFAULT_LANGUAGE
  let concurrency = DEFAULT_CONCURRENCY
  let help = false
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--help' || arg === '-h') {
      help = true
    } else if (arg === '--all') {
      language = 'all'
    } else if (arg === '--lang' && argv[i + 1]) {
      language = argv[++i]
    } else if (arg.startsWith('--lang=')) {
      language = arg.slice('--lang='.length)
    } else if (arg === '--concurrency' && argv[i + 1]) {
      const value = Number(argv[++i])
      if (Number.isFinite(value) && value >= 1) concurrency = Math.min(10, Math.floor(value))
    }
  }
  return { language, concurrency, help }
}

async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length)
  let nextIndex = 0
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIndex < items.length) {
      const current = nextIndex++
      results[current] = await worker(items[current], current)
    }
  })
  await Promise.all(runners)
  return results
}

async function fetchFeedArticles(source) {
  const res = await fetch(source.feed, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const buffer = Buffer.from(await res.arrayBuffer())
  if (buffer.byteLength > MAX_FEED_BYTES) {
    throw new Error(`feed exceeds ${MAX_FEED_BYTES} bytes`)
  }
  const contentType = res.headers?.get?.('content-type') || ''
  const xml = decodeFeedBuffer(buffer, contentType)
  return parseFeedXml(xml, source)
}

async function main() {
  const { language, concurrency, help } = parseArgs(process.argv.slice(2))
  if (help) {
    console.log('Usage: node scripts/diagnose-feed.mjs [--lang <language|all>] [--concurrency <1-10>]')
    return
  }

  if (!Array.isArray(catalog)) {
    throw new Error('sources/catalog.json is not an array')
  }

  const sources = language === 'all'
    ? catalog
    : catalog.filter((source) => source?.language === language)
  if (sources.length === 0) {
    throw new Error(`No sources found in catalog for language "${language}"`)
  }

  console.log('\n=== FEED PIPELINE DIAGNOSIS ===\n')
  console.log(`Language filter: ${language} (${sources.length} source(s))`)
  console.log(`User-Agent: ${UA}\n`)

  let failedFeeds = 0
  let fetchedFeeds = 0
  const perSource = await mapWithConcurrency(sources, concurrency, async (source) => {
    try {
      const items = await fetchFeedArticles(source)
      return { source, items, error: null }
    } catch (err) {
      return { source, items: [], error: err?.message || String(err) }
    }
  })

  const allArticles = []
  for (const entry of perSource) {
    if (entry.error) {
      failedFeeds += 1
      console.log(`  ❌ ${entry.source.id}: ${entry.error}`)
      continue
    }
    fetchedFeeds += 1
    console.log(`  ✅ ${entry.source.id}: ${entry.items.length} items`)
    allArticles.push(...entry.items)
  }
  console.log(`\n📊 Step 1 — Raw parsed articles: ${allArticles.length}`)

  const deduped = deduplicateArticles(allArticles)
  console.log(`📊 Step 2 — After production dedupe: ${deduped.length} (removed ${allArticles.length - deduped.length})`)

  const topicCounts = new Map()
  for (const article of deduped) {
    for (const topic of article.canonicalTopics || []) {
      topicCounts.set(topic, (topicCounts.get(topic) || 0) + 1)
    }
  }
  console.log('\n=== SUMMARY ===')
  console.log(`Sources fetched:   ${fetchedFeeds}/${sources.length}`)
  console.log(`Failed feeds:      ${failedFeeds}`)
  console.log(`Raw parsed:        ${allArticles.length}`)
  console.log(`After dedupe:      ${deduped.length}`)
  console.log(`Topic coverage:    ${Array.from(topicCounts.entries()).sort((a, b) => b[1] - a[1]).map(([topic, count]) => `${topic}=${count}`).join(', ') || 'none'}`)

  if (fetchedFeeds === 0 || deduped.length === 0) {
    throw new Error('No articles were collected from the selected feeds')
  }
  if (failedFeeds > 0) {
    console.warn(`\n⚠️  ${failedFeeds} feed(s) failed; exiting with error status.`)
    process.exitCode = 1
  }
}

main().catch((err) => {
  console.error(`\nDiagnosis failed: ${err?.message || err}`)
  process.exitCode = 1
})
