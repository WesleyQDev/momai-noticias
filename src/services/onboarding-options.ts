// src/services/onboarding-options.ts
// Single source of truth for the language and topic choices shown by the
// onboarding flow and the settings view.
import type { CanonicalTopic } from './types'

export interface LanguageOption {
  code: string
  labelKey: string
}

export const AVAILABLE_LANGUAGES: LanguageOption[] = [
  { code: 'pt-BR', labelKey: 'languages.ptBR' },
  { code: 'en-US', labelKey: 'languages.enUS' },
  { code: 'es', labelKey: 'languages.es' },
  { code: 'fr', labelKey: 'languages.fr' },
  { code: 'de', labelKey: 'languages.de' },
  { code: 'it', labelKey: 'languages.it' }
]

export interface TopicOption {
  id: CanonicalTopic
  labelKey: string
}

export const CANONICAL_TOPICS: TopicOption[] = [
  { id: 'tecnologia', labelKey: 'topics.tecnologia' },
  { id: 'economia', labelKey: 'topics.economia' },
  { id: 'politica', labelKey: 'topics.politica' },
  { id: 'ciencia', labelKey: 'topics.ciencia' },
  { id: 'esportes', labelKey: 'topics.esportes' },
  { id: 'cultura', labelKey: 'topics.cultura' },
  { id: 'games', labelKey: 'topics.games' },
  { id: 'saude', labelKey: 'topics.saude' },
  { id: 'mundo', labelKey: 'topics.mundo' }
]

export interface NewsTypeOption {
  id: string
  labelKey: string
  descKey: string
}

export const TICKER_NEWS_TYPES: NewsTypeOption[] = [
  {
    id: 'quotes',
    labelKey: 'newsTypes.quotes',
    descKey: 'newsTypes.quotesDesc'
  },
  {
    id: 'polls',
    labelKey: 'newsTypes.polls',
    descKey: 'newsTypes.pollsDesc'
  },
  {
    id: 'urgent',
    labelKey: 'newsTypes.urgent',
    descKey: 'newsTypes.urgentDesc'
  },
  {
    id: 'headlines',
    labelKey: 'newsTypes.headlines',
    descKey: 'newsTypes.headlinesDesc'
  }
]

export const DEFAULT_TICKER_TYPES: string[] = TICKER_NEWS_TYPES.map((type) => type.id)
