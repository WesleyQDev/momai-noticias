// src/page.tsx
// Main application page for MomAI Notícias extension

import React, { useState, useEffect, useCallback, useRef } from 'react'
import { useExtensionEvents } from 'momai:events'
import { useExtensionVisibility } from 'momai:sdk'
import { newsApi } from './services/api'
import { useFeedPagination } from './hooks/useFeedPagination'
import { useExtensionLocale, translateQuoteLabel } from './services/i18n'
import { THEME_CLASSES } from './services/theme'
import { safeArticleUrl } from './services/safe-url'
import type { NewsArticle, SavedArticle, UserProfile, FeedSource, ArticleFeedback } from './services/types'
import { DEFAULT_USER_PROFILE } from './services/types'
import { NewsHeader } from './components/NewsHeader'
import { NewsFeed } from './components/NewsFeed'
import { scrollFeedToTop } from './services/feed-scroll'
import { resolveTabChange, DEFAULT_FEED_TAB } from './services/tabs'
import { SavedArticlesView } from './components/SavedArticlesView'
import { OnboardingModal } from './components/OnboardingModal'
import { SourcesSettingsModal } from './components/SourcesSettingsModal'
import { ArticleReaderView } from './components/ArticleReaderView'
import { ExtensionStyles } from './components/ExtensionStyles'
import { isExtensionEventType } from './services/extension-events'
import {
  addSavedArticleIds,
  applyFeedbackValue,
  articleKey,
  isArticleSaved,
  nextFeedbackValue,
  prependSavedArticle,
  removeSavedArticle,
  removeSavedArticleIds
} from './services/article-state'
import {
  feedRequestKey,
  isFeedRequestCurrent,
  normalizeFeedTopic
} from './services/feed-request'

// Articles can arrive from widgets, session storage, deep links and host
// events. Never trust their URL or shape: only public http(s) URLs open the
// reader, and all fields are rebuilt explicitly.
export function sanitizeIncomingArticle(raw: unknown): NewsArticle | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Record<string, unknown>
  const url = safeArticleUrl(value.url)
  if (!url) return null
  const id = typeof value.id === 'string' ? value.id : ''
  const title = typeof value.title === 'string' ? value.title : ''
  if (!id && !title) return null

  const categories = Array.isArray(value.categories)
    ? value.categories.filter((item): item is string => typeof item === 'string')
    : []
  const canonicalTopics = Array.isArray(value.canonicalTopics)
    ? value.canonicalTopics.filter(
        (item): item is NewsArticle['canonicalTopics'][number] => typeof item === 'string'
      )
    : []

  return {
    id,
    title,
    url,
    summary: typeof value.summary === 'string' ? value.summary : '',
    image: typeof value.image === 'string' ? value.image : undefined,
    publishedAt:
      typeof value.publishedAt === 'number' && Number.isFinite(value.publishedAt)
        ? value.publishedAt
        : 0,
    categories,
    canonicalTopics,
    sourceId: typeof value.sourceId === 'string' ? value.sourceId : '',
    sourceName: typeof value.sourceName === 'string' ? value.sourceName : '',
    language: typeof value.language === 'string' ? value.language : 'pt-BR',
    author: typeof value.author === 'string' ? value.author : undefined,
    score:
      typeof value.score === 'number' && Number.isFinite(value.score)
        ? value.score
        : undefined
  }
}

const PENDING_ARTICLE_KEY = 'momai_noticias_pending_article'

export function clearPendingArticle(storage?: Pick<Storage, 'removeItem'>): void {
  try {
    ;(storage || sessionStorage).removeItem(PENDING_ARTICLE_KEY)
  } catch {}
}

export function consumePendingArticle(
  storage?: Pick<Storage, 'getItem' | 'removeItem'>
): NewsArticle | null {
  try {
    const target = storage || sessionStorage
    const stored = target.getItem(PENDING_ARTICLE_KEY)
    if (!stored) return null
    target.removeItem(PENDING_ARTICLE_KEY)
    const parsed = JSON.parse(stored) as unknown
    return sanitizeIncomingArticle(parsed)
  } catch (err) {
    console.error('[momai-noticias:page] Failed to parse pending article:', err)
  }
  return null
}

export function openArticleFromDeepLink(
  detail: { article?: unknown } | undefined,
  open: (article: NewsArticle) => void
): boolean {
  clearPendingArticle()
  const article = sanitizeIncomingArticle(detail?.article)
  if (!article) return false
  open(article)
  return true
}

type FocusReturnTarget = { kind: 'article'; key: string } | { kind: 'settings' }

function focusFirstControl(container: HTMLElement | null): void {
  if (!container || typeof document === 'undefined') return
  const active = document.activeElement
  if (active && active !== document.body && container.contains(active)) return
  const control = container.querySelector<HTMLElement>(
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
  )
  control?.focus()
}

function restoreFocusTarget(target: FocusReturnTarget | null): void {
  if (!target || typeof document === 'undefined') return
  if (target.kind === 'settings') {
    const trigger = document.querySelector<HTMLElement>('[data-settings-trigger]')
    if (trigger) {
      trigger.focus()
      return
    }
  } else {
    const triggers = document.querySelectorAll<HTMLElement>('[data-article-trigger]')
    for (const trigger of Array.from(triggers)) {
      if (trigger.dataset.articleTrigger === target.key) {
        trigger.focus()
        return
      }
    }
  }
  const pageStart = document.querySelector<HTMLElement>('[data-page-start]')
  pageStart?.focus()
}

export const NewsPage: React.FC<{ isActive?: boolean }> = ({ isActive: propIsActive }) => {
  const isPageActive = useExtensionVisibility(propIsActive, 'momai-noticias')
  const { t } = useExtensionLocale()
  const {
    articles,
    page,
    pageCount,
    total,
    isLoadingPage,
    syncing,
    loadFirstPage,
    goToPage,
    setStatic
  } = useFeedPagination({ isActive: isPageActive })

  const [profile, setProfile] = useState<UserProfile>(DEFAULT_USER_PROFILE)
  const [curatedSources, setCuratedSources] = useState<FeedSource[]>([])
  const [showOnboarding, setShowOnboarding] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [profileError, setProfileError] = useState<string | null>(null)

  const [activeTab, setActiveTab] = useState<string>('paravoce')
  const [savedArticles, setSavedArticles] = useState<SavedArticle[]>([])
  const [savedArticleIds, setSavedArticleIds] = useState<Set<string>>(new Set())
  const [feedback, setFeedback] = useState<Record<string, ArticleFeedback>>({})
  const [selectedArticle, setSelectedArticle] = useState<NewsArticle | null>(null)

  const [searchQuery, setSearchQuery] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [feedReady, setFeedReady] = useState(false)

  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const refreshInFlightRef = useRef(false)
  // Last feed section visited, so the saved button can toggle back to it.
  const lastFeedTabRef = useRef<string>(DEFAULT_FEED_TAB)

  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const activeTabRef = useRef(activeTab)
  const searchQueryRef = useRef(searchQuery)
  const feedbackRef = useRef(feedback)
  activeTabRef.current = activeTab
  searchQueryRef.current = searchQuery
  feedbackRef.current = feedback

  const feedLoadSeqRef = useRef(0)
  const lastAppliedFeedKeyRef = useRef<string | null>(null)
  const savingInFlightRef = useRef<Set<string>>(new Set())
  const feedbackInFlightRef = useRef<Set<string>>(new Set())
  const readerContainerRef = useRef<HTMLDivElement>(null)
  const settingsContainerRef = useRef<HTMLDivElement>(null)
  const onboardingContainerRef = useRef<HTMLDivElement>(null)
  const focusReturnRef = useRef<FocusReturnTarget | null>(null)
  const wasReaderOpenRef = useRef(false)
  const wasSettingsOpenRef = useRef(false)
  const wasOnboardingOpenRef = useRef(false)

  // Articles saved from the chat panel or by the assistant arrive through this
  // event; refresh the list so the saved counter never goes stale. The host
  // sends every event in the hub, so only react to this extension's event.
  const refreshSavedArticles = useCallback(async () => {
    const res = await newsApi.listSavedArticles()
    if (res.ok && Array.isArray(res.articles)) {
      setSavedArticles(res.articles)
      setSavedArticleIds(new Set(res.articles.map((a) => a.id || a.url)))
    }
  }, [])

  useExtensionEvents({
    enabled: isPageActive,
    onEvent: (event) => {
      if (!isExtensionEventType(event, 'news_article_saved')) return
      void refreshSavedArticles()
    }
  })

  // Listen to sidebar clicks and deep-link article navigations
  useEffect(() => {
    const handleSidebarClick = (e: Event) => {
      const customEv = e as CustomEvent<{
        path?: string
        extensionId?: string
        state?: { article?: NewsArticle }
      }>
      if (
        customEv.detail?.path === '/extensions/momai-noticias' ||
        customEv.detail?.extensionId === 'momai-noticias'
      ) {
        clearPendingArticle()
        if (customEv.detail?.state?.article) {
          const article = sanitizeIncomingArticle(customEv.detail.state.article)
          if (article) {
            focusReturnRef.current = { kind: 'article', key: article.id || article.url }
            setSelectedArticle(article)
            setShowSettings(false)
            setShowOnboarding(false)
          }
          return
        }
        setSelectedArticle(null)
        setShowSettings(false)
      }
    }
    window.addEventListener('momai:sidebar-click', handleSidebarClick)
    return () => window.removeEventListener('momai:sidebar-click', handleSidebarClick)
  }, [])

  // Check pending article in sessionStorage or CustomEvent (e.g. from widgets or direct links)
  useEffect(() => {
    const checkPendingArticle = () => {
      const pending = consumePendingArticle()
      if (pending) {
        focusReturnRef.current = { kind: 'article', key: pending.id || pending.url }
        setSelectedArticle(pending)
        setShowSettings(false)
        setShowOnboarding(false)
      }
    }

    checkPendingArticle()

    const handleOpenArticle = (e: Event) => {
      const customEv = e as CustomEvent<{ article?: NewsArticle }>
      openArticleFromDeepLink(customEv.detail, (article) => {
        setSelectedArticle(article)
        setShowSettings(false)
        setShowOnboarding(false)
      })
    }

    window.addEventListener('momai_noticias_open_article', handleOpenArticle)
    return () => {
      window.removeEventListener('momai_noticias_open_article', handleOpenArticle)
    }
  }, [])


  // 1. Initial Load: Profile, Curated Sources, Saved Articles AND first feed in parallel
  useEffect(() => {
    let isMounted = true
    const initialFeedKey = feedRequestKey(activeTab, searchQuery)

    async function initialize() {
      setIsLoading(true)
      setProfileError(null)
      try {
        const [profRes, srcRes, savedRes, feedResult] = await Promise.all([
          newsApi.getProfile(),
          newsApi.listSources(),
          newsApi.listSavedArticles(),
          loadFirstPage()
        ])

        if (!isMounted) return
        if (profRes?.ok && profRes.profile) {
          setProfile(profRes.profile)
          setProfileError(null)
          if (!profRes.profile.onboardingCompleted) {
            setShowOnboarding(true)
          }
        } else {
          // A failed read is not proof that the user never onboarded.
          setProfileError(
            (profRes as { error?: string } | null | undefined)?.error || t('app.errorLoading')
          )
        }

        if (srcRes?.ok && Array.isArray(srcRes.sources)) {
          setCuratedSources(srcRes.sources)
        }

        if (savedRes?.ok && Array.isArray(savedRes.articles)) {
          setSavedArticles(savedRes.articles)
          setSavedArticleIds(new Set(savedRes.articles.map((a) => a.id || a.url)))
        }

        if (feedResult && !feedResult.ok) {
          setError(feedResult.error || t('app.errorLoading'))
        }

        // Load feedback in background without blocking paint
        newsApi.getFeedFeedback().then((feedbackRes) => {
          if (isMounted && feedbackRes?.ok && feedbackRes.feedback) {
            setFeedback(feedbackRes.feedback)
          }
        }).catch(() => {})
      } catch (err: any) {
        console.error('[momai-noticias:page] Initialization error:', err)
        if (isMounted) setError(err?.message || t('app.errorLoading'))
      } finally {
        if (isMounted) {
          lastAppliedFeedKeyRef.current = initialFeedKey
          setIsLoading(false)
          setFeedReady(true)
        }
      }
    }

    initialize()
    return () => {
      isMounted = false
    }
  }, [])

  // 2. Load Feed Articles on Tab / Search change (skips first mount)
  const loadArticles = useCallback(async (topic = activeTabRef.current, query = searchQueryRef.current) => {
    if (topic === 'saved') return
    const normalizedTopic = topic === 'geral' ? 'paravoce' : topic
    const trimmedQuery = query.trim()
    const seq = ++feedLoadSeqRef.current

    setError(null)
    try {
      if (trimmedQuery) {
        // Busca em todas as notícias do cache, independente da seção ativa.
        const res = await newsApi.searchNews(trimmedQuery)
        if (
          !isFeedRequestCurrent(
            seq,
            feedLoadSeqRef.current,
            topic,
            activeTabRef.current,
            trimmedQuery,
            searchQueryRef.current
          )
        ) {
          return
        }
        if (res?.ok && Array.isArray(res.articles)) {
          setStatic(res.articles, Number(res.total) || res.articles.length)
        } else {
          setError(res?.error || t('app.errorLoading'))
        }
      } else {
        const result = await loadFirstPage({
          topic: normalizeFeedTopic(normalizedTopic)
        })
        if (
          !isFeedRequestCurrent(
            seq,
            feedLoadSeqRef.current,
            topic,
            activeTabRef.current,
            trimmedQuery,
            searchQueryRef.current
          )
        ) {
          return
        }
        if (!result.ok) {
          setError(result.error || t('app.errorLoading'))
        }
      }
    } catch (err: any) {
      if (
        isFeedRequestCurrent(
          seq,
          feedLoadSeqRef.current,
          topic,
          activeTabRef.current,
          trimmedQuery,
          searchQueryRef.current
        )
      ) {
        setError(err?.message || t('app.errorLoading'))
      }
    }
  }, [loadFirstPage, setStatic, t])

  useEffect(() => {
    if (!feedReady || showOnboarding) return
    const key = feedRequestKey(activeTab, searchQuery)
    if (lastAppliedFeedKeyRef.current === key) return

    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current)

    const run = () => {
      lastAppliedFeedKeyRef.current = key
      void loadArticles(activeTab, searchQuery)
    }

    if (searchQuery.trim()) {
      searchDebounceRef.current = setTimeout(run, 350)
    } else {
      run()
    }

    return () => {
      if (searchDebounceRef.current) {
        clearTimeout(searchDebounceRef.current)
        searchDebounceRef.current = null
      }
      // Any pending search/request from this key becomes stale on change.
      feedLoadSeqRef.current += 1
    }
  }, [activeTab, searchQuery, showOnboarding, feedReady, loadArticles])

  // 3. Handlers
  const runRefresh = async (force = false): Promise<void> => {
    if (activeTabRef.current === 'saved' || isRefreshing || refreshInFlightRef.current) return
    if (syncing && !force) return
    refreshInFlightRef.current = true
    feedLoadSeqRef.current += 1
    setIsRefreshing(true)
    setError(null)
    try {
      await newsApi.refreshFeeds()
      const normalizedTopic = normalizeFeedTopic(
        activeTabRef.current === 'geral' ? 'paravoce' : activeTabRef.current
      )
      const result = await loadFirstPage(
        {
          topic: normalizedTopic,
          refresh: true,
          seed: String(Date.now())
        },
        { force: true }
      )
      if (!result.ok) {
        setError(result.error || t('app.errorLoading'))
      }
      scrollFeedToTop(scrollContainerRef.current)
    } catch (err: any) {
      console.error('[momai-noticias:page] Refresh error:', err)
      setError(err?.message || t('app.errorLoading'))
    } finally {
      setIsRefreshing(false)
      refreshInFlightRef.current = false
    }
  }

  const handleRefresh = () => runRefresh(false)

  const handleRetryProfile = async () => {
    setProfileError(null)
    try {
      const res = await newsApi.getProfile()
      if (res?.ok && res.profile) {
        setProfile(res.profile)
        setProfileError(null)
        if (!res.profile.onboardingCompleted) {
          setShowOnboarding(true)
        } else {
          void runRefresh(true)
        }
      } else {
        setProfileError(
          (res as { error?: string } | null | undefined)?.error || t('app.errorLoading')
        )
      }
    } catch (err: any) {
      console.error('[momai-noticias:page] Profile retry error:', err)
      setProfileError(err?.message || t('app.errorLoading'))
    }
  }

  const handlePageChange = useCallback(
    async (nextPage: number) => {
      if (nextPage === page) return
      scrollFeedToTop(scrollContainerRef.current)
      const result = await goToPage(nextPage)
      if (!result.ok) {
        setError(result.error || t('app.errorLoading'))
      }
      scrollFeedToTop(scrollContainerRef.current)
    },
    [goToPage, page, t]
  )

  // UI-18: stable handler identities let memoized NewsLead/NewsListItem skip
  // re-rendering on unrelated page updates (e.g. search typing). Logic is the
  // hardened save flow from UI-11.
  const handleToggleSave = useCallback(
    async (article: NewsArticle) => {
      const key = articleKey(article)
      if (savingInFlightRef.current.has(key)) return
      savingInFlightRef.current.add(key)
      try {
        const isSaved = isArticleSaved(savedArticleIds, article)
        if (isSaved) {
          const res = await newsApi.removeSavedArticle(article.id)
          if (res && res.ok === false) {
            console.error('[momai-noticias:page] Remove saved error:', res)
            return
          }
          setSavedArticleIds((prev) => removeSavedArticleIds(prev, article))
          setSavedArticles((prev) => removeSavedArticle(prev, article))
        } else {
          const res = await newsApi.saveArticle(article.id)
          if (res && res.ok === false) {
            console.error('[momai-noticias:page] Save error:', res)
            return
          }
          setSavedArticleIds((prev) => addSavedArticleIds(prev, article))
          const newSaved: SavedArticle = { ...article, savedAt: Date.now() }
          setSavedArticles((prev) => prependSavedArticle(prev, newSaved, newSaved.savedAt))
          // Record affinity without letting a failed interaction break the save.
          try {
            await newsApi.recordInteraction({
              type: 'save',
              articleId: article.id,
              sourceId: article.sourceId,
              topics: article.canonicalTopics
            })
          } catch (interactionErr) {
            console.error('[momai-noticias:page] Save interaction error:', interactionErr)
          }
        }
      } catch (err) {
        console.error('[momai-noticias:page] Save toggle error:', err)
      } finally {
        savingInFlightRef.current.delete(key)
      }
    },
    [savedArticleIds]
  )

  const handleArticleClick = useCallback((article: NewsArticle) => {
    focusReturnRef.current = { kind: 'article', key: article.id || article.url }
    setSelectedArticle(article)
    void (async () => {
      try {
        await newsApi.recordInteraction({
          type: 'click',
          articleId: article.id,
          sourceId: article.sourceId,
          topics: article.canonicalTopics,
          title: article.title
        })
      } catch (err) {
        console.error('[momai-noticias:page] Click interaction error:', err)
      }
    })()
  }, [])

  // Like/dislike only shifts how much the feed recommends this kind of material
  // (source, topic and headline terms) — nothing is removed from the list.
  const handleFeedback = useCallback(
    async (article: NewsArticle, type: ArticleFeedback) => {
      const key = articleKey(article)
      if (feedbackInFlightRef.current.has(key)) return
      feedbackInFlightRef.current.add(key)

      const articleId = article.id
      const previous = feedbackRef.current[articleId] ?? null
      const next = nextFeedbackValue(previous, type)

      const updateLocalFeedback = (value: ArticleFeedback | null) => {
        setFeedback((current) => {
          const updated = applyFeedbackValue(current, articleId, value)
          feedbackRef.current = updated
          return updated
        })
      }

      updateLocalFeedback(next)

      try {
        const res = await newsApi.setArticleFeedback({
          articleId,
          type: next,
          sourceId: article.sourceId,
          topics: article.canonicalTopics,
          title: article.title
        })
        if (res && res.ok === false) {
          console.error('[momai-noticias:page] Feedback error:', res.error)
          updateLocalFeedback(previous)
        }
      } catch (err: any) {
        console.error('[momai-noticias:page] Feedback error:', err)
        updateLocalFeedback(previous)
      } finally {
        feedbackInFlightRef.current.delete(key)
      }
    },
    []
  )

  const handleOnboardingComplete = async (newProfile: UserProfile): Promise<boolean> => {
    try {
      const res = await newsApi.updateProfile(newProfile)
      if (!res?.ok) {
        console.error('[momai-noticias:page] Onboarding save error:', res)
        return false
      }
      // Adopt the server profile: it may contain custom sources added during
      // onboarding that the local snapshot did not have.
      setProfile(res.profile || newProfile)
      lastAppliedFeedKeyRef.current = feedRequestKey(activeTabRef.current, searchQueryRef.current)
      setShowOnboarding(false)
      // Single post-onboarding reload: the tab/search effect is skipped for
      // the current key, so runRefresh is the only load triggered here.
      void runRefresh(true)
      return true
    } catch (err) {
      console.error('[momai-noticias:page] Onboarding save error:', err)
      return false
    }
  }

  const handleSettingsSave = async (updated: Partial<UserProfile>): Promise<boolean> => {
    try {
      const res = await newsApi.updateProfile(updated)
      if (!res?.ok) {
        console.error('[momai-noticias:page] Settings save error:', res)
        return false
      }
      if (res.profile) {
        setProfile(res.profile)
      }
      void runRefresh(true)
      return true
    } catch (err) {
      console.error('[momai-noticias:page] Settings save error:', err)
      return false
    }
  }

  const openSettings = () => {
    focusReturnRef.current = { kind: 'settings' }
    setShowSettings(true)
  }

  const handleQuoteClick = useCallback((quoteKey: string) => {
    const searchTerm = translateQuoteLabel(quoteKey, t) || quoteKey
    lastFeedTabRef.current = 'economia'
    setSelectedArticle(null)
    setActiveTab('economia')
    setSearchQuery(searchTerm)
    scrollFeedToTop(scrollContainerRef.current)
  }, [t])

  useEffect(() => {
    if (showOnboarding) {
      wasOnboardingOpenRef.current = true
      focusFirstControl(onboardingContainerRef.current)
      return
    }
    if (wasOnboardingOpenRef.current) {
      wasOnboardingOpenRef.current = false
      if (typeof document !== 'undefined') {
        const active = document.activeElement
        if (!active || active === document.body) {
          document.querySelector<HTMLElement>('[data-page-start]')?.focus()
        }
      }
    }
  }, [showOnboarding])

  useEffect(() => {
    if (showSettings) {
      wasSettingsOpenRef.current = true
      focusFirstControl(settingsContainerRef.current)
      return
    }
    if (wasSettingsOpenRef.current) {
      wasSettingsOpenRef.current = false
      if (!showOnboarding) {
        restoreFocusTarget(focusReturnRef.current)
      }
      focusReturnRef.current = null
    }
  }, [showSettings, showOnboarding])

  useEffect(() => {
    if (selectedArticle) {
      wasReaderOpenRef.current = true
      focusFirstControl(readerContainerRef.current)
      return
    }
    if (wasReaderOpenRef.current) {
      wasReaderOpenRef.current = false
      restoreFocusTarget(focusReturnRef.current)
      focusReturnRef.current = null
    }
  }, [selectedArticle])

  if (showOnboarding) {
    return (
      <div ref={onboardingContainerRef} className="w-full h-full">
        <ExtensionStyles />
        <OnboardingModal
          initialProfile={profile}
          curatedSources={curatedSources}
          onComplete={handleOnboardingComplete}
        />
      </div>
    )
  }

  // Full-Screen Settings View
  if (showSettings) {
    return (
      <div ref={settingsContainerRef} className="w-full h-full">
        <ExtensionStyles />
        <SourcesSettingsModal
          profile={profile}
          curatedSources={curatedSources}
          onSave={handleSettingsSave}
          onResetOnboarding={() => {
            setShowSettings(false)
            setShowOnboarding(true)
          }}
          onClose={() => setShowSettings(false)}
        />
      </div>
    )
  }

  // In-App Article Full-Screen Reader
  if (selectedArticle) {
    return (
      <div ref={readerContainerRef} className="w-full h-full">
        <ExtensionStyles />
        <ArticleReaderView
          article={selectedArticle}
          isSaved={savedArticleIds.has(selectedArticle.id) || savedArticleIds.has(selectedArticle.url)}
          feedback={feedback[selectedArticle.id] || null}
          onFeedback={handleFeedback}
          onToggleSave={handleToggleSave}
          onBack={() => setSelectedArticle(null)}
        />
      </div>
    )
  }

  const handleTabChange = (newTab: string) => {
    const { tab, lastFeedTab } = resolveTabChange(activeTab, newTab, lastFeedTabRef.current)
    lastFeedTabRef.current = lastFeedTab
    setSelectedArticle(null)
    setActiveTab(tab)
    if (searchQuery) {
      setSearchQuery('')
    }
    scrollFeedToTop(scrollContainerRef.current)
  }

  return (
    <div ref={scrollContainerRef} className={THEME_CLASSES.container}>
      <ExtensionStyles />
      {/* Top Header & Navigation */}
      <NewsHeader
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        activeTab={activeTab}
        onTabChange={handleTabChange}
        onRefresh={handleRefresh}
        isRefreshing={isRefreshing}
        onOpenSettings={openSettings}
        savedCount={savedArticles.length}
        onArticleClick={handleArticleClick}
        onQuoteClick={handleQuoteClick}
      />

      {/* Main Content Area */}
      <main className="flex-1" aria-busy={isLoading}>
        {profileError ? (
          <div
            role="alert"
            className="flex flex-col items-center justify-center p-8 text-center max-w-md mx-auto mt-8 bg-card border border-border rounded-2xl shadow-xs"
          >
            <p role="alert" className="text-accent font-semibold mb-4">{profileError}</p>
            <button type="button" onClick={() => void handleRetryProfile()} className={THEME_CLASSES.buttonPrimary}>
              {t('app.retry')}
            </button>
          </div>
        ) : error ? (
          <div
            role="alert"
            className="flex flex-col items-center justify-center p-8 text-center max-w-md mx-auto mt-8 bg-card border border-border rounded-2xl shadow-xs"
          >
            <p className="text-accent font-semibold mb-4">{error}</p>
            <button type="button" onClick={() => loadArticles()} className={THEME_CLASSES.buttonPrimary}>
              {t('app.retry')}
            </button>
          </div>
        ) : activeTab === 'saved' ? (
          <SavedArticlesView
            articles={savedArticles}
            onRemoveSaved={handleToggleSave}
            onArticleClick={handleArticleClick}
          />
        ) : (
          <NewsFeed
            articles={articles}
            savedArticleIds={savedArticleIds}
            feedback={feedback}
            isLoading={isLoading}
            isSearching={Boolean(searchQuery.trim())}
            searchQuery={searchQuery}
            onToggleSave={handleToggleSave}
            onFeedback={handleFeedback}
            onArticleClick={handleArticleClick}
            onRefresh={handleRefresh}
            total={total}
            page={page}
            pageCount={pageCount}
            isLoadingPage={isLoadingPage}
            isSyncing={syncing}
            onPageChange={handlePageChange}
          />
        )}
      </main>
    </div>
  )
}

export default NewsPage
