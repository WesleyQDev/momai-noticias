import { describe, expect, it } from 'vitest'
import { decayAffinities } from '../src/services/ranking'

describe('affinity decay edge cases', () => {
  it('decays positive affinities by half-life and rounds to 3 decimals', () => {
    expect(decayAffinities({ tecnologia: 8 }, 7)).toEqual({ tecnologia: 4 })
    expect(decayAffinities({ tecnologia: 3 }, 7)).toEqual({ tecnologia: 1.5 })
  })

  it('drops positive values below the noise floor after decaying', () => {
    expect(decayAffinities({ ruido: 0.02 }, 14)).toEqual({})
  })

  it('returns a copy when no time has passed or input is missing', () => {
    const input = { a: 3 }
    const output = decayAffinities(input, 0)
    expect(output).toEqual(input)
    expect(output).not.toBe(input)
    expect(decayAffinities(undefined, 10)).toEqual({})
  })

  // Known bug handled by T-RANK (BE-03): the decay filter currently drops
  // negative entries because it checks `next > 0.01` instead of `Math.abs`.
  it.todo('keeps and decays negative affinities without dropping them (BE-03)')
})
