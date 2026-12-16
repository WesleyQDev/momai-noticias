// src/hooks/usePreferencesDraft.ts
// Shared preferences draft state for onboarding and settings.
import { useMemo, useState } from 'react'
import type { CanonicalTopic, FeedSource, UserProfile } from '../services/types'
import { newsApi } from '../services/api'
import { translateErrorCode } from '../services/i18n'
import {
  appendUniqueMutedKeyword,
  createPreferencesDraft,
  filterSourcesByQuery,
  formatSelectionCount,
  mergeAvailableSources,
  removeMutedKeyword,
  toggleAllSourcesForLanguage,
  toggleLanguageWithSources,
  toggleTopicSelection,
  type PreferencesDraft,
  type TranslateFn
} from '../services/onboarding-state'

export interface CustomSourceMessage {
  text: string
  isError?: boolean
}

export interface UsePreferencesDraftOptions {
  profile: UserProfile
  curatedSources: FeedSource[]
  locale: string
  t: TranslateFn
}

export function usePreferencesDraft({
  profile,
  curatedSources,
  locale,
  t
}: UsePreferencesDraftOptions) {
  const [draft, setDraft] = useState<PreferencesDraft>(() =>
    createPreferencesDraft({ profile, curatedSources, locale })
  )
  const [sourceFilter, setSourceFilter] = useState('')
  const [newKeyword, setNewKeyword] = useState('')
  const [customUrl, setCustomUrl] = useState('')
  const [isAddingCustom, setIsAddingCustom] = useState(false)
  const [customMessage, setCustomMessage] = useState<CustomSourceMessage | null>(null)

  const allSources = useMemo(
    () => mergeAvailableSources(curatedSources, profile.customSources, draft.addedCustomSources),
    [curatedSources, profile.customSources, draft.addedCustomSources]
  )

  const filteredSources = useMemo(
    () => filterSourcesByQuery(allSources, sourceFilter),
    [allSources, sourceFilter]
  )

  const customSourceIds = useMemo(
    () =>
      new Set([
        ...(profile.customSources || []).map((source) => source.id),
        ...draft.addedCustomSources.map((source) => source.id)
      ]),
    [profile.customSources, draft.addedCustomSources]
  )

  const extraCustomSources = useMemo(
    () =>
      filteredSources.filter(
        (source) =>
          (source.isCustom || customSourceIds.has(source.id)) &&
          !draft.languages.includes(source.language)
      ),
    [filteredSources, customSourceIds, draft.languages]
  )

  const hasVisibleLanguageSources = useMemo(
    () =>
      draft.languages.some((langCode) =>
        filteredSources.some((source) => source.language === langCode)
      ),
    [filteredSources, draft.languages]
  )

  const toggleLanguage = (code: string) => {
    setDraft((prev) => {
      const next = toggleLanguageWithSources({
        code,
        languages: prev.languages,
        followedSources: prev.followedSources,
        curatedSources
      })
      return {
        ...prev,
        languages: next.languages,
        followedSources: next.followedSources
      }
    })
  }

  const toggleInterest = (topic: CanonicalTopic) => {
    setDraft((prev) => ({
      ...prev,
      interests: toggleTopicSelection(prev.interests, topic)
    }))
  }

  const toggleTickerType = (typeId: string) => {
    setDraft((prev) => ({
      ...prev,
      tickerTypes: prev.tickerTypes.includes(typeId)
        ? prev.tickerTypes.filter((id) => id !== typeId)
        : [...prev.tickerTypes, typeId]
    }))
  }

  const toggleFollowSource = (sourceId: string) => {
    setDraft((prev) => ({
      ...prev,
      followedSources: prev.followedSources.includes(sourceId)
        ? prev.followedSources.filter((id) => id !== sourceId)
        : [...prev.followedSources, sourceId],
      blockedSources: prev.blockedSources.filter((id) => id !== sourceId)
    }))
  }

  const toggleBlockSource = (sourceId: string) => {
    setDraft((prev) => ({
      ...prev,
      blockedSources: prev.blockedSources.includes(sourceId)
        ? prev.blockedSources.filter((id) => id !== sourceId)
        : [...prev.blockedSources, sourceId],
      followedSources: prev.followedSources.filter((id) => id !== sourceId)
    }))
  }

  const toggleAllSourcesInGroup = (groupIds: string[]) => {
    setDraft((prev) => ({
      ...prev,
      followedSources: toggleAllSourcesForLanguage(prev.followedSources, groupIds)
    }))
  }

  const handleAddKeyword = () => {
    const normalized = newKeyword.trim().toLowerCase()
    if (!normalized || draft.mutedKeywords.includes(normalized)) return
    setDraft((prev) => ({
      ...prev,
      mutedKeywords: appendUniqueMutedKeyword(prev.mutedKeywords, normalized)
    }))
    setNewKeyword('')
  }

  const handleRemoveKeyword = (keyword: string) => {
    setDraft((prev) => ({
      ...prev,
      mutedKeywords: removeMutedKeyword(prev.mutedKeywords, keyword)
    }))
  }

  const handleAddCustomSource = async () => {
    const trimmed = customUrl.trim()
    if (!trimmed || isAddingCustom) return
    setIsAddingCustom(true)
    setCustomMessage(null)
    try {
      const res = await newsApi.addCustomSource(trimmed)
      if (res.ok && res.source) {
        const added = res.source
        setCustomMessage({ text: t('onboarding.customSourceAdded') })
        setDraft((prev) => ({
          ...prev,
          followedSources: prev.followedSources.includes(added.id)
            ? prev.followedSources
            : [...prev.followedSources, added.id],
          blockedSources: prev.blockedSources.filter((id) => id !== added.id),
          addedCustomSources: prev.addedCustomSources.some((source) => source.id === added.id)
            ? prev.addedCustomSources
            : [...prev.addedCustomSources, added]
        }))
        setCustomUrl('')
      } else {
        setCustomMessage({ text: translateErrorCode(res.errorCode, t), isError: true })
      }
    } catch {
      setCustomMessage({ text: t('onboarding.customSourceError'), isError: true })
    } finally {
      setIsAddingCustom(false)
    }
  }

  return {
    draft,
    allSources,
    filteredSources,
    extraCustomSources,
    hasVisibleLanguageSources,
    sourceFilter,
    setSourceFilter,
    newKeyword,
    setNewKeyword,
    customUrl,
    setCustomUrl,
    isAddingCustom,
    customMessage,
    handleAddCustomSource,
    handleAddKeyword,
    handleRemoveKeyword,
    toggleLanguage,
    toggleInterest,
    toggleTickerType,
    toggleFollowSource,
    toggleBlockSource,
    toggleAllSourcesInGroup,
    formatCount: (count: number) => formatSelectionCount(count, t)
  }
}
