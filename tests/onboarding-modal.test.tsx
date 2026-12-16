// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { addCustomSourceMock } = vi.hoisted(() => ({
  addCustomSourceMock: vi.fn()
}))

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
    addCustomSource: addCustomSourceMock
  }
}))

import { renderToStaticMarkup } from 'react-dom/server'
import { fireEvent, render, screen } from '@testing-library/react'
import { OnboardingModal } from '../src/components/OnboardingModal'
import { DEFAULT_USER_PROFILE } from '../src/services/types'
import type { FeedSource } from '../src/services/types'
import { AVAILABLE_LANGUAGES, CANONICAL_TOPICS, TICKER_NEWS_TYPES } from '../src/services/onboarding-options'
import {
  buildCompletedProfile,
  countVisibleInterests,
  filterSourcesByQuery,
  formatCleanDomain,
  formatEditionDate,
  resolveInitialInterests,
  resolveInitialLanguages,
  toggleAllSourcesForLanguage,
  toggleLanguageWithSources,
  toggleTopicSelection
} from '../src/services/onboarding-state'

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

describe('OnboardingModal', () => {
  beforeEach(() => {
    addCustomSourceMock.mockReset()
  })

  it('renders the 3-stage calm editorial header, vector flags, languages and topics on stage 1', () => {
    const html = renderToStaticMarkup(
      <OnboardingModal
        initialProfile={{
          ...DEFAULT_USER_PROFILE,
          languages: ['pt-BR'],
          interests: ['tecnologia', 'economia', 'geral'],
          followedSources: ['g1-geral', 'tecnoblog']
        }}
        curatedSources={curatedSources}
        onComplete={() => {}}
      />
    )

    // Masthead & 3-stage navigation
    expect(html).toContain('MomAI')
    expect(html).toContain('Notícias')
    expect(html).toContain('Idiomas e temas')
    expect(html).toContain('Fontes')
    expect(html).toContain('Letreiro e filtros')
    expect(html).toContain('aria-current="step"')
    expect(html).toContain('Pular')
    expect(html).toContain('Continuar')

    // All 6 languages with vector SVG flags
    expect(html).toContain('<svg')
    expect(html).toContain('Português (Brasil)')
    expect(html).toContain('Inglês (EUA)')
    expect(html).toContain('Espanhol')
    expect(html).toContain('Francês')
    expect(html).toContain('Alemão')
    expect(html).toContain('Italiano')

    // All 9 canonical topics + visible count excludes 'geral'
    expect(html).toContain('Tecnologia')
    expect(html).toContain('Economia')
    expect(html).toContain('Política')
    expect(html).toContain('Ciência')
    expect(html).toContain('Esportes')
    expect(html).toContain('Cultura')
    expect(html).toContain('Games')
    expect(html).toContain('Saúde')
    expect(html).toContain('Mundo')
    expect(html).toContain('1 selecionado')
    expect(html).toContain('2 selecionados')
    expect(html).not.toContain('3 selecionados')

    // No legacy AI-slop artifacts or emojis
    expect(html).not.toContain('Sua edição')
    expect(html).not.toContain('20% concluído')
    expect(html).not.toContain('>01<')
    expect(html).not.toContain('>BR<')
    expect(html).not.toContain('🇧🇷')
    expect(html).not.toContain('💻')
    expect(html).not.toContain('✨')
  })

  it('renders stage 2 with source filter, custom RSS input, toggle all and custom sources', () => {
    const html = renderToStaticMarkup(
      <OnboardingModal
        initialStep={2}
        initialProfile={{
          ...DEFAULT_USER_PROFILE,
          languages: ['pt-BR'],
          followedSources: ['g1-geral'],
          customSources: [
            {
              id: 'custom-hn',
              title: 'Hacker News',
              homepage: 'https://news.ycombinator.com/',
              feed: 'https://news.ycombinator.com/rss',
              language: 'en-US',
              topics: ['tecnologia'],
              isCustom: true
            }
          ]
        }}
        curatedSources={curatedSources}
        onComplete={() => {}}
      />
    )

    expect(html).toContain('Siga suas fontes favoritas')
    expect(html).toContain('Filtrar fontes...')
    expect(html).toContain('Adicionar site ou RSS')
    expect(html).toContain('Marcar todas')
    expect(html).toContain('1 de 2 selecionadas')
    expect(html).toContain('g1.globo.com')
    expect(html).toContain('tecnoblog.net')
    expect(html).toContain('Fontes adicionadas')
    expect(html).toContain('Hacker News')
    expect(html).toContain('news.ycombinator.com')
    expect(html).toContain('Voltar')
    expect(html).toContain('Continuar')
  })

  it('renders stage 3 with all 4 ticker news types, muted keyword pills and finish CTA', () => {
    const html = renderToStaticMarkup(
      <OnboardingModal
        initialStep={3}
        initialProfile={{
          ...DEFAULT_USER_PROFILE,
          mutedKeywords: ['spoilers', 'fofoca']
        }}
        curatedSources={curatedSources}
        onComplete={() => {}}
      />
    )

    expect(html).toContain('Letreiro e filtros')
    expect(html).toContain('Faixa em tempo real')
    expect(html).toContain('Cotações e Mercado Financeiro')
    expect(html).toContain('Pesquisas Eleitorais')
    expect(html).toContain('Notícias Urgentes e Plantão')
    expect(html).toContain('Destaques e Manchetes do Dia')
    expect(html).toContain('Silenciar termos')
    expect(html).toContain('Opcional')
    expect(html).toContain('spoilers')
    expect(html).toContain('fofoca')
    expect(html).toContain('Remover termo: spoilers')
    expect(html).toContain('Concluir e Explorar')
    expect(html).not.toContain('✨')
    expect(TICKER_NEWS_TYPES).toHaveLength(4)
  })

  it('navigates stages and toggles topics and sources through real clicks', () => {
    const onComplete = vi.fn()
    render(
      <OnboardingModal
        initialProfile={{
          ...DEFAULT_USER_PROFILE,
          languages: ['pt-BR'],
          interests: ['tecnologia', 'economia', 'geral'],
          followedSources: ['g1-geral', 'tecnoblog']
        }}
        curatedSources={curatedSources}
        onComplete={onComplete}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Continuar' }))
    expect(screen.getByText('Siga suas fontes favoritas')).toBeTruthy()
    expect(screen.getByText('2 de 2 selecionadas')).toBeTruthy()

    const g1 = screen.getByText('G1').closest('button') as HTMLButtonElement
    expect(g1.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(g1)
    expect(g1.getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByText('1 de 2 selecionadas')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }))
    expect(screen.getByText('Configure sua edição')).toBeTruthy()
    expect(screen.getByText('2 selecionados')).toBeTruthy()

    const economy = screen.getByRole('button', { name: /Economia/ })
    expect(economy.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(economy)
    expect(economy.getAttribute('aria-pressed')).toBe('false')
    // One selected language + one selected visible topic.
    expect(screen.getAllByText('1 selecionado')).toHaveLength(2)
    expect(onComplete).not.toHaveBeenCalled()
  })

  it('adds a custom source on stage 2 and filters the source list', async () => {
    addCustomSourceMock.mockResolvedValue({
      ok: true,
      source: {
        id: 'custom-new',
        title: 'Novo Feed',
        homepage: 'https://novo.example',
        feed: 'https://novo.example/rss',
        language: 'pt-BR',
        topics: ['geral'],
        isCustom: true
      }
    })
    render(
      <OnboardingModal
        initialStep={2}
        initialProfile={{
          ...DEFAULT_USER_PROFILE,
          languages: ['pt-BR'],
          followedSources: ['g1-geral']
        }}
        curatedSources={curatedSources}
        onComplete={() => {}}
      />
    )

    const urlInput = screen.getByPlaceholderText('Adicionar site ou RSS (ex: tecnoblog.net)') as HTMLInputElement
    fireEvent.change(urlInput, { target: { value: 'https://novo.example' } })
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar' }))

    expect(addCustomSourceMock).toHaveBeenCalledWith('https://novo.example')
    expect(await screen.findByText('Fonte adicionada com sucesso!')).toBeTruthy()
    expect(screen.getByText('Novo Feed')).toBeTruthy()
    expect(screen.getByText('novo.example')).toBeTruthy()
    expect(urlInput.value).toBe('')

    const filterInput = screen.getByPlaceholderText('Filtrar fontes...')
    fireEvent.change(filterInput, { target: { value: 'tecno' } })
    expect(screen.queryByText('G1')).toBeNull()
    expect(screen.getByText('Tecnoblog')).toBeTruthy()
  })

  it('adds and removes muted keywords and finishes onboarding on stage 3', () => {
    const onComplete = vi.fn()
    render(
      <OnboardingModal
        initialStep={3}
        initialProfile={{
          ...DEFAULT_USER_PROFILE,
          mutedKeywords: ['spoilers']
        }}
        curatedSources={curatedSources}
        onComplete={onComplete}
      />
    )

    const keywordInput = screen.getByPlaceholderText(
      'Ex: spoilers, time X, fofoca (pressione Enter)'
    )
    fireEvent.change(keywordInput, { target: { value: 'Fofoca' } })
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar' }))
    expect(screen.getByText('fofoca')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Remover termo: spoilers' }))
    expect(screen.queryByText('spoilers')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Concluir e Explorar' }))

    expect(onComplete).toHaveBeenCalledTimes(1)
    const completed = onComplete.mock.calls[0][0]
    expect(completed.onboardingCompleted).toBe(true)
    expect(completed.mutedKeywords).toEqual(['fofoca'])
  })
})

describe('onboarding-state helpers', () => {
  it('resolves initial languages from profile or app locale', () => {
    expect(resolveInitialLanguages(['es', 'fr'], 'pt-BR')).toEqual(['es', 'fr'])
    expect(resolveInitialLanguages([], 'en-US')).toEqual(['en-US'])
    expect(resolveInitialLanguages(undefined, 'en-GB')).toEqual(['en-US'])
    expect(resolveInitialLanguages(undefined, 'pt-PT')).toEqual(['pt-BR'])
    expect(resolveInitialLanguages(undefined, 'es-MX')).toEqual(['es'])
    expect(resolveInitialLanguages(undefined, 'ja-JP')).toEqual(['pt-BR'])
  })

  it('resolves initial interests and counts only visible canonical topics', () => {
    expect(resolveInitialInterests(undefined)).toEqual(CANONICAL_TOPICS.map((t) => t.id))
    expect(resolveInitialInterests(['tecnologia', 'economia'])).toEqual(['tecnologia', 'economia'])
    expect(countVisibleInterests(['tecnologia', 'economia', 'geral', 'tecnologia'])).toBe(2)
  })

  it('toggles languages while preserving at least 1 language and syncing curated sources', () => {
    const kept = toggleLanguageWithSources({
      code: 'pt-BR',
      languages: ['pt-BR'],
      followedSources: ['g1-geral'],
      curatedSources
    })
    expect(kept.languages).toEqual(['pt-BR'])
    expect(kept.followedSources).toEqual(['g1-geral'])

    const added = toggleLanguageWithSources({
      code: 'en-US',
      languages: ['pt-BR'],
      followedSources: ['g1-geral'],
      curatedSources
    })
    expect(added.languages).toEqual(['pt-BR', 'en-US'])
    expect(added.followedSources).toEqual(['g1-geral', 'the-verge'])

    const removed = toggleLanguageWithSources({
      code: 'en-US',
      languages: added.languages,
      followedSources: added.followedSources,
      curatedSources
    })
    expect(removed.languages).toEqual(['pt-BR'])
    expect(removed.followedSources).toEqual(['g1-geral'])
  })

  it('prevents deselecting the last visible canonical topic even when geral is present', () => {
    expect(toggleTopicSelection(['tecnologia', 'geral'], 'tecnologia')).toEqual([
      'tecnologia',
      'geral'
    ])
    expect(toggleTopicSelection(['tecnologia', 'economia', 'geral'], 'tecnologia')).toEqual([
      'economia',
      'geral'
    ])
    expect(toggleTopicSelection(['tecnologia'], 'economia')).toEqual(['tecnologia', 'economia'])
  })

  it('toggles all sources for a language group cleanly', () => {
    const selectedAll = toggleAllSourcesForLanguage(['g1-geral'], ['g1-geral', 'tecnoblog'])
    expect(selectedAll).toEqual(['g1-geral', 'tecnoblog'])

    const deselectedAll = toggleAllSourcesForLanguage(
      ['g1-geral', 'tecnoblog', 'the-verge'],
      ['g1-geral', 'tecnoblog']
    )
    expect(deselectedAll).toEqual(['the-verge'])
  })

  it('filters sources and cleans domains safely', () => {
    expect(filterSourcesByQuery(curatedSources, 'verge').map((s) => s.id)).toEqual(['the-verge'])
    expect(filterSourcesByQuery(curatedSources, 'globo').map((s) => s.id)).toEqual(['g1-geral'])
    expect(formatCleanDomain('https://www.g1.globo.com/')).toBe('g1.globo.com')
    expect(formatCleanDomain('http://tecnoblog.net/')).toBe('tecnoblog.net')
    expect(formatCleanDomain(undefined)).toBe('')
    expect(formatEditionDate('pt-BR', new Date('2026-12-14T12:00:00Z')).length).toBeGreaterThan(0)
    expect(formatEditionDate('invalid_locale_$$$')).toBe('')
    expect(AVAILABLE_LANGUAGES).toHaveLength(6)
  })

  it('builds completed profile with deduplicated custom sources and skip fallbacks', () => {
    const customExisting: FeedSource = {
      id: 'custom-1',
      title: 'Existing Custom',
      homepage: 'https://example.com',
      feed: 'https://example.com/rss',
      language: 'pt-BR',
      topics: ['geral'],
      isCustom: true
    }
    const customNew: FeedSource = {
      id: 'custom-2',
      title: 'New Custom',
      homepage: 'https://new.example.com',
      feed: 'https://new.example.com/rss',
      language: 'pt-BR',
      topics: ['tecnologia'],
      isCustom: true
    }

    const skipped = buildCompletedProfile({
      initialProfile: { ...DEFAULT_USER_PROFILE, customSources: [customExisting] },
      languages: [],
      interests: [],
      followedSources: [],
      mutedKeywords: ['spoilers'],
      tickerTypes: ['quotes'],
      addedCustomSources: [customExisting, customNew],
      curatedSources,
      isSkip: true
    })

    expect(skipped.onboardingCompleted).toBe(true)
    expect(skipped.languages).toEqual(['pt-BR'])
    expect(skipped.interests).toEqual(['tecnologia', 'economia', 'mundo', 'geral'])
    expect(skipped.followedSources).toEqual(['g1-geral', 'tecnoblog'])
    expect(skipped.mutedKeywords).toEqual(['spoilers'])
    expect(skipped.tickerTypes).toEqual(['quotes'])
    expect(skipped.customSources.map((s) => s.id)).toEqual(['custom-1', 'custom-2'])
  })
})
