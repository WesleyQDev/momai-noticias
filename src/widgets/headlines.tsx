import { useEffect, type JSX } from 'react'
import { useExtensionLocale } from '../services/i18n'
import type { WidgetProps } from './types'
import { NEWS_SECTIONS } from '../services/sections'
import { isHeadlinesConfigCustomized, type HeadlinesConfig } from './headlinesCustomization'
import { useHeadlineStory } from './hooks/useHeadlineStory'
import { useWidgetLayout } from './hooks/useWidgetLayout'
import { WidgetLoading, WidgetState } from './components/WidgetState'
import StoryCard from './components/StoryCard'
import type { HeadlineRow } from './services/headlineItems'
import type { NewsArticle } from '../services/types'
import { ExtensionStyles } from '../components/ExtensionStyles'

export interface WidgetActionDetail {
  actionId?: string
  instanceId?: string
  widgetId?: string
}

interface WidgetTarget {
  instanceId?: string
  widgetId?: string
}

const HEADLINES_WIDGET_IDS = new Set(['headlines', 'momai-noticias-headlines-widget'])

function sameWidgetId(left: string, right: string): boolean {
  return left === right || (HEADLINES_WIDGET_IDS.has(left) && HEADLINES_WIDGET_IDS.has(right))
}

/**
 * A widget action may carry both the target instance and widget ids. Every
 * identifier present must match this widget, so a generic `headlines` action
 * can never open the wrong instance of the widget.
 */
export function matchesHeadlineWidgetAction(
  detail: WidgetActionDetail | undefined,
  target: WidgetTarget
): boolean {
  if (!detail || detail.actionId !== 'view_news') return false
  const checks: boolean[] = []

  if (detail.instanceId) {
    checks.push(Boolean(target.instanceId) && detail.instanceId === target.instanceId)
  }
  if (detail.widgetId) {
    checks.push(Boolean(target.widgetId) && sameWidgetId(detail.widgetId, target.widgetId as string))
  }

  return checks.length === 0 || checks.every(Boolean)
}

export function openStoryInApp(story: HeadlineRow): void {
  const article: NewsArticle = story.article || {
    id: story.id,
    title: story.title,
    url: story.url || '',
    summary: story.summary || '',
    image: story.image,
    publishedAt: story.publishedAt,
    categories: story.categories || [],
    canonicalTopics: story.canonicalTopics || ['geral'],
    sourceId: story.sourceId || '',
    sourceName: story.sourceName || story.source || '',
    language: story.language || 'pt-BR'
  }

  try {
    sessionStorage.setItem('momai_noticias_pending_article', JSON.stringify(article))
  } catch {}

  window.dispatchEvent(new CustomEvent('momai_noticias_open_article', { detail: { article } }))
  window.dispatchEvent(
    new CustomEvent('momai_navigate', {
      detail: { path: '/extensions/momai-noticias', state: { article } }
    })
  )
}

export default function NoticiasHeadlinesWidget({
  instanceId,
  widgetId,
  config
}: WidgetProps<HeadlinesConfig>): JSX.Element {
  const { t } = useExtensionLocale()
  const topic = typeof config?.topic === 'string' ? config.topic : ''
  const { loading, error, story } = useHeadlineStory(instanceId, widgetId, topic)
  const { ref, mode, thumbWidth } = useWidgetLayout()

  useEffect(() => {
    const handleWidgetAction = (e: Event) => {
      const customEv = e as CustomEvent<WidgetActionDetail>
      if (!story) return
      if (!matchesHeadlineWidgetAction(customEv.detail, { instanceId, widgetId })) return
      openStoryInApp(story)
    }

    window.addEventListener('momai_widget_action', handleWidgetAction)
    return () => {
      window.removeEventListener('momai_widget_action', handleWidgetAction)
    }
  }, [instanceId, widgetId, story])

  return (
    <div ref={ref} className="w-full h-full min-h-0 overflow-hidden">
      <ExtensionStyles />
      {loading && !story ? (
        <WidgetLoading message={t('widget.headlines.loading')} />
      ) : error && !story ? (
        <WidgetState title={t('widget.headlines.title')} message={t('widget.headlines.error')} />
      ) : story ? (
        <StoryCard
          story={story}
          mode={mode}
          thumbWidth={thumbWidth}
          onClick={() => openStoryInApp(story)}
        />
      ) : (
        <WidgetState title={t('widget.headlines.title')} message={t('widget.headlines.empty')} />
      )}
    </div>
  )
}

import { translate } from '../services/i18n'

NoticiasHeadlinesWidget.contextMenu = () => [
  {
    id: 'view_news',
    label: translate('widget.headlines.viewNews'),
    action: 'view_news'
  }
]

NoticiasHeadlinesWidget.customization = {
  isCustomized: (config?: Record<string, unknown>) => isHeadlinesConfigCustomized(config),
  title: () => translate('widget.headlines.customizeTitle'),
  defaults: {},
  options: () => [
    {
      key: 'topic',
      kind: 'select',
      label: translate('widget.headlines.topic'),
      options: [
        { value: '', label: translate('widget.headlines.allTopics') },
        ...NEWS_SECTIONS.filter((section) => section.id !== 'paravoce').map((section) => ({
          value: section.id,
          label: translate(section.labelKey)
        }))
      ]
    }
  ]
}

// Keep the host contract explicit: widgets receive these props.
export type { WidgetProps }

