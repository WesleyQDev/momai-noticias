// src/components/SourcesSettingsModal.tsx
import React, { useState } from 'react'
import type { UserProfile, FeedSource } from '../services/types'
import { useExtensionLocale } from '../services/i18n'
import { THEME_CLASSES } from '../services/theme'
import { AVAILABLE_LANGUAGES, CANONICAL_TOPICS, TICKER_NEWS_TYPES } from '../services/onboarding-options'
import {
  buildSettingsProfileUpdates,
  countVisibleInterests
} from '../services/onboarding-state'
import { usePreferencesDraft } from '../hooks/usePreferencesDraft'
import {
  CloseIcon,
  LanguageFlag,
  PlusIcon,
  ResetIcon,
  SearchIcon,
  SettingsIcon
} from './OnboardingIcons'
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

interface SourcesSettingsModalProps {
  profile: UserProfile
  curatedSources: FeedSource[]
  onSave: (updated: Partial<UserProfile>) => void | Promise<boolean | void>
  onResetOnboarding: () => void
  onClose: () => void
}

const TABS = ['sources', 'topics', 'types', 'languages', 'muted'] as const
type SettingsTab = (typeof TABS)[number]

export const SourcesSettingsModal: React.FC<SourcesSettingsModalProps> = ({
  profile,
  curatedSources,
  onSave,
  onResetOnboarding,
  onClose
}) => {
  const { t, locale } = useExtensionLocale()
  const [activeTab, setActiveTab] = useState<SettingsTab>('sources')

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
    toggleBlockSource,
    toggleAllSourcesInGroup,
    formatCount
  } = usePreferencesDraft({
    profile,
    curatedSources,
    locale,
    t
  })
  const [isSaving, setIsSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const handleSaveAll = async () => {
    if (isSaving) return
    // Send only the fields this screen owns. The full profile (and its custom
    // sources) is merged on the server, so a snapshot older than a source just
    // added here cannot erase it.
    setIsSaving(true)
    setSaveError(null)
    try {
      const result = await onSave(buildSettingsProfileUpdates(draft))
      if (result === false) {
        setSaveError(t('app.errorLoading'))
        return
      }
      onClose()
    } catch {
      setSaveError(t('app.errorLoading'))
    } finally {
      setIsSaving(false)
    }
  }

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % TABS.length
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + TABS.length) % TABS.length
    else if (event.key === 'Home') nextIndex = 0
    else if (event.key === 'End') nextIndex = TABS.length - 1
    if (nextIndex === null) return
    event.preventDefault()
    setActiveTab(TABS[nextIndex])
    const tabs = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
    tabs?.[nextIndex]?.focus()
  }

  return (
    <div className="w-full h-full flex flex-col bg-bg text-text font-sans overflow-hidden">
      {/* Header */}
      <header className="px-6 py-4 border-b border-border flex items-center justify-between bg-card shrink-0">
        <div className="flex items-center gap-3">
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sidebar text-text-muted"
            aria-hidden="true"
          >
            <SettingsIcon className="h-4 w-4" />
          </span>
          <div>
            <h1 className="text-base font-bold text-text">{t('settings.title')}</h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onResetOnboarding}
            className={`flex items-center gap-1.5 text-xs text-text-muted hover:text-text px-3 py-1.5 rounded-lg bg-sidebar hover:bg-input border border-border font-medium transition-colors ${FOCUS_RING_CLASS}`}
            title={t('settings.redoSetup')}
            aria-label={t('settings.redoSetup')}
          >
            <ResetIcon className="h-3.5 w-3.5" />
            <span>{t('settings.redoSetup')}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className={`${THEME_CLASSES.buttonGhost} ${FOCUS_RING_CLASS}`}
            title={t('app.back')}
            aria-label={t('app.back')}
          >
            <CloseIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* Tab switcher */}
      <div
        role="tablist"
        aria-label={t('settings.title')}
        className="flex border-b border-border bg-sidebar/50 px-6 text-xs font-medium shrink-0 overflow-x-auto"
      >
        {TABS.map((tb, index) => {
          const isActive = activeTab === tb
          return (
            <button
              key={tb}
              id={`settings-tab-${tb}`}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls={`settings-panel-${tb}`}
              tabIndex={isActive ? 0 : -1}
              onClick={() => setActiveTab(tb)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={`py-3 px-5 border-b-2 font-semibold transition-colors ${FOCUS_RING_CLASS} ${
                isActive
                  ? 'border-text text-text'
                  : 'border-transparent text-text-muted hover:text-text'
              }`}
            >
              {t(`settings.tabs.${tb}`)}
            </button>
          )
        })}
      </div>

      {/* Content */}
      <main
        id={`settings-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`settings-tab-${activeTab}`}
        className="p-6 overflow-y-auto flex-1 text-xs w-full"
      >
        {/* Sources Tab */}
        {activeTab === 'sources' && (
          <div className="space-y-6">
            {/* Action Bar: Add Custom Source & Search */}
            <div className="flex flex-col sm:flex-row gap-3 max-w-4xl">
              <div className="flex gap-2 flex-1">
                <input
                  type="text"
                  value={customUrl}
                  onChange={(e) => setCustomUrl(e.target.value)}
                  placeholder={t('onboarding.addSourcePlaceholder')}
                  aria-label={t('onboarding.addSourcePlaceholder')}
                  className={`flex-1 ${FIELD_INPUT_CLASS}`}
                  onKeyDown={(e) => e.key === 'Enter' && handleAddCustomSource()}
                />
                <button
                  type="button"
                  onClick={handleAddCustomSource}
                  disabled={isAddingCustom || !customUrl.trim()}
                  className={`inline-flex shrink-0 items-center gap-1.5 bg-accent text-bg font-semibold px-4 py-2 rounded-lg text-xs transition-opacity hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed ${FOCUS_RING_CLASS}`}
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
                  onChange={(e) => setSourceFilter(e.target.value)}
                  placeholder={t('settings.filterSources')}
                  aria-label={t('settings.filterSources')}
                  className={SEARCH_INPUT_CLASS}
                />
              </div>
            </div>

            {customMessage && (
              <p
                role={customMessage.isError ? 'alert' : 'status'}
                className={`text-xs ${
                  customMessage.isError ? 'font-medium text-error' : 'text-success'
                }`}
              >
                {customMessage.text}
              </p>
            )}

            {/* Grouped by selected languages */}
            <div className="space-y-6">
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
                  <section key={langCode} aria-labelledby={`settings-lang-${langCode}`}>
                    <div className="mb-2.5 flex items-center justify-between gap-3 border-b border-border/60 pb-2">
                      <span className="flex items-center gap-2 text-xs font-semibold text-text">
                        <LanguageFlag code={langCode} />
                        <span id={`settings-lang-${langCode}`}>
                          {langInfo ? t(langInfo.labelKey) : langCode}
                        </span>
                      </span>
                      <div className="flex shrink-0 items-center gap-3">
                        <span className="text-xs tabular-nums text-text-muted">
                          {t('settings.sourcesFollowed', {
                            count: followedCount,
                            total: langSources.length
                          })}
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleAllSourcesInGroup(langSourceIds)}
                          className={`rounded-md text-xs font-medium text-accent transition-opacity hover:opacity-80 ${FOCUS_RING_CLASS}`}
                        >
                          {allSelected ? t('onboarding.deselectAll') : t('onboarding.selectAll')}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {langSources.map((source) => (
                        <SourceRow
                          key={source.id}
                          source={source}
                          followed={draft.followedSources.includes(source.id)}
                          blocked={draft.blockedSources.includes(source.id)}
                          onToggleFollow={() => toggleFollowSource(source.id)}
                          onToggleBlock={() => toggleBlockSource(source.id)}
                          blockLabel={t('settings.block')}
                          unblockLabel={t('settings.unblock')}
                        />
                      ))}
                    </div>
                  </section>
                )
              })}

              {extraCustomSources.length > 0 && (
                <section aria-labelledby="settings-custom-sources">
                  <div className="mb-2.5 flex items-center justify-between gap-3 border-b border-border/60 pb-2">
                    <span id="settings-custom-sources" className="text-xs font-semibold text-text">
                      {t('onboarding.customSourcesSection')}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        toggleAllSourcesInGroup(extraCustomSources.map((source) => source.id))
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
                        blocked={draft.blockedSources.includes(source.id)}
                        onToggleFollow={() => toggleFollowSource(source.id)}
                        onToggleBlock={() => toggleBlockSource(source.id)}
                        blockLabel={t('settings.block')}
                        unblockLabel={t('settings.unblock')}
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

        {/* Topics Tab */}
        {activeTab === 'topics' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-text">
                {t('onboarding.topicsSection')}
              </h2>
              <span className="text-xs tabular-nums text-text-muted">
                {formatCount(countVisibleInterests(draft.interests))}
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
          </div>
        )}

        {/* News Types Tab */}
        {activeTab === 'types' && (
          <div className="space-y-4 max-w-4xl">
            <p className="text-text-muted text-xs mb-3">{t('settings.typesDesc')}</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
          </div>
        )}

        {/* Languages Tab */}
        {activeTab === 'languages' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-text">
                {t('onboarding.languagesSection')}
              </h2>
              <span className="text-xs tabular-nums text-text-muted">
                {formatCount(draft.languages.length)}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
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
          </div>
        )}

        {/* Muted Tab */}
        {activeTab === 'muted' && (
          <div className="space-y-4 max-w-2xl">
            <div className="flex gap-2">
              <input
                type="text"
                value={newKeyword}
                onChange={(e) => setNewKeyword(e.target.value)}
                placeholder={t('onboarding.mutedPlaceholder')}
                aria-label={t('onboarding.mutedPlaceholder')}
                className={`flex-1 ${FIELD_INPUT_CLASS}`}
                onKeyDown={(e) => e.key === 'Enter' && handleAddKeyword()}
              />
              <button
                type="button"
                onClick={handleAddKeyword}
                disabled={!newKeyword.trim()}
                className={`inline-flex shrink-0 items-center gap-1.5 bg-accent text-bg font-semibold px-4 py-2 rounded-lg text-xs transition-opacity hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed ${FOCUS_RING_CLASS}`}
              >
                <PlusIcon className="h-3.5 w-3.5" />
                <span>{t('onboarding.addSourceBtn')}</span>
              </button>
            </div>

            <div className="flex flex-wrap gap-2 pt-2">
              {draft.mutedKeywords.length === 0 ? (
                <p className="text-text-muted italic text-xs">{t('settings.emptyMuted')}</p>
              ) : (
                draft.mutedKeywords.map((kw) => (
                  <MutedKeywordPill
                    key={kw}
                    keyword={kw}
                    removeLabel={t('onboarding.removeKeyword')}
                    onRemove={() => handleRemoveKeyword(kw)}
                  />
                ))
              )}
            </div>
          </div>
        )}
      </main>

      {saveError && (
        <p role="alert" className="px-4 pt-3 text-xs font-medium text-error">
          {saveError}
        </p>
      )}

      {/* Footer */}
      <footer className="p-4 border-t border-border flex items-center justify-end gap-3 bg-card shrink-0">
        <button
          type="button"
          onClick={onClose}
          disabled={isSaving}
          className={`${THEME_CLASSES.buttonSecondary} ${FOCUS_RING_CLASS} disabled:cursor-not-allowed disabled:opacity-40`}
        >
          {t('settings.cancel')}
        </button>
        <button
          type="button"
          onClick={() => void handleSaveAll()}
          disabled={isSaving}
          className={`bg-text text-bg font-semibold px-5 py-2 rounded-lg text-xs transition-opacity hover:opacity-90 shadow-xs disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING_CLASS}`}
        >
          {isSaving ? '...' : t('settings.saveChanges')}
        </button>
      </footer>
    </div>
  )
}
