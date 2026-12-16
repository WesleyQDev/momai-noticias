import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, expect } from 'vitest'
import manifest from '../manifest.json'

// Regression tests for MD-03, MD-09, MD-12 and MD-14 (manifest metadata).
// Keep this list in sync with the CanonicalTopic union in src/services/types.ts.
const CANONICAL_TOPICS = [
  'tecnologia',
  'economia',
  'politica',
  'ciencia',
  'esportes',
  'cultura',
  'games',
  'saude',
  'mundo',
  'geral'
] as const

const EXPECTED_LOCALES = ['pt-BR', 'en-US', 'es', 'fr', 'de', 'it'] as const

const m = manifest as any
const locales = (m.locales || {}) as Record<string, any>

describe('Manifest metadata (MD-03/MD-09/MD-12/MD-14)', () => {
  it('aligns top-level tags with the pt-BR locale variant', () => {
    expect(m.tags).toEqual(locales['pt-BR'].tags)
  })

  it('localizes the headlines widget in all 6 locales', () => {
    const uiWidget = (m.ui?.widgets || []).find((w: any) => w.id === 'headlines')
    expect(uiWidget).toBeTruthy()

    for (const lang of EXPECTED_LOCALES) {
      const widget = locales[lang]?.widgets?.headlines
      expect(widget, lang).toBeTruthy()
      expect(typeof widget.name).toBe('string')
      expect(widget.name.trim()).not.toBe('')
      expect(typeof widget.description).toBe('string')
      expect(widget.description.trim()).not.toBe('')

      const preview = widget.galleryPreview
      expect(Array.isArray(preview), lang).toBe(true)
      expect(preview.length).toBeGreaterThan(0)
      for (const block of preview) {
        expect(typeof block.type).toBe('string')
        expect(block.type.trim()).not.toBe('')
        if (block.type === 'image') {
          expect(block.src).toBe(uiWidget.galleryPreview[0].src)
          expect(typeof block.alt).toBe('string')
          expect(block.alt.trim()).not.toBe('')
        } else {
          expect(typeof block.text).toBe('string')
          expect(block.text.trim()).not.toBe('')
        }
      }
    }

    // pt-BR copy tracks the static ui.widgets entry rendered without a locale.
    expect(locales['pt-BR'].widgets.headlines.name).toBe(uiWidget.name)
    expect(locales['pt-BR'].widgets.headlines.description).toBe(uiWidget.description)
  })

  it('describes all 10 canonical topics in the get_feed topic parameter', () => {
    const getFeed = (m.tools || []).find((t: any) => t.name === 'get_feed')
    expect(getFeed).toBeTruthy()
    const description: string = getFeed.parameters?.properties?.topic?.description || ''
    for (const topic of CANONICAL_TOPICS) {
      expect(description, topic).toContain(topic)
    }
  })

  it('declares news_article_feedback in storage.locations', () => {
    const locations: string[] = m.storage?.locations || []
    expect(locations.some((entry) => entry.includes('news_article_feedback'))).toBe(true)
  })

  it('uses a whitelisted theme accent', () => {
    expect(['emerald', 'blue', 'violet', undefined]).toContain(m.theme?.accent)
    expect(m.theme?.accent).toBe('blue')
  })

  it('keeps SKILL.md coherent with the manifest name, topics and tools', () => {
    const skill = readFileSync(resolve(__dirname, '..', 'SKILL.md'), 'utf-8')

    const frontmatterName = /^name:\s*(.+)$/m.exec(skill)?.[1]?.trim()
    expect(frontmatterName).toBe(m.name)

    expect(skill).toContain('get_ticker_data')
    for (const topic of CANONICAL_TOPICS) {
      expect(skill, topic).toContain(topic)
    }
  })
})
