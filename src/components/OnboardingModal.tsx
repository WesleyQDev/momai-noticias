// src/components/OnboardingModal.tsx
import React, { useMemo, useState } from 'react'
import type { UserProfile, FeedSource } from '../services/types'
import { useExtensionLocale } from '../services/i18n'
import {
  AVAILABLE_LANGUAGES,
  CANONICAL_TOPICS,
  TICKER_NEWS_TYPES
} from '../services/onboarding-options'
import {
  buildCompletedProfile,
  countVisibleInterests,
  formatEditionDate
} from '../services/onboarding-state'
import { usePreferencesDraft } from '../hooks/usePreferencesDraft'
import { LanguageFlag, PlusIcon, SearchIcon } from './OnboardingIcons'
import {
  FIELD_INPUT_CLASS,
  FOCUS_RING_CLASS,
  LanguageToggle,
  MutedKeywordPill,
  NewsTypeToggle,
  SEARCH_INPUT_CLASS,
  SourceRow,
  TopicToggle
} from './PreferenceControls'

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

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  initialProfile,
  curatedSources,
  onComplete,
  initialStep = 1
}) => {
  const { t, locale } = useExtensionLocale()
  const [step, setStep] = useState<1 | 2 | 3>(initialStep)

  const {
    draft,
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
    toggleAllSourcesInGroup,
    formatCount
  } = usePreferencesDraft({
    profile: initialProfile,
    curatedSources,
    locale,
    t
  })

  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const editionDate = useMemo(() => formatEditionDate(locale), [locale])

  const handleFinish = async (isSkip = false) => {
    if (isSubmitting) return
    setIsSubmitting(true)
    setSubmitError(null)
    try {
      const result = await onComplete(
        buildCompletedProfile({
          initialProfile,
          languages: draft.languages,
          interests: draft.interests,
          followedSources: draft.followedSources,
          mutedKeywords: draft.mutedKeywords,
          tickerTypes: draft.tickerTypes,
          addedCustomSources: draft.addedCustomSources,
          curatedSources,
          isSkip
        })
      )
      if (result === false) {
        setSubmitError(t('app.errorLoading'))
      }
    } catch {
      setSubmitError(t('app.errorLoading'))
    } finally {
      setIsSubmitting(false)
    }
  }
  }

  const visibleInterestCount = countVisibleInterests(draft.interests)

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
                      {draft.followedSources.length}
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
                    {formatCount(draft.languages.length)}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3">
                  {AVAILABLE_LANGUAGES.map((lang) => (
                    <LanguageToggle
                      key={lang.code}
                      code={lang.code}
                      label={t(lang.labelKey)}
                      selected={draft.languages.includes(lang.code)}
                      onToggle={() => toggleLanguage(lang.code)}
                    />
                  ))}
                </div>
              </section>

              <section className="mt-6 border-t border-border/60 pt-6">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-text">
                    {t('onboarding.topicsSection')}
                  </h2>
                  <span className="text-xs tabular-nums text-text-muted">
                    {formatCount(visibleInterestCount)}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  {CANONICAL_TOPICS.map((topic) => (
                    <TopicToggle
                      key={topic.id}
                      topic={topic.id}
                      label={t(topic.labelKey)}
                      selected={draft.interests.includes(topic.id)}
                      onToggle={() => toggleInterest(topic.id)}
                    />
                  ))}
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
                    className={`flex-1 ${FIELD_INPUT_CLASS}`}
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
                  <span
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted"
                    aria-hidden="true"
                  >
                    <SearchIcon className="h-3.5 w-3.5" />
                  </span>
                  <input
                    type="text"
                    value={sourceFilter}
                    onChange={(event) => setSourceFilter(event.target.value)}
                    placeholder={t('onboarding.filterSources')}
                    aria-label={t('onboarding.filterSources')}
                    className={SEARCH_INPUT_CLASS}
                  />
                </div>
              </div>

              {customMessage && (
                <p
                  role={customMessage.isError ? 'alert' : 'status'}
                  className={`mt-2 text-xs ${
                    customMessage.isError ? 'font-medium text-error' : 'text-success'
                  }`}
                >
                  {customMessage.text}
                </p>
              )}

              <div className="mt-5 space-y-5">
                {draft.languages.map((langCode) => {
                  const langInfo = AVAILABLE_LANGUAGES.find((lang) => lang.code === langCode)
                  const langSources = filteredSources.filter(
                    (source) => source.language === langCode
                  )
                  if (langSources.length === 0) return null

                  const langSourceIds = langSources.map((source) => source.id)
                  const followedCount = langSources.filter((source) =>
                    draft.followedSources.includes(source.id)
                  ).length
                  const allSelected = followedCount === langSources.length

                  return (
                    <section key={langCode} aria-labelledby={`onboarding-lang-${langCode}`}>
                      <div className="mb-2.5 flex items-center justify-between gap-3 border-b border-border/60 pb-2">
                        <span className="flex items-center gap-2 text-xs font-semibold text-text">
                          <LanguageFlag code={langCode} />
                          <span id={`onboarding-lang-${langCode}`}>
                            {langInfo ? t(langInfo.labelKey) : langCode}
                          </span>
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
                            onClick={() => toggleAllSourcesInGroup(langSourceIds)}
                            className={`rounded-md text-xs font-medium text-accent transition-opacity hover:opacity-80 ${FOCUS_RING_CLASS}`}
                          >
                            {allSelected
                              ? t('onboarding.deselectAll')
                              : t('onboarding.selectAll')}
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {langSources.map((source) => (
                          <SourceRow
                            key={source.id}
                            source={source}
                            followed={draft.followedSources.includes(source.id)}
                            onToggleFollow={() => toggleFollowSource(source.id)}
                          />
                        ))}
                      </div>
                    </section>
                  )
                })}

                {extraCustomSources.length > 0 && (
                  <section aria-labelledby="onboarding-custom-sources">
                    <div className="mb-2.5 flex items-center justify-between gap-3 border-b border-border/60 pb-2">
                      <span
                        id="onboarding-custom-sources"
                        className="text-xs font-semibold text-text"
                      >
                        {t('onboarding.customSourcesSection')}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          toggleAllSourcesInGroup(
                            extraCustomSources.map((source) => source.id)
                          )
                        }
                        className={`rounded-md text-xs font-medium text-accent transition-opacity hover:opacity-80 ${FOCUS_RING_CLASS}`}
                      >
                        {extraCustomSources.every((source) =>
                          draft.followedSources.includes(source.id)
                        )
                          ? t('onboarding.deselectAll')
                          : t('onboarding.selectAll')}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {extraCustomSources.map((source) => (
                        <SourceRow
                          key={source.id}
                          source={source}
                          followed={draft.followedSources.includes(source.id)}
                          onToggleFollow={() => toggleFollowSource(source.id)}
                        />
                      ))}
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
                    {formatCount(draft.tickerTypes.length)}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {TICKER_NEWS_TYPES.map((typeOption) => (
                    <NewsTypeToggle
                      key={typeOption.id}
                      typeId={typeOption.id}
                      label={t(typeOption.labelKey)}
                      description={t(typeOption.descKey)}
                      selected={draft.tickerTypes.includes(typeOption.id)}
                      onToggle={() => toggleTickerType(typeOption.id)}
                    />
                  ))}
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
                    className={`flex-1 ${FIELD_INPUT_CLASS}`}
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
                  {draft.mutedKeywords.length === 0 ? (
                    <p className="text-xs text-text-muted">{t('onboarding.emptyMuted')}</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {draft.mutedKeywords.map((kw) => (
                        <MutedKeywordPill
                          key={kw}
                          keyword={kw}
                          removeLabel={t('onboarding.removeKeyword')}
                          onRemove={() => handleRemoveKeyword(kw)}
                        />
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
