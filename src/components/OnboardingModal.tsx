// src/components/OnboardingModal.tsx
import React, { useMemo, useState } from 'react'
import type { UserProfile, CanonicalTopic, FeedSource } from '../services/types'
import { useExtensionLocale, translateErrorCode } from '../services/i18n'
import { newsApi } from '../services/api'
import {
  AVAILABLE_LANGUAGES,
  CANONICAL_TOPICS,
  TICKER_NEWS_TYPES
} from '../services/onboarding-options'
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
} from '../services/onboarding-state'
import {
  CheckIcon,
  CloseIcon,
  LanguageFlag,
  NewsTypeIcon,
  PlusIcon,
  SearchIcon,
  TopicIcon
} from './OnboardingIcons'

interface OnboardingModalProps {
  initialProfile: UserProfile
  curatedSources: FeedSource[]
  onComplete: (profile: UserProfile) => void | Promise<boolean | void>
  onClose?: () => void
  initialStep?: 1 | 2 | 3
}

const STAGES = [
  { id: 1 as const, labelKey: 'onboarding.tabPreferences' },
  { id: 2 as const, labelKey: 'onboarding.tabSources' },
  { id: 3 as const, labelKey: 'onboarding.tabDisplay' }
]

const FOCUS_RING_CLASS =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-offset-2 focus-visible:ring-offset-bg'

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  initialProfile,
  curatedSources,
  onComplete,
  initialStep = 1
}) => {
  const { t, locale } = useExtensionLocale()
  const [step, setStep] = useState<1 | 2 | 3>(initialStep)

  const [languages, setLanguages] = useState<string[]>(() =>
    resolveInitialLanguages(initialProfile.languages, locale)
  )

  const [interests, setInterests] = useState<CanonicalTopic[]>(() =>
    resolveInitialInterests(initialProfile.interests)
  )

  const [tickerTypes, setTickerTypes] = useState<string[]>(() => {
    if (initialProfile.tickerTypes && initialProfile.tickerTypes.length > 0) {
      return initialProfile.tickerTypes
    }
    return ['quotes', 'polls', 'urgent', 'headlines']
  })

  const [followedSources, setFollowedSources] = useState<string[]>(() => {
    if (initialProfile.followedSources && initialProfile.followedSources.length > 0) {
      return initialProfile.followedSources
    }
    const initialLangs = resolveInitialLanguages(initialProfile.languages, locale)
    return curatedSources
      .filter((source) => initialLangs.includes(source.language))
      .map((source) => source.id)
  })

  const [mutedKeywords, setMutedKeywords] = useState<string[]>(
    () => initialProfile.mutedKeywords || []
  )
  const [newKeyword, setNewKeyword] = useState('')
  const [sourceFilter, setSourceFilter] = useState('')
  const [customUrl, setCustomUrl] = useState('')
  const [isAddingCustom, setIsAddingCustom] = useState(false)
  const [customMessage, setCustomMessage] = useState<{ text: string; isError?: boolean } | null>(
    null
  )
  const [addedCustomSources, setAddedCustomSources] = useState<FeedSource[]>([])
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const editionDate = useMemo(() => formatEditionDate(locale), [locale])

  const allSources = useMemo(() => {
    const combined = [
      ...curatedSources,
      ...(initialProfile.customSources || []),
      ...addedCustomSources
    ]
    const seen = new Set<string>()
    const unique: FeedSource[] = []
    for (const source of combined) {
      if (source && source.id && !seen.has(source.id)) {
        seen.add(source.id)
        unique.push(source)
      }
    }
    return unique
  }, [curatedSources, initialProfile.customSources, addedCustomSources])

  const filteredSources = useMemo(
    () => filterSourcesByQuery(allSources, sourceFilter),
    [allSources, sourceFilter]
  )

  const customSourceIds = useMemo(
    () =>
      new Set([
        ...(initialProfile.customSources || []).map((source) => source.id),
        ...addedCustomSources.map((source) => source.id)
      ]),
    [initialProfile.customSources, addedCustomSources]
  )

  const extraCustomSources = useMemo(
    () =>
      filteredSources.filter(
        (source) =>
          (source.isCustom || customSourceIds.has(source.id)) &&
          !languages.includes(source.language)
      ),
    [filteredSources, customSourceIds, languages]
  )

  const hasVisibleLanguageSources = useMemo(
    () =>
      languages.some((langCode) =>
        filteredSources.some((source) => source.language === langCode)
      ),
    [filteredSources, languages]
  )

  const toggleLanguage = (code: string) => {
    const next = toggleLanguageWithSources({
      code,
      languages,
      followedSources,
      curatedSources
    })
    setLanguages(next.languages)
    setFollowedSources(next.followedSources)
  }

  const toggleInterest = (topic: CanonicalTopic) => {
    setInterests((prev) => toggleTopicSelection(prev, topic))
  }

  const toggleTickerType = (typeId: string) => {
    setTickerTypes((prev) =>
      prev.includes(typeId) ? prev.filter((id) => id !== typeId) : [...prev, typeId]
    )
  }

  const toggleFollowSource = (sourceId: string) => {
    setFollowedSources((prev) =>
      prev.includes(sourceId) ? prev.filter((id) => id !== sourceId) : [...prev, sourceId]
    )
  }

  const handleToggleAllInGroup = (groupIds: string[]) => {
    setFollowedSources((prev) => toggleAllSourcesForLanguage(prev, groupIds))
  }

  const handleAddKeyword = () => {
    const trimmed = newKeyword.trim().toLowerCase()
    if (trimmed && !mutedKeywords.includes(trimmed)) {
      setMutedKeywords((prev) => [...prev, trimmed])
      setNewKeyword('')
    }
  }

  const handleRemoveKeyword = (kw: string) => {
    setMutedKeywords((prev) => prev.filter((item) => item !== kw))
  }

  const handleAddCustomSource = async () => {
    if (!customUrl.trim()) return
    setIsAddingCustom(true)
    setCustomMessage(null)
    try {
      const res = await newsApi.addCustomSource(customUrl.trim())
      if (res.ok && res.source) {
        const added = res.source
        setCustomMessage({ text: t('onboarding.customSourceAdded') })
        setFollowedSources((prev) => (prev.includes(added.id) ? prev : [...prev, added.id]))
        setAddedCustomSources((prev) =>
          prev.some((source) => source.id === added.id) ? prev : [...prev, added]
        )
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

  const handleFinish = async (isSkip = false) => {
    if (isSubmitting) return
    setIsSubmitting(true)
    setSubmitError(null)
    try {
      const result = await onComplete(
        buildCompletedProfile({
          initialProfile,
          languages,
          interests,
          followedSources,
          mutedKeywords,
          tickerTypes,
          addedCustomSources,
          curatedSources,
          isSkip
        })
      )
      if (result === false) {
        setSubmitError(t('app.errorLoading'))
      }
      setIsSubmitting(false)
    } catch {
      setSubmitError(t('app.errorLoading'))
      setIsSubmitting(false)
    }
  }

  const visibleInterestCount = countVisibleInterests(interests)
  const formatSelectedCount = (count: number) =>
    count === 1 ? t('onboarding.selectedCountOne') : t('onboarding.selectedCount', { count })

  const renderCheckCircle = (isSelected: boolean) => (
    <span
      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition-colors ${
        isSelected
          ? 'bg-accent text-bg'
          : 'border border-border/70 text-transparent group-hover:border-border'
      }`}
    >
      <CheckIcon className="h-3 w-3" />
    </span>
  )

  const renderSourceRow = (source: FeedSource) => {
    const isFollowed = followedSources.includes(source.id)
    const domain = formatCleanDomain(source.homepage)
    const monogram = source.title.trim().charAt(0).toUpperCase() || 'N'

    return (
      <button
        key={source.id}
        type="button"
        onClick={() => toggleFollowSource(source.id)}
        aria-pressed={isFollowed}
        className={`group flex w-full items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors ${FOCUS_RING_CLASS} ${
          isFollowed
            ? 'border-accent/50 bg-accent/10'
            : 'border-border/70 bg-card/60 hover:border-border hover:bg-card'
        }`}
      >
        <span
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold transition-colors ${
            isFollowed
              ? 'bg-accent/15 text-accent'
              : 'bg-sidebar text-text-muted group-hover:text-text'
          }`}
          aria-hidden="true"
        >
          {monogram}
        </span>

        <span className="min-w-0 flex-1">
          <span
            className={`block truncate text-xs transition-colors ${
              isFollowed
                ? 'font-semibold text-text'
                : 'font-medium text-text-muted group-hover:text-text'
            }`}
          >
            {source.title}
          </span>
          {domain && (
            <span className="block truncate text-[11px] text-text-muted">{domain}</span>
          )}
        </span>

        {renderCheckCircle(isFollowed)}
      </button>
    )
  }

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-bg font-sans text-text">
      <header className="shrink-0 border-b border-border/60 bg-bg">
        <div className="mx-auto w-full max-w-2xl px-6">
          <div className="flex h-14 items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex shrink-0 items-baseline gap-1.5">
                <span className="text-lg font-extrabold tracking-tight text-text">MomAI</span>
                <span className="text-lg font-extrabold tracking-tight text-accent">
                  {t('app.title')}
                </span>
              </div>
              {editionDate && (
                <>
                  <span className="hidden h-3.5 w-px bg-border/60 sm:block" aria-hidden="true" />
                  <span className="hidden truncate text-xs capitalize text-text-muted sm:block">
                    {editionDate}
                  </span>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => void handleFinish(true)}
              disabled={isSubmitting}
              className={`shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-medium text-text-muted transition-colors hover:bg-input/50 hover:text-text disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS_RING_CLASS}`}
            >
              {isSubmitting ? '...' : t('onboarding.skip')}
            </button>
          </div>

          <nav
            className="flex items-center gap-6 overflow-x-auto"
            aria-label={t('onboarding.title')}
          >
            {STAGES.map((stage) => {
              const isActive = stage.id === step
              return (
                <button
                  key={stage.id}
                  type="button"
                  onClick={() => setStep(stage.id)}
                  aria-current={isActive ? 'step' : undefined}
                  className={`relative flex shrink-0 items-center gap-1.5 whitespace-nowrap py-3 text-xs transition-colors ${FOCUS_RING_CLASS} ${
                    isActive
                      ? 'font-semibold text-text'
                      : 'font-medium text-text-muted hover:text-text'
                  }`}
                >
                  <span>{t(stage.labelKey)}</span>
                  {stage.id === 2 && (
                    <span className="rounded-full bg-sidebar px-2 py-0.5 text-[11px] font-medium tabular-nums text-text-muted">
                      {followedSources.length}
                    </span>
                  )}
                  {isActive && (
                    <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-accent" />
                  )}
                </button>
              )
            })}
          </nav>
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-2xl px-6 py-6 sm:py-8">
          {step === 1 && (
            <div>
              <header>
                <h1 className="text-xl font-bold leading-tight tracking-tight text-text">
                  {t('onboarding.stage1Title')}
                </h1>
                <p className="mt-1.5 text-sm leading-relaxed text-text-muted">
                  {t('onboarding.stage1Desc')}
                </p>
              </header>

              <section className="mt-6">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-text">
                    {t('onboarding.languagesSection')}
                  </h2>
                  <span className="text-xs tabular-nums text-text-muted">
                    {formatSelectedCount(languages.length)}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3">
                  {AVAILABLE_LANGUAGES.map((lang) => {
                    const isSelected = languages.includes(lang.code)
                    return (
                      <button
                        key={lang.code}
                        type="button"
                        onClick={() => toggleLanguage(lang.code)}
                        aria-pressed={isSelected}
                        className={`group flex items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 text-left transition-colors ${FOCUS_RING_CLASS} ${
                          isSelected
                            ? 'border-accent/50 bg-accent/10 text-text'
                            : 'border-border/70 bg-card/60 text-text-muted hover:border-border hover:bg-card hover:text-text'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <LanguageFlag code={lang.code} />
                          <span
                            className={`truncate text-xs ${
                              isSelected ? 'font-semibold text-text' : 'font-medium'
                            }`}
                          >
                            {t(lang.labelKey)}
                          </span>
                        </span>
                        {renderCheckCircle(isSelected)}
                      </button>
                    )
                  })}
                </div>
              </section>

              <section className="mt-6 border-t border-border/60 pt-6">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-text">
                    {t('onboarding.topicsSection')}
                  </h2>
                  <span className="text-xs tabular-nums text-text-muted">
                    {formatSelectedCount(visibleInterestCount)}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  {CANONICAL_TOPICS.map((topic) => {
                    const isSelected = interests.includes(topic.id)
                    return (
                      <button
                        key={topic.id}
                        type="button"
                        onClick={() => toggleInterest(topic.id)}
                        aria-pressed={isSelected}
                        className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs transition-colors ${FOCUS_RING_CLASS} ${
                          isSelected
                            ? 'border-accent/50 bg-accent/10 font-semibold text-text'
                            : 'border-border/70 bg-card/60 font-medium text-text-muted hover:border-border hover:bg-card hover:text-text'
                        }`}
                      >
                        <span className={isSelected ? 'text-accent' : 'text-text-muted'}>
                          <TopicIcon topic={topic.id} />
                        </span>
                        <span>{t(topic.labelKey)}</span>
                        {isSelected && <CheckIcon className="h-3 w-3 text-accent" />}
                      </button>
                    )
                  })}
                </div>
              </section>
            </div>
          )}

          {step === 2 && (
            <div>
              <header>
                <h1 className="text-xl font-bold leading-tight tracking-tight text-text">
                  {t('onboarding.step4Title')}
                </h1>
                <p className="mt-1.5 text-sm leading-relaxed text-text-muted">
                  {t('onboarding.step4Desc')}
                </p>
              </header>

              <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
                <div className="flex flex-1 gap-2">
                  <input
                    type="text"
                    value={customUrl}
                    onChange={(event) => setCustomUrl(event.target.value)}
                    placeholder={t('onboarding.addSourcePlaceholder')}
                    aria-label={t('onboarding.addSourcePlaceholder')}
                    className="min-w-0 flex-1 rounded-lg border border-border/70 bg-input px-3 py-2 text-xs text-text placeholder:text-text-muted focus:border-accent focus:outline-none"
                    onKeyDown={(event) => event.key === 'Enter' && handleAddCustomSource()}
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomSource}
                    disabled={isAddingCustom || !customUrl.trim()}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-xs font-semibold text-bg transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS_RING_CLASS}`}
                  >
                    <PlusIcon className="h-3.5 w-3.5" />
                    <span>{isAddingCustom ? '...' : t('onboarding.addSourceBtn')}</span>
                  </button>
                </div>

                <div className="relative flex-1 sm:max-w-xs">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted">
                    <SearchIcon className="h-3.5 w-3.5" />
                  </span>
                  <input
                    type="text"
                    value={sourceFilter}
                    onChange={(event) => setSourceFilter(event.target.value)}
                    placeholder={t('onboarding.filterSources')}
                    aria-label={t('onboarding.filterSources')}
                    className="w-full rounded-lg border border-border/70 bg-input py-2 pl-9 pr-3 text-xs text-text placeholder:text-text-muted focus:border-accent focus:outline-none"
                  />
                </div>
              </div>

              {customMessage && (
                <p
                  className={`mt-2 text-xs ${
                    customMessage.isError ? 'font-medium text-error' : 'text-success'
                  }`}
                >
                  {customMessage.text}
                </p>
              )}

              <div className="mt-5 space-y-5">
                {languages.map((langCode) => {
                  const langInfo = AVAILABLE_LANGUAGES.find((lang) => lang.code === langCode)
                  const langSources = filteredSources.filter(
                    (source) => source.language === langCode
                  )
                  if (langSources.length === 0) return null

                  const langSourceIds = langSources.map((source) => source.id)
                  const followedCount = langSources.filter((source) =>
                    followedSources.includes(source.id)
                  ).length
                  const allSelected = followedCount === langSources.length

                  return (
                    <section key={langCode}>
                      <div className="mb-2.5 flex items-center justify-between gap-3 border-b border-border/60 pb-2">
                        <span className="flex items-center gap-2 text-xs font-semibold text-text">
                          <LanguageFlag code={langCode} />
                          <span>{langInfo ? t(langInfo.labelKey) : langCode}</span>
                        </span>

                        <div className="flex shrink-0 items-center gap-3">
                          <span className="text-xs tabular-nums text-text-muted">
                            {t('onboarding.sourcesSelected', {
                              count: followedCount,
                              total: langSources.length
                            })}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleToggleAllInGroup(langSourceIds)}
                            className={`rounded-md text-xs font-medium text-accent transition-opacity hover:opacity-80 ${FOCUS_RING_CLASS}`}
                          >
                            {allSelected
                              ? t('onboarding.deselectAll')
                              : t('onboarding.selectAll')}
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {langSources.map(renderSourceRow)}
                      </div>
                    </section>
                  )
                })}

                {extraCustomSources.length > 0 && (
                  <section>
                    <div className="mb-2.5 flex items-center justify-between gap-3 border-b border-border/60 pb-2">
                      <span className="text-xs font-semibold text-text">
                        {t('onboarding.customSourcesSection')}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          handleToggleAllInGroup(extraCustomSources.map((source) => source.id))
                        }
                        className={`rounded-md text-xs font-medium text-accent transition-opacity hover:opacity-80 ${FOCUS_RING_CLASS}`}
                      >
                        {extraCustomSources.every((source) => followedSources.includes(source.id))
                          ? t('onboarding.deselectAll')
                          : t('onboarding.selectAll')}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {extraCustomSources.map(renderSourceRow)}
                    </div>
                  </section>
                )}

                {!hasVisibleLanguageSources && extraCustomSources.length === 0 && (
                  <p className="py-6 text-center text-xs text-text-muted">
                    {t('onboarding.noSourcesMatch')}
                  </p>
                )}
              </div>
            </div>
          )}

          {step === 3 && (
            <div>
              <header>
                <h1 className="text-xl font-bold leading-tight tracking-tight text-text">
                  {t('onboarding.stage3Title')}
                </h1>
                <p className="mt-1.5 text-sm leading-relaxed text-text-muted">
                  {t('onboarding.stage3Desc')}
                </p>
              </header>

              <section className="mt-6">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-text">
                    {t('onboarding.tickerSection')}
                  </h2>
                  <span className="text-xs tabular-nums text-text-muted">
                    {formatSelectedCount(tickerTypes.length)}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {TICKER_NEWS_TYPES.map((typeOption) => {
                    const isSelected = tickerTypes.includes(typeOption.id)
                    return (
                      <button
                        key={typeOption.id}
                        type="button"
                        onClick={() => toggleTickerType(typeOption.id)}
                        aria-pressed={isSelected}
                        className={`group flex items-start gap-3 rounded-xl border p-3.5 text-left transition-colors ${FOCUS_RING_CLASS} ${
                          isSelected
                            ? 'border-accent/50 bg-accent/10'
                            : 'border-border/70 bg-card/60 hover:border-border hover:bg-card'
                        }`}
                      >
                        <span
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
                            isSelected
                              ? 'bg-accent/15 text-accent'
                              : 'bg-sidebar text-text-muted group-hover:text-text'
                          }`}
                        >
                          <NewsTypeIcon typeId={typeOption.id} />
                        </span>

                        <span className="min-w-0 flex-1">
                          <span
                            className={`block text-xs font-semibold transition-colors ${
                              isSelected ? 'text-text' : 'text-text-muted group-hover:text-text'
                            }`}
                          >
                            {t(typeOption.labelKey)}
                          </span>
                          <span className="mt-1 block text-xs leading-relaxed text-text-muted">
                            {t(typeOption.descKey)}
                          </span>
                        </span>

                        <span className="mt-0.5 shrink-0">{renderCheckCircle(isSelected)}</span>
                      </button>
                    )
                  })}
                </div>
              </section>

              <section className="mt-6 border-t border-border/60 pt-6">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-text">
                    {t('onboarding.mutedSection')}
                  </h2>
                  <span className="text-xs text-text-muted">{t('onboarding.optional')}</span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-text-muted">
                  {t('onboarding.step5Desc')}
                </p>

                <div className="mt-3 flex gap-2">
                  <input
                    type="text"
                    value={newKeyword}
                    onChange={(event) => setNewKeyword(event.target.value)}
                    placeholder={t('onboarding.mutedPlaceholder')}
                    aria-label={t('onboarding.mutedPlaceholder')}
                    className="min-w-0 flex-1 rounded-lg border border-border/70 bg-input px-3 py-2 text-xs text-text placeholder:text-text-muted focus:border-accent focus:outline-none"
                    onKeyDown={(event) => event.key === 'Enter' && handleAddKeyword()}
                  />
                  <button
                    type="button"
                    onClick={handleAddKeyword}
                    disabled={!newKeyword.trim()}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-xs font-semibold text-bg transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS_RING_CLASS}`}
                  >
                    <PlusIcon className="h-3.5 w-3.5" />
                    <span>{t('onboarding.addSourceBtn')}</span>
                  </button>
                </div>

                <div className="mt-3">
                  {mutedKeywords.length === 0 ? (
                    <p className="text-xs text-text-muted">{t('onboarding.emptyMuted')}</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {mutedKeywords.map((kw) => (
                        <span
                          key={kw}
                          className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-card/60 px-3 py-1 text-xs font-medium text-text"
                        >
                          <span>{kw}</span>
                          <button
                            type="button"
                            onClick={() => handleRemoveKeyword(kw)}
                            title={t('onboarding.removeKeyword')}
                            aria-label={`${t('onboarding.removeKeyword')}: ${kw}`}
                            className={`flex items-center justify-center rounded-full text-text-muted transition-colors hover:text-error ${FOCUS_RING_CLASS}`}
                          >
                            <CloseIcon className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            </div>
          )}
        </div>
      </main>

      {submitError && (
        <div className="shrink-0 border-t border-border/60 bg-bg px-6 pt-3">
          <p role="alert" className="mx-auto w-full max-w-2xl text-xs font-medium text-error">
            {submitError}
          </p>
        </div>
      )}

      <footer className="shrink-0 border-t border-border/60 bg-bg">
        <div className="mx-auto flex w-full max-w-2xl items-center justify-between gap-4 px-6 py-4">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => setStep((step - 1) as 1 | 2)}
              disabled={isSubmitting}
              className={`rounded-lg px-3 py-2 text-sm font-medium text-text-muted transition-colors hover:bg-input/50 hover:text-text disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS_RING_CLASS}`}
            >
              {t('onboarding.back')}
            </button>
          ) : (
            <p className="text-xs text-text-muted">{t('onboarding.changeLater')}</p>
          )}

          {step < STAGES.length ? (
            <button
              type="button"
              onClick={() => setStep((step + 1) as 2 | 3)}
              className={`shrink-0 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-bg transition-all hover:opacity-90 active:scale-95 ${FOCUS_RING_CLASS}`}
            >
              {t('onboarding.next')}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleFinish(false)}
              disabled={isSubmitting}
              className={`shrink-0 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-bg transition-all hover:opacity-90 active:scale-95 disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING_CLASS}`}
            >
              {isSubmitting ? '...' : t('onboarding.finish')}
            </button>
          )}
        </div>
      </footer>
    </div>
  )
}
