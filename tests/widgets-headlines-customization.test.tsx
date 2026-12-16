import { afterEach, describe, expect, it, vi } from 'vitest'

const hoisted = vi.hoisted(() => ({ sdk: { locale: 'pt-BR' } }))

vi.mock('momai:sdk', () => ({ default: hoisted.sdk }))
vi.mock('momai:events', () => ({ useExtensionEvents: () => {} }))

import NoticiasHeadlinesWidget from '../src/widgets/headlines'
import { isHeadlinesConfigCustomized } from '../src/widgets/headlinesCustomization'

afterEach(() => {
  hoisted.sdk.locale = 'pt-BR'
})

describe('headlines widget customization', () => {
  it('exposes a declarative customization the host shell can render', () => {
    const customization = (NoticiasHeadlinesWidget as any).customization
    expect(customization).toBeDefined()
    expect(typeof customization.isCustomized).toBe('function')
    expect(customization.defaults).toEqual({})
    expect(typeof customization.title).toBe('function')
    expect(typeof customization.options).toBe('function')
    const options = customization.options()
    expect(Array.isArray(options)).toBe(true)
    const topic = options.find((option: any) => option.key === 'topic')
    expect(topic?.kind).toBe('select')
    expect(topic?.options?.some((choice: any) => choice.value === '')).toBe(true)
    expect(topic?.options?.some((choice: any) => choice.value === 'tecnologia')).toBe(true)
  })

  it('treats an empty topic as default and any topic as customized', () => {
    expect(isHeadlinesConfigCustomized(undefined)).toBe(false)
    expect(isHeadlinesConfigCustomized({})).toBe(false)
    expect(isHeadlinesConfigCustomized({ topic: '' })).toBe(false)
    expect(isHeadlinesConfigCustomized({ topic: 'tecnologia' })).toBe(true)
  })

  it('routes the static through the same predicate', () => {
    const customization = (NoticiasHeadlinesWidget as any).customization
    expect(customization.isCustomized({ topic: 'esportes' })).toBe(true)
    expect(customization.isCustomized({})).toBe(false)
  })

  it('resolves context menu and customization labels in the current locale without a module-load snapshot', () => {
    const widget = NoticiasHeadlinesWidget as any
    expect(typeof widget.contextMenu).toBe('function')

    expect(widget.contextMenu()[0].label).toBe('Ver notícia')
    expect(widget.customization.title()).toBe('Personalizar manchetes')
    expect(widget.customization.options()[0].label).toBe('Tema')
    expect(widget.customization.options()[0].options[0].label).toBe('Todos os temas')

    hoisted.sdk.locale = 'en-US'

    expect(widget.contextMenu()[0].label).toBe('Read news')
    expect(widget.customization.title()).toBe('Customize headlines')
    expect(widget.customization.options()[0].label).toBe('Topic')
    expect(widget.customization.options()[0].options[0].label).toBe('All topics')
    expect(
      widget.customization
        .options()[0]
        .options.some((choice: any) => choice.value === 'tecnologia' && choice.label === 'Technology')
    ).toBe(true)
  })
})
