import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PROVIDER,
  PROVIDER_IDS,
  isProviderId,
  type ProviderId,
} from '@/domain/providers/providerId'

describe('providerId', () => {
  it('isProviderId acepta los ids del registro', () => {
    for (const id of PROVIDER_IDS) {
      expect(isProviderId(id)).toBe(true)
    }
  })

  it('isProviderId rechaza desconocidos y valores no string', () => {
    expect(isProviderId('kraken')).toBe(false)
    expect(isProviderId('BINANCE')).toBe(false)
    expect(isProviderId(null)).toBe(false)
    expect(isProviderId(undefined)).toBe(false)
    expect(isProviderId(42)).toBe(false)
  })

  it('PROVIDER_IDS lista exactamente los ids del tipo y contiene el default', () => {
    expect([...PROVIDER_IDS].sort()).toEqual(['binance', 'bitget', 'bybit', 'simplefx'])
    expect(isProviderId(DEFAULT_PROVIDER)).toBe(true)
  })

  it('el default es un ProviderId válido', () => {
    const all: ProviderId[] = ['binance', 'bitget', 'bybit', 'simplefx']
    expect(all).toContain(DEFAULT_PROVIDER)
  })
})
