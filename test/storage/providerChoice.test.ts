import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_PROVIDER } from '@/domain/providers/providerId'
import { loadProviderChoice, saveProviderChoice } from '@/storage/providerChoice'
import { MemoryStorage } from '../support/memoryStorage'

describe('providerChoice', () => {
  it('sin elección persistida devuelve el default (binance)', () => {
    expect(loadProviderChoice(new MemoryStorage())).toBe(DEFAULT_PROVIDER)
    expect(loadProviderChoice(null)).toBe(DEFAULT_PROVIDER)
  })

  it('una elección guardada se recupera', () => {
    const storage = new MemoryStorage()

    saveProviderChoice(storage, 'bybit')

    expect(loadProviderChoice(storage)).toBe('bybit')
  })

  it('un valor desconocido en la clave cae al default', () => {
    const storage = new MemoryStorage()
    storage.setItem('ui:market-provider', 'kraken')

    expect(loadProviderChoice(storage)).toBe(DEFAULT_PROVIDER)
  })

  it('guardar con cuota llena no rompe: la elección queda solo en memoria', () => {
    const storage = new MemoryStorage()
    vi.spyOn(storage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })

    expect(() => saveProviderChoice(storage, 'bybit')).not.toThrow()
    expect(loadProviderChoice(storage)).toBe(DEFAULT_PROVIDER)
  })
})
