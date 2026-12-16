import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import catalog from '../sources/catalog.json'
import pkg from '../package.json'
import ptBR from '../locales/pt-BR.json'
import enUS from '../locales/en-US.json'
import esLocale from '../locales/es.json'
import frLocale from '../locales/fr.json'
import deLocale from '../locales/de.json'
import itLocale from '../locales/it.json'

function readRepoFile(name: string): string {
  return readFileSync(new URL(`../${name}`, import.meta.url), 'utf8')
}

function flatten(value: unknown, prefix = '', out: Record<string, string> = {}): Record<string, string> {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      flatten(child, prefix ? `${prefix}.${key}` : key, out)
    }
  } else {
    out[prefix] = String(value)
  }
  return out
}

const expectedCounts: Record<string, number> = {
  'pt-BR': 29,
  'en-US': 8,
  es: 3,
  fr: 3,
  de: 3,
  it: 2,
}

interface ReadmeExpectation {
  language: string
  file: string
  countFragment: string
  examples: string[]
  features: string[]
}

const readmeExpectations: ReadmeExpectation[] = [
  {
    language: 'en-US',
    file: 'README.md',
    countFragment: '8 sources in English',
    examples: ['BBC World News', 'Reuters', 'The Verge', 'TechCrunch', 'Wired'],
    features: ['live ticker', 'widget', 'like or dislike', 'feedback', 'mute terms', 'block publishers'],
  },
  {
    language: 'pt-BR',
    file: 'README.pt-BR.md',
    countFragment: '29 fontes em português brasileiro',
    examples: ['G1', 'Folha de S.Paulo', 'BBC News Brasil', 'Canaltech', 'InfoMoney'],
    features: ['faixa em tempo real', 'widget de manchetes', 'curtir ou não curtir', 'feedback', 'silenciar termos', 'bloquear fontes'],
  },
  {
    language: 'es',
    file: 'README.es.md',
    countFragment: '3 fuentes en español',
    examples: ['El País — América', 'BBC News Mundo', 'Xataka'],
    features: ['barra en tiempo real', 'widget de titulares', 'me gusta', 'feedback', 'silenciar términos', 'bloquear fuentes'],
  },
  {
    language: 'fr',
    file: 'README.fr.md',
    countFragment: '3 sources en français',
    examples: ['Le Monde', 'France 24', 'Numerama'],
    features: ['bandeau en direct', 'widget de manchettes', 'aimer ou ne pas aimer', 'masquer les termes', 'bloquer les sources'],
  },
  {
    language: 'de',
    file: 'README.de.md',
    countFragment: '3 Quellen auf Deutsch',
    examples: ['Der Spiegel', 'Tagesschau', 'Heise Online'],
    features: ['live-ticker', 'schlagzeilen-widget', 'gefällt mir', 'feedback', 'begriffe ausblenden', 'quellen blockieren'],
  },
  {
    language: 'it',
    file: 'README.it.md',
    countFragment: '2 fonti in italiano',
    examples: ['Corriere della Sera', 'ANSA.it'],
    features: ['barra in tempo reale', 'widget dei titoli', 'mi piace', 'feedback', 'silenziare i termini', 'bloccare le fonti'],
  },
]

const readmes = new Map(readmeExpectations.map((item) => [item.file, readRepoFile(item.file)]))

describe('LICENSE (MD-07)', () => {
  it('ships the MIT license text naming WesleyQDev', () => {
    const license = readRepoFile('LICENSE')
    expect(pkg.license).toBe('MIT')
    expect(license).toContain('MIT License')
    expect(license).toContain('Permission is hereby granted, free of charge')
    expect(license).toContain('WesleyQDev')
  })
})

describe('Catalog source counts behind the READMEs (MD-10)', () => {
  it('has 48 sources with the per-language breakdown stated in the READMEs', () => {
    const counts: Record<string, number> = {}
    for (const source of catalog) {
      counts[source.language] = (counts[source.language] ?? 0) + 1
    }
    expect(catalog.length).toBe(48)
    expect(counts).toEqual(expectedCounts)
  })
})

describe('READMEs (MD-10)', () => {
  for (const item of readmeExpectations) {
    it(`${item.file} states the real ${item.language} and global counts`, () => {
      const text = readmes.get(item.file) ?? ''
      expect(text).toContain(item.countFragment)
      expect(text).toContain('48')
      expect(text).toContain(String(expectedCounts[item.language]))
    })

    it(`${item.file} only exemplifies sources that exist in the ${item.language} catalog`, () => {
      const text = readmes.get(item.file) ?? ''
      for (const example of item.examples) {
        expect(text, `${item.file} should mention ${example}`).toContain(example)
        const existsInLanguage = catalog.some(
          (source) => source.language === item.language && source.title.includes(example),
        )
        expect(existsInLanguage, `${example} should be a ${item.language} catalog title`).toBe(true)
      }
    })

    it(`${item.file} mentions ticker, widget, feedback, mute, and source blocking`, () => {
      const lower = (readmes.get(item.file) ?? '').toLowerCase()
      for (const feature of item.features) {
        expect(lower, `${item.file} should mention "${feature}"`).toContain(feature)
      }
    })
  }

  it('drops the stale "more than 35 sources" claim and the nonexistent Il Post', () => {
    const staleClaims = [
      'mais de 35',
      'more than 35',
      'más de 35',
      'plus de 35',
      'mehr als 35',
      'più di 35',
      'Il Post',
    ]
    for (const [file, text] of readmes) {
      for (const claim of staleClaims) {
        expect(text, `${file} should not contain "${claim}"`).not.toContain(claim)
      }
    }
  })

  it('uses "ordenador", not "computador", in the Spanish README', () => {
    const es = readmes.get('README.es.md') ?? ''
    expect(es).not.toContain('computador')
    expect(es).toContain('ordenador')
  })
})

describe('Italian locale editorial strings (MD-11)', () => {
  it('translates market quotes with the Italian word for market', () => {
    expect(itLocale.app.ticker.ariaLabel).toContain('quotazioni di mercato')
    expect(itLocale.app.ticker.ariaLabel).not.toContain('mercado')
  })

  it('translates the world topic as "Mondo"', () => {
    expect(itLocale.topics.mundo).toBe('Mondo')
  })
})

describe('German locale formal address (MD-11)', () => {
  it('uses Sie forms in forYou and embedBlockedDesc', () => {
    expect(deLocale.app.forYou).toBe('Für Sie')
    expect(deLocale.app.embedBlockedDesc).toContain('Nutzen Sie')
    expect(deLocale.app.emptySearch).toContain('Ihre')
  })

  it('contains no informal du/dich/dir forms anywhere', () => {
    const informal = /\b(du|dich|dir|dein|deine|deiner|deinem|deinen|euch|Nutze)\b/
    for (const [key, value] of Object.entries(flatten(deLocale))) {
      expect(value, `${key} should stay formal`).not.toMatch(informal)
    }
  })
})

describe('Locale parity is preserved (MD-11)', () => {
  const locales: Record<string, unknown> = {
    'pt-BR': ptBR,
    'en-US': enUS,
    es: esLocale,
    fr: frLocale,
    de: deLocale,
    it: itLocale,
  }

  it('keeps identical keys with identical placeholders in all 6 locales', () => {
    const flattened = Object.fromEntries(
      Object.entries(locales).map(([name, locale]) => [name, flatten(locale)]),
    )
    const referenceKeys = Object.keys(flattened['pt-BR']).sort()
    expect(referenceKeys.length).toBeGreaterThan(150)

    const placeholders = (value: string) =>
      [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort().join(',')

    for (const [name, values] of Object.entries(flattened)) {
      expect(Object.keys(values).sort(), `${name} keys`).toEqual(referenceKeys)
      for (const key of referenceKeys) {
        expect(placeholders(values[key] ?? ''), `${name}.${key} placeholders`).toBe(
          placeholders(flattened['pt-BR'][key] ?? ''),
        )
      }
    }
  })
})
