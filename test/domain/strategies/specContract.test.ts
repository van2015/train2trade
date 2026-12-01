import { describe, expect, it } from 'vitest'
import {
  fractionProblem,
  isOrderExecution,
  requiresFraction,
} from '@/domain/strategies/specContract'

describe('isOrderExecution', () => {
  it('admite limit y market', () => {
    expect(isOrderExecution('limit')).toBe(true)
    expect(isOrderExecution('market')).toBe(true)
  })

  it('rechaza cualquier otra forma', () => {
    expect(isOrderExecution('stop')).toBe(false)
    expect(isOrderExecution(undefined)).toBe(false)
    expect(isOrderExecution(42)).toBe(false)
  })
})

describe('requiresFraction', () => {
  it('solo pedir añadir o reducir exige fracción', () => {
    expect(requiresFraction('request_add')).toBe(true)
    expect(requiresFraction('request_reduce')).toBe(true)
    expect(requiresFraction('request_entry')).toBe(false)
    expect(requiresFraction('request_exit')).toBe(false)
  })
})

describe('fractionProblem', () => {
  it('add/reduce sin fracción válida → missing', () => {
    expect(fractionProblem('request_add', undefined)).toBe('missing')
    expect(fractionProblem('request_reduce', 0)).toBe('missing')
    expect(fractionProblem('request_add', 1.5)).toBe('missing')
  })

  it('el resto de acciones no admite fracción → forbidden', () => {
    expect(fractionProblem('request_entry', 0.5)).toBe('forbidden')
    expect(fractionProblem('request_exit', 1)).toBe('forbidden')
  })

  it('null cuando la fracción cumple la regla de su acción', () => {
    expect(fractionProblem('request_add', 0.25)).toBeNull()
    expect(fractionProblem('request_entry', undefined)).toBeNull()
  })
})
