import { describe, expect, it } from 'vitest'
import { classifyTextToTopics } from '../src/services/categories'

describe('classifyTextToTopics', () => {
  it('does not match short keywords inside other words in article categories', () => {
    // "Diabetes" contains the letter pair "ia", and "Golpe" contains "gol".
    const diabetes = classifyTextToTopics('', '', ['Diabetes'], ['saude'])
    expect(diabetes[0]).toBe('saude')
    expect(diabetes).not.toContain('tecnologia')

    const golpe = classifyTextToTopics('', '', ['Golpe'], ['geral'])
    expect(golpe).toEqual(['geral'])
  })

  it('escapes regex metacharacters instead of treating them as operators', () => {
    // The "disney+" synonym must require the literal plus sign; plain "Disney"
    // should not match it as a regex quantifier.
    const result = classifyTextToTopics(
      'Disney divulga resultados trimestrais',
      'Balanço financeiro da companhia',
      ['Disney'],
      ['tecnologia']
    )
    expect(result).not.toContain('cultura')

    const literal = classifyTextToTopics(
      'Disney+ anuncia novidades',
      'Streaming revela catálogo',
      [],
      ['tecnologia']
    )
    expect(literal).toContain('cultura')
  })
})
