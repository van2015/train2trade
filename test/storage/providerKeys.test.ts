import { describe, expect, it, vi } from 'vitest'
import { loadProviderKeys, saveProviderKeys } from '@/storage/providerKeys'
import { MemoryStorage } from '../support/memoryStorage'

describe('providerKeys', () => {
  it('sin blob guardado devuelve {}', () => {
    expect(loadProviderKeys(new MemoryStorage())).toEqual({})
    expect(loadProviderKeys(null)).toEqual({})
  })

  it('roundtrip de keys por proveedor', () => {
    const storage = new MemoryStorage()

    saveProviderKeys(storage, { binance: 'k1', bybit: 'k2' })

    expect(loadProviderKeys(storage)).toEqual({ binance: 'k1', bybit: 'k2' })
  })

  it('un JSON corrupto o con forma desconocida degrada a {}', () => {
    const storage = new MemoryStorage()
    storage.setItem('ui:provider-keys', '{no es json')
    expect(loadProviderKeys(storage)).toEqual({})

    storage.setItem('ui:provider-keys', JSON.stringify(['no', 'es', 'un', 'objeto']))
    expect(loadProviderKeys(storage)).toEqual({})

    storage.setItem('ui:provider-keys', JSON.stringify({ binance: 42 }))
    expect(loadProviderKeys(storage)).toEqual({})

    storage.setItem('ui:provider-keys', JSON.stringify({ kraken: 'x' }))
    expect(loadProviderKeys(storage)).toEqual({})
  })

  it('guardar con fallo de storage no rompe (queda solo en memoria)', () => {
    const storage = new MemoryStorage()
    vi.spyOn(storage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })

    expect(() => saveProviderKeys(storage, { binance: 'k1' })).not.toThrow()
    expect(loadProviderKeys(storage)).toEqual({})
  })
})
