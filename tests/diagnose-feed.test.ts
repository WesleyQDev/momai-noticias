import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const repoRoot = path.resolve(__dirname, '..')
const scriptPath = path.join(repoRoot, 'scripts', 'diagnose-feed.mjs')

function runScript(args: string[]) {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: repoRoot,
    encoding: 'utf8'
  })
}

describe('diagnose-feed script', () => {
  it('exposes an npm diagnose script', () => {
    const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'))
    expect(pkg.scripts?.diagnose).toBe('node scripts/diagnose-feed.mjs')
  })

  it('prints usage with --help and exits successfully', () => {
    const res = runScript(['--help'])
    expect(res.status).toBe(0)
    expect(res.stdout).toContain('--lang')
  })

  it('exits non-zero when the requested language has no catalog sources', () => {
    const res = runScript(['--lang', 'zz-ZZ'])
    expect(res.status).toBe(1)
    expect(`${res.stdout}${res.stderr}`).toContain('No sources found')
  })
})
