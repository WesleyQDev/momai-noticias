import { build, context } from 'esbuild'
import { readFileSync, mkdirSync, existsSync, writeFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const manifest = JSON.parse(readFileSync(path.join(__dirname, 'manifest.json'), 'utf8'))

// Production by default: the canonical packager runs plain `node build.mjs`
// (no NODE_ENV), so shipped bundles must come out minified and without
// sourcemaps regardless of ambient env vars (MD-06). Dev output
// (unminified + sourcemaps) is explicit: pass --dev, set
// NODE_ENV=development, or use --watch, which always implies dev.
const isWatch = process.argv.includes('--watch')
const isDev =
  isWatch || process.argv.includes('--dev') || process.env.NODE_ENV === 'development'

const entries = []
if (manifest.ui?.page && existsSync(path.join(__dirname, 'src/page.tsx'))) {
  entries.push({ in: 'src/page.tsx', out: 'page' })
}
if (manifest.ui?.panel && existsSync(path.join(__dirname, 'src/panel.tsx'))) {
  entries.push({ in: 'src/panel.tsx', out: 'panel' })
}
if (Array.isArray(manifest.ui?.widgets)) {
  for (const widget of manifest.ui.widgets) {
    const entry = widget?.entry || widget?.file
    if (!entry || typeof entry !== 'string' || !entry.startsWith('dist/') || !entry.endsWith('.js')) continue
    const out = entry.slice('dist/'.length, -'.js'.length)
    const id = widget?.id
    const candidates = id ? [`src/widgets/${id}.tsx`, `src/widgets/${id}.ts`] : []
    for (const candidate of candidates) {
      if (existsSync(path.join(__dirname, candidate))) {
        entries.push({ in: candidate, out })
        break
      }
    }
  }
}

mkdirSync(path.join(__dirname, 'dist'), { recursive: true })

// The extension package.json declares "type": "module", which makes Node
// treat dist/*.js as ESM and breaks the CommonJS worker bundle
// (module is not defined). Pin the format for everything inside dist.
function writeDistPackageJson() {
  writeFileSync(
    path.join(__dirname, 'dist', 'package.json'),
    JSON.stringify({ type: 'commonjs' }, null, 2) + '\n'
  )
}

const writeDistPackageJsonPlugin = {
  name: 'write-dist-package-json',
  setup(buildCtx) {
    buildCtx.onEnd(() => {
      try {
        writeDistPackageJson()
      } catch (err) {
        console.error('[momai-noticias:build] Falha ao escrever dist/package.json:', err)
      }
    })
  }
}

const makeHostGlobalsPlugin = {
  name: 'make-host-globals',
  setup(build) {
    const mapGlobal = (filter, globalName, namespace) => {
      build.onResolve({ filter }, (args) => {
        return { path: args.path, namespace }
      })
      build.onLoad({ filter, namespace }, () => {
        return {
          contents: `module.exports = ${globalName};`,
          loader: 'js'
        }
      })
    }
    mapGlobal(/^react$/, 'window.React', 'react-global')
    mapGlobal(/^react-dom$/, 'window.ReactDOM', 'react-dom-global')
    mapGlobal(/^react\/jsx-runtime$/, 'window.JSXRuntime', 'react-jsx-runtime-global')
    mapGlobal(/^momai:sdk$/, 'window.MomAISDK', 'sdk-global')
  }
}

// --- momai:events resolution (MD-04) -----------------------------------------
// UI sources import 'momai:events' (useExtensionEvents). When a MomAI host
// checkout is reachable we alias it to the host hook, as before. When it is
// not (CI, clean copy, worktrees elsewhere), bundling must not fail with an
// opaque esbuild resolution error: fall back to the local shim below, which
// mirrors the host hook contract ({ onEvent, enabled }) and subscribes to the
// host's own event hub instance when the host page exposes one
// (window.__momai_extension_event_hub_instance), otherwise to the
// 'momai:extension_event' window events the hub itself listens to.
// Dead aliases (momai:api / momai:registry / momai:constants) were dropped:
// nothing in src/ imports them.
const EVENTS_HOST_REL = path.join('hooks', 'useExtensionEvents.ts')

function momaiSrcCandidates() {
  const candidates = []
  const envDir = (process.env.MOMAI_SRC_DIR || process.env.MOMAI_REPO_DIR || '').trim()
  if (envDir) {
    // MOMAI_SRC_DIR may point at the renderer src dir itself, the app folder
    // (apps/momai) or the MomAI repo root; try every interpretation.
    const root = path.resolve(envDir)
    candidates.push(root, path.join(root, 'apps/momai/src/renderer/src'), path.join(root, 'src/renderer/src'))
  }
  candidates.push(
    path.resolve(__dirname, '../../../../src/renderer/src'),
    path.resolve(__dirname, '../momai/apps/momai/src/renderer/src'),
    path.resolve(__dirname, '../../momai/apps/momai/src/renderer/src')
  )
  return [...new Set(candidates.map((candidate) => path.resolve(candidate)))]
}

const momaiSrcDir = momaiSrcCandidates().find((candidate) =>
  existsSync(path.join(candidate, EVENTS_HOST_REL))
)

const momaiEventsShimPlugin = {
  name: 'momai-events-shim',
  setup(buildCtx) {
    buildCtx.onResolve({ filter: /^momai:events$/ }, () => ({
      path: 'momai:events',
      namespace: 'momai-events-shim'
    }))
    buildCtx.onLoad({ filter: /.*/, namespace: 'momai-events-shim' }, () => ({
      contents: `
        import { useEffect, useRef } from 'react'
        export function useExtensionEvents(options) {
          const onEvent = options?.onEvent
          const enabled = options?.enabled !== false
          const onEventRef = useRef(onEvent)
          useEffect(() => {
            onEventRef.current = onEvent
          }, [onEvent])
          useEffect(() => {
            if (!enabled) return
            const notify = (event) => {
              if (typeof onEventRef.current === 'function') onEventRef.current(event)
            }
            if (typeof window !== 'undefined') {
              const hub = window.__momai_extension_event_hub_instance
              if (hub && typeof hub.subscribe === 'function') {
                return hub.subscribe(notify)
              }
              const handler = (e) => {
                const detail = e?.detail
                if (!detail || detail.type !== 'extension_event' || typeof detail.eventType !== 'string') return
                notify({ eventType: detail.eventType, data: detail.data })
              }
              window.addEventListener('momai:extension_event', handler)
              return () => window.removeEventListener('momai:extension_event', handler)
            }
            return undefined
          }, [enabled])
        }
      `,
      loader: 'js'
    }))
  }
}

if (momaiSrcDir) {
  console.log(
    `[momai-noticias:build] momai:events -> ${path.join(momaiSrcDir, EVENTS_HOST_REL)}`
  )
} else {
  console.warn(
    '[momai-noticias:build] AVISO: checkout do MomAI (src/renderer/src) não encontrado; ' +
      'usando o shim local de momai:events. Para bundlar o hook do host, defina ' +
      'MOMAI_SRC_DIR=<repo MomAI, apps/momai ou renderer/src> ou clone o MomAI como vizinho ' +
      `desta extensão. Caminhos verificados:\n${momaiSrcCandidates()
        .map((candidate) => ` - ${candidate}`)
        .join('\n')}`
  )
}

/** @type {import('esbuild').BuildOptions} */
const uiOptions = {
  // Absolute entry/outdir anchored at __dirname: esbuild resolves relative
  // paths against the process cwd, so `node /path/to/build.mjs` from another
  // directory must still emit into this extension's dist/.
  entryPoints: entries.map((e) => ({ in: path.join(__dirname, e.in), out: e.out })),
  bundle: true,
  format: 'esm',
  jsx: 'automatic',
  jsxImportSource: 'react',
  target: 'es2022',
  platform: 'browser',
  minify: !isDev,
  sourcemap: isDev,
  outdir: path.join(__dirname, 'dist'),
  logLevel: 'info',
  loader: {
    '.png': 'dataurl',
    '.jpg': 'dataurl',
    '.svg': 'dataurl'
  },
  nodePaths: [path.join(__dirname, 'node_modules')],
  plugins: [
    makeHostGlobalsPlugin,
    // Only needed when no host checkout is resolvable (see MD-04 above).
    ...(momaiSrcDir ? [] : [momaiEventsShimPlugin])
  ],
  ...(momaiSrcDir
    ? { alias: { 'momai:events': path.join(momaiSrcDir, EVENTS_HOST_REL) } }
    : {})
}

/** @type {import('esbuild').BuildOptions} */
const runtimeOptions = {
  entryPoints: [{ in: path.join(__dirname, 'runtime.ts'), out: 'runtime' }],
  bundle: true,
  format: 'cjs',
  target: 'node20',
  platform: 'node',
  minify: !isDev,
  sourcemap: isDev,
  outdir: path.join(__dirname, 'dist'),
  logLevel: 'info',
  packages: 'bundle',
  plugins: [writeDistPackageJsonPlugin]
}

const hasRuntime = existsSync(path.join(__dirname, 'runtime.ts'))

// Bundle size report (MD-06): metas from the audit (page 100 KiB,
// panel/runtime 50 KiB). Warn-only: budgets are not a build gate while the
// six locales are statically imported by src/services/i18n.ts (i18n thread).
const SIZE_WARN_BYTES = {
  page: 100 * 1024,
  panel: 50 * 1024,
  runtime: 50 * 1024
}

function reportBundleSizes() {
  const files = [...entries.map((e) => `${e.out}.js`), ...(hasRuntime ? ['runtime.js'] : [])]
  let total = 0
  for (const file of files) {
    const filePath = path.join(__dirname, 'dist', file)
    if (!existsSync(filePath)) continue
    const size = statSync(filePath).size
    total += size
    const kib = (size / 1024).toFixed(1)
    console.log(`[momai-noticias:build] dist/${file}: ${kib} KiB`)
    const warnBytes = SIZE_WARN_BYTES[file.replace(/\.js$/, '')]
    if (warnBytes && size > warnBytes) {
      console.warn(
        `[momai-noticias:build] AVISO: dist/${file} (${kib} KiB) acima da meta de ` +
          `${warnBytes / 1024} KiB (MD-06)`
      )
    }
  }
  console.log(`[momai-noticias:build] total dist/*.js: ${(total / 1024).toFixed(1)} KiB`)
}

if (isWatch) {
  // Watch rebuilds UI *and* runtime (MD-05); the runtime plugin rewrites
  // dist/package.json on every rebuild, and we write it upfront so dist/ is
  // never left without the CommonJS pin while watching.
  const contexts = []
  if (entries.length > 0) {
    contexts.push(await context(uiOptions))
  }
  if (hasRuntime) {
    writeDistPackageJson()
    contexts.push(await context(runtimeOptions))
  }
  for (const ctx of contexts) {
    await ctx.watch()
  }
  console.log('[momai-noticias:build] Watching UI + runtime changes...')
} else {
  if (entries.length > 0) {
    await build(uiOptions)
    console.log('[momai-noticias:build] Built UI →', entries.map((e) => e.out + '.js').join(', '))
  }
  if (hasRuntime) {
    await build(runtimeOptions)
    writeDistPackageJson()
    console.log('[momai-noticias:build] Built Runtime → dist/runtime.js (CommonJS)')
  }
  reportBundleSizes()
}
