import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)))

function readText(rel: string): string {
  return readFileSync(path.join(root, rel), 'utf8')
}

const buildMjs = readText('build.mjs')
const tsconfig = JSON.parse(readText('tsconfig.json')) as {
  compilerOptions?: { paths?: Record<string, string[]> }
}
const workflowPath = path.join(root, '.github/workflows/ci.yml')
const workflow = existsSync(workflowPath) ? readFileSync(workflowPath, 'utf8') : ''

describe('Build portability (MD-04)', () => {
  it('resolves the MomAI host root via MOMAI_SRC_DIR with explicit candidates', () => {
    expect(buildMjs).toContain('MOMAI_SRC_DIR')
    expect(buildMjs).toContain('momaiSrcCandidates')
    expect(buildMjs).toContain('hooks')
    expect(buildMjs).toContain('useExtensionEvents.ts')
  })

  it('falls back to a bundled momai:events shim when the host checkout is missing', () => {
    expect(buildMjs).toContain('momai-events-shim')
    expect(buildMjs).toContain('__momai_extension_event_hub_instance')
    expect(buildMjs).toContain("[momai-noticias:build] AVISO: checkout do MomAI")
  })

  it('drops dead momai:api/registry/constants aliases from build and tsconfig', () => {
    expect(buildMjs).not.toMatch(/['"]momai:(api|registry|constants)['"]\s*:/)
    const paths = tsconfig.compilerOptions?.paths ?? {}
    expect(paths).not.toHaveProperty('momai:api')
    expect(paths).not.toHaveProperty('momai:registry')
    expect(paths).not.toHaveProperty('momai:constants')
  })

  it('keeps the live momai:sdk and momai:events type paths in tsconfig', () => {
    const paths = tsconfig.compilerOptions?.paths ?? {}
    expect(paths['momai:sdk']).toEqual(['./src/sdk-shim.d.ts'])
    expect(paths['momai:events']).toEqual(['./src/events-shim.d.ts'])
  })
})

describe('Build watch mode (MD-05)', () => {
  it('watches the runtime context as well as the UI context', () => {
    expect(buildMjs).toContain('context(uiOptions)')
    expect(buildMjs).toContain('context(runtimeOptions)')
  })

  it('writes dist/package.json (CommonJS pin) on runtime rebuilds and at watch startup', () => {
    expect(buildMjs).toContain('writeDistPackageJson')
    expect(buildMjs).toContain('write-dist-package-json')
    expect(buildMjs).toContain("type: 'commonjs'")
    const watchIndex = buildMjs.indexOf('if (isWatch)')
    const watchCall = buildMjs.indexOf('writeDistPackageJson()', watchIndex)
    expect(watchCall).toBeGreaterThan(watchIndex)
  })
})

describe('Production minify and bundle sizes (MD-06)', () => {
  it('minifies by default without depending on external NODE_ENV=production', () => {
    expect(buildMjs).toContain('const isDev =')
    expect(buildMjs).toMatch(/minify:\s*!isDev/)
    expect(buildMjs).not.toContain("minify: process.env.NODE_ENV === 'production'")
    expect(buildMjs).not.toMatch(/minify:\s*false/)
  })

  it('enables sourcemaps only in dev output', () => {
    expect(buildMjs).toMatch(/sourcemap:\s*isDev/)
  })

  it('reports bundle sizes after a production build', () => {
    expect(buildMjs).toContain('reportBundleSizes')
    expect(buildMjs).toContain('statSync')
    expect(buildMjs).toContain('SIZE_WARN_BYTES')
  })
})

describe('CI workflow (MD-08/QA-08)', () => {
  it('exists and runs on push and pull_request', () => {
    expect(workflow).not.toBe('')
    expect(workflow).toContain('push:')
    expect(workflow).toContain('pull_request:')
  })

  it('installs with the frozen lockfile and gates on typecheck, test and build', () => {
    expect(workflow).toContain('pnpm install --frozen-lockfile')
    expect(workflow).toContain('pnpm typecheck')
    expect(workflow).toContain('pnpm test')
    expect(workflow).toContain('pnpm build')
  })

  it('runs a dependency audit step', () => {
    expect(workflow).toContain('pnpm audit')
  })
})
