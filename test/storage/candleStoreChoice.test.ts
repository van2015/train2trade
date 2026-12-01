import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_CANDLE_STORE, loadCandleStore, saveCandleStore } from '@/storage/candleStoreChoice'
import { MemoryStorage } from '../support/memoryStorage'

describe('candleStoreChoice', () => {
  it('sin elección persistida devuelve el default (IndexedDB)', () => {
    expect(loadCandleStore(new MemoryStorage())).toBe(DEFAULT_CANDLE_STORE)
    expect(loadCandleStore(null)).toBe('indexeddb')
  })

  it('una elección guardada se recupera', () => {
    const storage = new MemoryStorage()

    saveCandleStore(storage, 'storage')

    expect(loadCandleStore(storage)).toBe('storage')
  })

  it('un valor desconocido en la clave cae al default', () => {
    const storage = new MemoryStorage()
    storage.setItem('ui:candle-store', 'otra-cosa')

    expect(loadCandleStore(storage)).toBe(DEFAULT_CANDLE_STORE)
  })

  it('guardar con cuota llena no rompe: la elección queda solo en memoria', () => {
    const storage = new MemoryStorage()
    vi.spyOn(storage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })

    expect(() => saveCandleStore(storage, 'storage')).not.toThrow()
    expect(loadCandleStore(storage)).toBe(DEFAULT_CANDLE_STORE)
  })
})
