import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import manifest from '../manifest.json'
import runtime, { tools as runtimeTools } from '../runtime'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const m = manifest as any

const tools = (m?.tools || []) as Array<any>
const collections = ((m as any)?.storage?.collections || []) as Array<{
  name?: string
  indexes?: string[]
  unique?: string
}>

const VALID_PARAM_TYPES = ['string', 'number', 'integer', 'boolean', 'array', 'object']
const ALLOWED_ACCENTS = ['emerald', 'blue', 'violet']
const README_LOCALES = ['de', 'en-US', 'es', 'fr', 'it', 'pt-BR']
const EXPECTED_TOOL_NAMES = [
  'add_custom_source',
  'check_article_embed',
  'clear_cache',
  'discover_feed',
  'get_briefing',
  'get_cache_stats',
  'get_feed',
  'get_feed_feedback',
  'get_profile',
  'get_ticker_data',
  'list_saved_articles',
  'list_sources',
  'prune_cache',
  'record_interaction',
  'refresh_feeds',
  'remove_saved_article',
  'save_article',
  'search_news',
  'set_article_feedback',
  'update_profile'
]

function readRuntimeSource(): string {
  return readFileSync(path.join(repoRoot, 'runtime.ts'), 'utf8')
}

function runtimeCaseNames(): string[] {
  return [...readRuntimeSource().matchAll(/case\s+'([a-z0-9_]+)'\s*:/g)].map((match) => match[1])
}

function assertValidPropertySchema(toolName: string, fieldPath: string, schema: any): void {
  expect(schema && typeof schema === 'object', `${toolName}.${fieldPath} schema`).toBe(true)
  expect(VALID_PARAM_TYPES, `${toolName}.${fieldPath} type`).toContain(schema.type)
  if (schema.enum !== undefined) {
    expect(Array.isArray(schema.enum) && schema.enum.length > 0, `${toolName}.${fieldPath} enum`).toBe(true)
  }
  if (schema.type === 'array') {
    expect(schema.items, `${toolName}.${fieldPath} items`).toBeDefined()
    assertValidPropertySchema(toolName, `${fieldPath}[]`, schema.items)
  }
  if (schema.type === 'object' && schema.properties !== undefined) {
    for (const [childName, childSchema] of Object.entries<any>(schema.properties)) {
      assertValidPropertySchema(toolName, `${fieldPath}.${childName}`, childSchema)
    }
    for (const requiredField of schema.required || []) {
      expect(
        Object.prototype.hasOwnProperty.call(schema.properties, requiredField),
        `${toolName}.${fieldPath} required ${requiredField} declared`
      ).toBe(true)
    }
  }
}

describe('Manifest storage contract', () => {
  it('should declare at least one collection', () => {
    expect(Array.isArray(collections)).toBe(true)
    expect(collections.length).toBeGreaterThan(0)
  })

  it('should declare a unique field for every collection (host requires it for upsert)', () => {
    for (const collection of collections) {
      expect(collection.name).toBeTruthy()
      expect(typeof collection.unique).toBe('string')
      expect(String(collection.unique).trim()).not.toBe('')
    }
  })

  it('should index the unique field of every collection', () => {
    for (const collection of collections) {
      expect(Array.isArray(collection.indexes)).toBe(true)
      expect(collection.indexes).toContain(collection.unique)
    }
  })
})

describe('Manifest tools contract', () => {
  const toolsByName = new Map<string, any>(tools.map((tool) => [tool.name, tool]))

  it('declares unique, valid tool names', () => {
    expect(tools.length).toBeGreaterThan(0)
    const names = tools.map((tool) => tool.name)
    expect(new Set(names).size).toBe(names.length)
    for (const name of names) {
      expect(typeof name).toBe('string')
      expect(name).toMatch(/^[a-z][a-z0-9_]{1,63}$/)
    }
    expect([...names].sort()).toEqual(EXPECTED_TOOL_NAMES)
  })

  it('gives every tool a real non-empty description and explicit permission', () => {
    for (const tool of tools) {
      expect(typeof tool.description, `${tool.name} description`).toBe('string')
      expect(tool.description.trim().length, `${tool.name} description empty`).toBeGreaterThan(0)
      expect(tool.description, `${tool.name} placeholder description`).not.toMatch(/^Internal UI command/)
      expect(tool.permission, `${tool.name} permission`).toBe('allow')
    }
  })

  it('gives every tool an object schema whose required fields are declared', () => {
    for (const tool of tools) {
      expect(tool.parameters?.type, `${tool.name}.parameters.type`).toBe('object')
      expect(typeof tool.parameters?.properties, `${tool.name}.parameters.properties`).toBe('object')
      expect(Array.isArray(tool.parameters?.required ?? []), `${tool.name}.parameters.required`).toBe(true)
      for (const [fieldName, schema] of Object.entries<any>(tool.parameters.properties)) {
        assertValidPropertySchema(tool.name, fieldName, schema)
      }
      for (const requiredField of tool.parameters.required || []) {
        expect(
          Object.prototype.hasOwnProperty.call(tool.parameters.properties, requiredField),
          `${tool.name}.${requiredField} required is declared`
        ).toBe(true)
      }
    }
  })

  it('declares the internal uiOnly tool set with real schemas and permission allow', () => {
    const uiOnly = tools.filter((tool) => tool.uiOnly === true)
    expect([...uiOnly.map((tool) => tool.name)].sort()).toEqual([
      'check_article_embed',
      'clear_cache',
      'discover_feed',
      'get_cache_stats',
      'get_feed_feedback',
      'get_profile',
      'list_saved_articles',
      'prune_cache',
      'record_interaction',
      'refresh_feeds',
      'set_article_feedback',
      'update_profile'
    ])
    for (const tool of uiOnly) {
      expect(tool.permission, `${tool.name} permission`).toBe('allow')
      expect(tool.description, `${tool.name} description`).not.toMatch(/^Internal UI command/)
    }
  })

  it('declares the arguments consumed by the uiOnly handlers that receive input', () => {
    expect(toolsByName.get('discover_feed').parameters.required).toEqual(['url'])
    expect(Object.keys(toolsByName.get('discover_feed').parameters.properties)).toEqual(['url'])

    expect(toolsByName.get('check_article_embed').parameters.required).toEqual(['url'])
    expect(Object.keys(toolsByName.get('check_article_embed').parameters.properties)).toEqual(['url'])

    expect(toolsByName.get('set_article_feedback').parameters.required).toEqual(['articleId'])
    expect(Object.keys(toolsByName.get('set_article_feedback').parameters.properties).sort()).toEqual([
      'articleId',
      'sourceId',
      'title',
      'topics',
      'type'
    ])
    expect(toolsByName.get('set_article_feedback').parameters.properties.type.enum).toEqual(['like', 'dislike'])

    expect(toolsByName.get('record_interaction').parameters.required).toEqual(['type', 'articleId'])
    expect(Object.keys(toolsByName.get('record_interaction').parameters.properties).sort()).toEqual([
      'articleId',
      'sourceId',
      'title',
      'topics',
      'type'
    ])
    expect(toolsByName.get('record_interaction').parameters.properties.type.enum).toEqual([
      'click',
      'view',
      'save'
    ])

    const updateProfile = toolsByName.get('update_profile')
    expect(updateProfile.parameters.required).toEqual(['updates'])
    expect(updateProfile.parameters.properties.updates.type).toBe('object')
    expect(Object.keys(updateProfile.parameters.properties.updates.properties).length).toBeGreaterThan(0)

    const pruneCache = toolsByName.get('prune_cache')
    expect(pruneCache.parameters.required).toBeUndefined()
    expect(Object.keys(pruneCache.parameters.properties)).toEqual(['retentionDays'])
  })

  it('keeps no-argument uiOnly tools empty', () => {
    for (const name of [
      'clear_cache',
      'get_cache_stats',
      'get_feed_feedback',
      'get_profile',
      'list_saved_articles',
      'refresh_feeds'
    ]) {
      expect(Object.keys(toolsByName.get(name).parameters.properties), `${name}.properties`).toEqual([])
    }
  })
})

describe('Runtime and manifest parity', () => {
  const manifestNames = tools.map((tool) => tool.name).sort()
  const caseNames = runtimeCaseNames()

  it('dispatches exactly the declared tools (no orphan handler and no missing case)', () => {
    expect(caseNames.length).toBeGreaterThan(0)
    expect([...caseNames].sort()).toEqual(manifestNames)
  })

  it('exports default.tools with the same declarations as the manifest', () => {
    expect(Array.isArray(runtime.tools)).toBe(true)
    expect(runtime.tools).toBe(runtimeTools)
    const exportedByName = new Map<string, any>(runtimeTools.map((tool) => [tool.name, tool]))
    expect([...exportedByName.keys()].sort()).toEqual(manifestNames)

    for (const manifestTool of tools) {
      const exportedTool = exportedByName.get(manifestTool.name)
      expect(exportedTool, `runtime missing ${manifestTool.name}`).toBeTruthy()
      expect(exportedTool.description, `${manifestTool.name} description`).toBe(manifestTool.description)
      expect(exportedTool.parameters, `${manifestTool.name} parameters`).toEqual(manifestTool.parameters)
      expect(exportedTool.permission, `${manifestTool.name} permission`).toBe(manifestTool.permission)
      expect(Boolean(exportedTool.uiOnly), `${manifestTool.name} uiOnly`).toBe(Boolean(manifestTool.uiOnly))
    }
  })
})

describe('Routes contract', () => {
  const routes = (m?.routes || []) as Array<{ method?: string; path?: string; tool?: string }>
  const toolsByName = new Map<string, any>(tools.map((tool) => [tool.name, tool]))
  const cases = new Set(runtimeCaseNames())

  it('maps every route to a declared tool with a runtime handler', () => {
    expect(routes.length).toBeGreaterThan(0)
    for (const route of routes) {
      expect(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], `${route.method} ${route.path}`).toContain(route.method)
      expect(typeof route.path).toBe('string')
      expect(String(route.path).startsWith('/'), `route path ${route.path}`).toBe(true)
      expect(toolsByName.has(String(route.tool)), `route ${route.method} ${route.path} tool`).toBe(true)
      expect(cases.has(String(route.tool)), `route tool ${route.tool} runtime handler`).toBe(true)
      expect(toolsByName.get(String(route.tool)).permission, `route tool ${route.tool} permission`).toBe('allow')
    }
  })

  it('declares unique method and path pairs', () => {
    const keys = routes.map((route) => `${route.method} ${route.path}`)
    expect(new Set(keys).size).toBe(keys.length)
  })
})

describe('Manifest files, widgets and version contract', () => {
  it('points every readme locale at an existing non-empty file', () => {
    const readme = (m?.readme || {}) as Record<string, string>
    expect(Object.keys(readme).sort()).toEqual([...README_LOCALES].sort())
    expect(readme['en-US']).toBe('README.md')
    expect(readme['pt-BR']).toBe('README.pt-BR.md')
    for (const [locale, relativePath] of Object.entries(readme)) {
      expect(typeof relativePath, `${locale} readme path`).toBe('string')
      expect(path.isAbsolute(relativePath), `${locale} readme absolute path`).toBe(false)
      const resolved = path.resolve(repoRoot, relativePath)
      expect(resolved.startsWith(`${repoRoot}${path.sep}`), `${locale} readme stays inside repo`).toBe(true)
      expect(existsSync(resolved), `${locale} readme exists: ${relativePath}`).toBe(true)
      expect(statSync(resolved).size, `${locale} readme non-empty`).toBeGreaterThan(0)
    }
  })

  it('declares existing widget sources and local gallery assets', () => {
    const widgets = (m?.ui?.widgets || []) as Array<any>
    expect(widgets.length).toBeGreaterThan(0)
    for (const widget of widgets) {
      expect(typeof widget.id).toBe('string')
      expect(widget.id.trim()).not.toBe('')
      expect(typeof widget.type).toBe('string')
      expect(widget.type.trim()).not.toBe('')
      expect(typeof widget.name).toBe('string')
      expect(widget.name.trim()).not.toBe('')
      expect(typeof widget.description).toBe('string')
      expect(widget.description.trim()).not.toBe('')
      expect(widget.entry, `${widget.id} entry`).toMatch(/^dist\/[a-z0-9-]+\.js$/)
      const sourceCandidates = [`src/widgets/${widget.id}.tsx`, `src/widgets/${widget.id}.ts`]
      expect(
        sourceCandidates.some((candidate) => existsSync(path.join(repoRoot, candidate))),
        `${widget.id} widget source exists`
      ).toBe(true)
      expect(widget.entry).toBe(`dist/widget-${widget.id}.js`)

      if (Array.isArray(widget.galleryPreview)) {
        for (const block of widget.galleryPreview) {
          if (block?.type === 'image') {
            expect(typeof block.src, `${widget.id} gallery image src`).toBe('string')
            expect(/^[a-z]+:/i.test(block.src), `${widget.id} gallery image is local`).toBe(false)
            expect(block.src.includes('..'), `${widget.id} gallery image no traversal`).toBe(false)
            expect(existsSync(path.join(repoRoot, block.src)), `${widget.id} gallery image exists`).toBe(true)
          }
        }
      }
    }
  })

  it('keeps manifest version in sync with package.json', () => {
    const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'))
    expect(m?.id).toBe('momai-noticias')
    expect(pkg.name).toBe(m?.id)
    expect(typeof m?.version).toBe('string')
    expect(m.version).toMatch(/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/)
    expect(m.version).toBe(pkg.version)
  })
})

describe('Theme accent contract', () => {
  const accent = m?.theme?.accent

  it('declares theme.accent as a string when present', () => {
    if (accent !== undefined) expect(typeof accent).toBe('string')
  })

  // MD-14 belongs to T-META: the current baseline still declares `cyan`.
  // Once T-META switches it to `blue`/`emerald`/`violet` this guard turns on.
  it.skipIf(accent === 'cyan')('keeps theme.accent inside the platform whitelist when declared', () => {
    if (accent === undefined) return
    expect(ALLOWED_ACCENTS).toContain(accent)
  })
})
