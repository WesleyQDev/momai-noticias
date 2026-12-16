import { describe, expect, it, vi } from 'vitest'

vi.mock('momai:sdk', () => ({
  default: {
    locale: 'pt-BR',
    api: {
      post: vi.fn()
    }
  }
}))

vi.mock('../src/services/api', () => ({
  newsApi: {
    addCustomSource: vi.fn()
  }
}))

import { renderToStaticMarkup } from 'react-dom/server'
import { SourcesSettingsModal } from '../src/components/SourcesSettingsModal'
import { DEFAULT_USER_PROFILE } from '../src/services/types'
import type { FeedSource } from '../src/services/types'

const curatedSources: FeedSource[] = [
  {
    id: 'g1-geral',
    title: 'G1',
    homepage: 'https://www.g1.globo.com/',
    feed: 'https://g1.globo.com/rss.xml',
    language: 'pt-BR',
    topics: ['geral']
  },
  {
    id: 'tecnoblog',
    title: 'Tecnoblog',
    homepage: 'https://tecnoblog.net',
    feed: 'https://tecnoblog.net/feed',
    language: 'pt-BR',
    topics: ['tecnologia']
  },
  {
    id: 'the-verge',
    title: 'The Verge',
    homepage: 'https://www.theverge.com/',
    feed: 'https://theverge.com/rss.xml',
    language: 'en-US',
    topics: ['tecnologia']
  }
]

const customSource: FeedSource = {
  id: 'custom-hn',
  title: 'Hacker News',
  homepage: 'https://news.ycombinator.com/',
  feed: 'https://news.ycombinator.com/rss',
  language: 'en-US',
  topics: ['tecnologia'],
  isCustom: true
}

function renderSettings() {
  return renderToStaticMarkup(
    <SourcesSettingsModal
      profile={{
        ...DEFAULT_USER_PROFILE,
        languages: ['pt-BR'],
        followedSources: ['g1-geral'],
        customSources: [customSource],
        retentionDays: 7
      }}
      curatedSources={curatedSources}
      onSave={() => {}}
      onResetOnboarding={() => {}}
      onClose={() => {}}
    />
  )
}

describe('SourcesSettingsModal', () => {
  it('renders accessible tabs, inputs, labels, icons and focus-visible styles', () => {
    const html = renderSettings()

    // Tabs and panel semantics
    expect(html).toContain('role="tablist"')
    expect(html).toContain('role="tab"')
    expect(html).toContain('aria-selected="true"')
    expect(html).toContain('aria-selected="false"')
    expect(html).toContain('role="tabpanel"')
    expect(html).toContain('aria-labelledby="settings-tab-sources"')
    expect(html).toContain('id="settings-panel-sources"')

    // Inputs and icon-only/action buttons have explicit labels
    expect(html).toContain('aria-label="Adicionar site ou RSS (ex: tecnoblog.net)"')
    expect(html).toContain('aria-label="Filtrar fontes por nome..."')
    expect(html).toContain('aria-label="Personalizar do Início"')
    expect(html).toContain('aria-label="Voltar"')
    expect(html).toContain('aria-label="Bloquear: G1"')
    expect(html).toContain('title="Bloquear"')

    // Toggle buttons expose pressed state and focus-visible ring
    expect(html).toContain('aria-pressed="true"')
    expect(html).toContain('aria-pressed="false"')
    expect(html).toContain('focus-visible:ring-2')
    expect(html).toContain('focus-visible:ring-accent/40')

    // Vector icons only: no legacy emoji/symbol glyph buttons
    expect(html).toContain('<svg')
    expect(html).not.toContain('⚙️')
    expect(html).not.toContain('🚫')
    expect(html).not.toContain('✓')
    expect(html).not.toContain('✕')
    expect(html).not.toContain('🇧🇷')
    expect(html).not.toContain('💻')
  })

  it('groups curated sources by selected language while keeping extra custom sources', () => {
    const html = renderSettings()

    expect(html).toContain('Português (Brasil)')
    expect(html).toContain('G1')
    expect(html).toContain('Tecnoblog')
    expect(html).toContain('Fontes adicionadas')
    expect(html).toContain('Hacker News')
    expect(html).toContain('news.ycombinator.com')
    expect(html).not.toContain('The Verge')
    expect(html).not.toContain('Inglês (EUA)')
    expect(html).toContain('1 de 2 seguidas')
  })
})
