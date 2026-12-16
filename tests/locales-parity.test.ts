import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const LOCALES = ['pt-BR', 'en-US', 'es', 'fr', 'de', 'it']

function readLocale(locale: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path.join(repoRoot, 'locales', `${locale}.json`), 'utf8'))
}

function flatten(value: unknown, prefix = '', out = new Map<string, unknown>()): Map<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      flatten(child, prefix ? `${prefix}.${key}` : key, out)
    }
    return out
  }
  out.set(prefix, value)
  return out
}

function placeholders(value: unknown): string[] {
  const matches = String(value).match(/\{[^{}]+\}/g) ?? []
  return [...matches].sort()
}

function sourceFiles(dir: string): string[] {
  const entries = readdirSync(dir, { withFileTypes: true })
  const files: string[] = []
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) files.push(...sourceFiles(fullPath))
    else if (/\.(ts|tsx)$/.test(entry.name)) files.push(fullPath)
  }
  return files
}

const dictionaries = Object.fromEntries(
  LOCALES.map((locale) => [locale, flatten(readLocale(locale))])
) as Record<string, Map<string, unknown>>

const referenceKeys = [...dictionaries['pt-BR'].keys()].sort()

describe('Locale dictionaries contract (QA-09)', () => {
  it('keeps exactly the same keys in all 6 locales', () => {
    expect(referenceKeys.length).toBeGreaterThan(0)
    for (const locale of LOCALES) {
      expect([...dictionaries[locale].keys()].sort(), locale).toEqual(referenceKeys)
    }
  })

  it('keeps the same {placeholder} sets per key across all 6 locales', () => {
    for (const key of referenceKeys) {
      const expected = placeholders(dictionaries['pt-BR'].get(key))
      for (const locale of LOCALES) {
        expect(placeholders(dictionaries[locale].get(key)), `${locale} ${key}`).toEqual(expected)
      }
    }
  })

  it('has only non-empty translated strings', () => {
    for (const locale of LOCALES) {
      for (const [key, value] of dictionaries[locale]) {
        expect(typeof value, `${locale} ${key} should be a string`).toBe('string')
        expect(String(value).trim(), `${locale} ${key} is empty`).not.toBe('')
      }
    }
  })

  it('defines every literal translation key used by the UI source', () => {
    const usedKeys = new Set<string>()
    for (const file of sourceFiles(path.join(repoRoot, 'src'))) {
      const source = readFileSync(file, 'utf8')
      const matcher = /(^|[^A-Za-z0-9_$])(?:t|translate)\(\s*['"]([^'"]+)['"]/gm
      let match: RegExpExecArray | null
      while ((match = matcher.exec(source))) usedKeys.add(match[2])
    }
    expect(usedKeys.size).toBeGreaterThan(0)
    for (const key of usedKeys) {
      expect(dictionaries['pt-BR'].has(key), `missing locale key: ${key}`).toBe(true)
    }
    for (const locale of LOCALES) {
      for (const key of usedKeys) {
        expect(dictionaries[locale].has(key), `${locale} missing locale key: ${key}`).toBe(true)
      }
    }
  })
})
