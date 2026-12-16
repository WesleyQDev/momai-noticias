import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Regression guards for BE-07 / MD-15 / QA-04: dependency hygiene and the
// patched-version floors must not silently drift back.
type PackageJson = {
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
}

function readJson(relPath: string): Record<string, unknown> {
  return JSON.parse(readFileSync(new URL(relPath, import.meta.url), 'utf8')) as Record<string, unknown>
}

const pkg = readJson('../package.json') as PackageJson
const deps = pkg.dependencies ?? {}
const devDeps = pkg.devDependencies ?? {}
const peerDeps = pkg.peerDependencies ?? {}

type Version = [number, number, number]

function parseVersion(input: string): Version {
  const match = input.match(/(\d+)\.(\d+)\.(\d+)/)
  if (!match) throw new Error(`Cannot parse a version from "${input}"`)
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

function compareVersions(a: Version, b: Version): number {
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] - b[i]
  }
  return 0
}

// Lowest version a range accepts (the numeric floor of ^, ~, >= or an exact pin).
function rangeFloor(range: string): Version {
  return parseVersion(range)
}

function installedVersion(name: string): string {
  const installed = readJson(`../node_modules/${name}/package.json`)
  return String(installed.version)
}

describe('Dependency hygiene (BE-07, MD-15, QA-04)', () => {
  it('does not declare the unused @heroicons/react anywhere', () => {
    expect(deps['@heroicons/react']).toBeUndefined()
    expect(devDeps['@heroicons/react']).toBeUndefined()
    expect(peerDeps['@heroicons/react']).toBeUndefined()
  })

  it('declares react/react-dom for local dev while keeping them as host peers', () => {
    expect(devDeps.react).toBeTruthy()
    expect(devDeps['react-dom']).toBeTruthy()
    expect(peerDeps.react).toBeTruthy()
    expect(peerDeps['react-dom']).toBeTruthy()
  })

  it('requires a patched fast-xml-parser (>= 5.12.1) in the range and the lockfile', () => {
    const range = deps['fast-xml-parser']
    expect(range).toBeTruthy()
    expect(compareVersions(rangeFloor(range as string), [5, 12, 1])).toBeGreaterThanOrEqual(0)
    expect(compareVersions(parseVersion(installedVersion('fast-xml-parser')), [5, 12, 1])).toBeGreaterThanOrEqual(0)
  })

  it('does not pin vitest exactly and requires a patched release (>= 4.1.12)', () => {
    const range = devDeps.vitest
    expect(range).toBeTruthy()
    // An exact pin (no ^, ~ or >= operator) blocks patched releases.
    expect(range as string).not.toMatch(/^[=v]?\d+\.\d+\.\d+$/)
    expect(compareVersions(rangeFloor(range as string), [4, 1, 12])).toBeGreaterThanOrEqual(0)
    expect(compareVersions(parseVersion(installedVersion('vitest')), [4, 1, 12])).toBeGreaterThanOrEqual(0)
  })
})
