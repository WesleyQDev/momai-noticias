import { describe, expect, it } from 'vitest'
import {
  clampRetentionDays,
  mergeCustomSources,
  resolveUserProfile,
  sanitizeProfileUpdates
} from '../src/services/profile'
import type { FeedSource } from '../src/services/types'

const curated: FeedSource[] = [
  { id: 'br-1', title: 'BR 1', homepage: 'https://br1.example', feed: 'https://br1.example/feed', language: 'pt-BR', topics: ['geral'] },
  { id: 'br-2', title: 'BR 2', homepage: 'https://br2.example', feed: 'https://br2.example/feed', language: 'pt-BR', topics: ['geral'] },
  { id: 'us-1', title: 'US 1', homepage: 'https://us1.example', feed: 'https://us1.example/feed', language: 'en-US', topics: ['geral'] }
]

describe('resolveUserProfile', () => {
  it('backfills followed sources for a brand new profile', () => {
    const profile = resolveUserProfile(null, curated)
    expect(profile.languages).toEqual(['pt-BR'])
    expect(profile.followedSources).toEqual(['br-1', 'br-2'])
  })

  it('backfills an empty list while onboarding is not complete', () => {
    const profile = resolveUserProfile(
      { onboardingCompleted: false, languages: ['pt-BR'], followedSources: [] },
      curated
    )
    expect(profile.followedSources).toEqual(['br-1', 'br-2'])
  })

  it('preserves an explicitly empty list after onboarding', () => {
    const profile = resolveUserProfile(
      { onboardingCompleted: true, languages: ['pt-BR'], followedSources: [] },
      curated
    )
    expect(profile.followedSources).toEqual([])
  })

  it('backfills a missing followedSources key even after onboarding', () => {
    const profile = resolveUserProfile(
      { onboardingCompleted: true, languages: ['en-US'] } as any,
      curated
    )
    expect(profile.followedSources).toEqual(['us-1'])
  })

  it('coerces corrupt stored types, clamps ranges and drops unsafe custom sources', () => {
    const profile = resolveUserProfile(
      {
        onboardingCompleted: 'yes',
        languages: 'pt-BR',
        interests: 'tecnologia',
        followedSources: ['br-1', 123, '  ', 'br-1'],
        blockedSources: 'br-2',
        mutedKeywords: 'fofoca',
        affinityBySource: { boa: 4, nan: Number.NaN, texto: '3' as any },
        affinityByTopic: ['tecnologia'] as any,
        retentionDays: 999,
        autoSyncIntervalMinutes: -10,
        tickerTypes: 'quotes',
        customSources: [
          {
            id: 'safe',
            title: 'Seguro',
            homepage: 'https://safe.example',
            feed: 'https://safe.example/feed',
            language: 'pt-BR',
            topics: ['geral']
          },
          {
            id: 'private',
            title: 'Privado',
            homepage: 'http://example.com',
            feed: 'http://127.0.0.1/feed',
            language: 'pt-BR',
            topics: ['geral']
          },
          {
            id: 'scheme',
            title: 'JS',
            homepage: 'https://example.com',
            feed: 'javascript:alert(1)',
            language: 'pt-BR',
            topics: ['geral']
          }
        ]
      } as any,
      curated
    )

    expect(profile.onboardingCompleted).toBe(false)
    expect(profile.languages).toEqual(['pt-BR'])
    expect(Array.isArray(profile.interests)).toBe(true)
    expect(profile.blockedSources).toEqual([])
    expect(profile.mutedKeywords).toEqual([])
    expect(profile.followedSources).toEqual(['br-1'])
    expect(profile.affinityBySource).toEqual({ boa: 4 })
    expect(profile.affinityByTopic).toEqual({})
    expect(profile.retentionDays).toBe(30)
    expect(profile.autoSyncIntervalMinutes).toBe(1)
    expect(profile.tickerTypes).toEqual(['quotes', 'polls', 'urgent', 'headlines'])
    expect(profile.customSources.map((s) => s.id)).toEqual(['safe'])
  })

  it('clamps retention days into the 1-30 range', () => {
    expect(clampRetentionDays(0)).toBe(1)
    expect(clampRetentionDays(-5)).toBe(1)
    expect(clampRetentionDays(99)).toBe(30)
    expect(clampRetentionDays(7.6)).toBe(8)
    expect(clampRetentionDays(undefined)).toBe(3)
  })

  it('deduplicates customSources, followedSources, and tickerTypes', () => {
    const customSample: FeedSource = {
      id: 'custom-dup',
      title: 'Dup',
      homepage: 'https://dup.example',
      feed: 'https://dup.example/feed',
      language: 'pt-BR',
      topics: ['geral']
    }
    const profile = resolveUserProfile(
      {
        onboardingCompleted: true,
        languages: ['pt-BR'],
        followedSources: ['br-1', 'br-1', 'custom-dup'],
        blockedSources: ['br-2', 'br-2'],
        customSources: [customSample, { ...customSample }],
        tickerTypes: ['quotes', 'quotes', 'polls']
      },
      curated
    )
    expect(profile.followedSources).toEqual(['br-1', 'custom-dup'])
    expect(profile.blockedSources).toEqual(['br-2'])
    expect(profile.customSources?.length).toBe(1)
    expect(profile.tickerTypes).toEqual(['quotes', 'polls'])
  })
})

describe('sanitizeProfileUpdates', () => {
  it('rejects unknown fields and wrong top-level types', () => {
    expect(sanitizeProfileUpdates({ role: 'admin' }).ok).toBe(false)
    expect(sanitizeProfileUpdates({ blockedSources: 'br-1' }).ok).toBe(false)
    expect(sanitizeProfileUpdates({ mutedKeywords: 'fofoca' }).ok).toBe(false)
    expect(sanitizeProfileUpdates({ retentionDays: '7' }).ok).toBe(false)
    expect(sanitizeProfileUpdates(null).ok).toBe(false)
  })

  it('trims/dedupes arrays, clamps ranges and filters unknown topics/ticker types', () => {
    const result = sanitizeProfileUpdates({
      version: 99,
      languages: ['pt-BR', ' pt-BR ', ''],
      interests: ['tecnologia', 'inexistente', 'tecnologia'],
      followedSources: ['br-1', 'br-1', '  '],
      mutedKeywords: ['', '  eleição  ', 'eleição'],
      retentionDays: 100,
      autoSyncIntervalMinutes: 0,
      tickerTypes: ['quotes', 'quotes', 'bogus']
    })
    expect(result.ok).toBe(true)
    expect(result.updates).toEqual({
      languages: ['pt-BR'],
      interests: ['tecnologia'],
      followedSources: ['br-1'],
      mutedKeywords: ['eleição'],
      retentionDays: 30,
      autoSyncIntervalMinutes: 1,
      tickerTypes: ['quotes']
    })
    expect(result.updates).not.toHaveProperty('version')
  })

  it('rejects unsafe custom source URLs and accepts safe ones', () => {
    const unsafe = sanitizeProfileUpdates({
      customSources: [
        {
          id: 'bad',
          title: 'Bad',
          homepage: 'https://example.com',
          feed: 'http://localhost/feed',
          language: 'pt-BR',
          topics: ['geral']
        }
      ]
    })
    expect(unsafe.ok).toBe(false)

    const safe = sanitizeProfileUpdates({
      customSources: [
        {
          id: 'good',
          title: 'Good',
          homepage: 'https://example.com',
          feed: 'https://example.com/feed',
          language: 'pt-BR',
          topics: ['geral']
        }
      ]
    })
    expect(safe.ok).toBe(true)
    expect(safe.updates?.customSources?.[0].id).toBe('good')
  })
})

describe('mergeCustomSources', () => {
  const source = (id: string): FeedSource => ({
    id,
    title: id,
    homepage: `https://${id}.example`,
    feed: `https://${id}.example/feed`,
    language: 'pt-BR',
    topics: ['geral'],
    isCustom: true,
    enabled: true
  })

  it('keeps stored entries that are absent from a stale update', () => {
    const merged = mergeCustomSources([source('a'), source('b')], [source('a')])
    expect(merged.map((s) => s.id).sort()).toEqual(['a', 'b'])
  })

  it('applies changes for the same id and adds new ids', () => {
    const renamed = { ...source('a'), title: 'Renomeada' }
    const merged = mergeCustomSources([source('a')], [renamed, source('c')])
    expect(merged.find((s) => s.id === 'a')?.title).toBe('Renomeada')
    expect(merged.some((s) => s.id === 'c')).toBe(true)
  })

  it('returns the stored list when the update has no sources array', () => {
    expect(mergeCustomSources([source('a')], undefined).map((s) => s.id)).toEqual(['a'])
  })
})
