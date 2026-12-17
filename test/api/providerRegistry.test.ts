import { describe, expect, it } from 'vitest'
import { createProviders, PROVIDER_REGISTRY } from '@/api/providerRegistry'
import { PROVIDER_IDS, type ProviderId } from '@/domain/providers/providerId'

describe('PROVIDER_REGISTRY', () => {
  it('cubre exactamente los ids del registro', () => {
    expect([...Object.keys(PROVIDER_REGISTRY)].sort()).toEqual([...PROVIDER_IDS].sort())
  })

  it('cada entrada trae etiqueta y requisito de key', () => {
    for (const id of PROVIDER_IDS) {
      const entry = PROVIDER_REGISTRY[id]
      expect(entry.label.length).toBeGreaterThan(0)
      expect(typeof entry.requiresApiKey).toBe('boolean')
    }
  })

  it('ningún proveedor actual exige key (D2: datos públicos)', () => {
    for (const id of PROVIDER_IDS) {
      expect(PROVIDER_REGISTRY[id].requiresApiKey).toBe(false)
    }
  })

  it('create devuelve una instancia con el id correcto (con y sin key)', () => {
    for (const id of PROVIDER_IDS) {
      expect(PROVIDER_REGISTRY[id].create().id).toBe(id)
      expect(PROVIDER_REGISTRY[id].create({ apiKey: 'secreta' }).id).toBe(id)
    }
  })
})

describe('createProviders (D7)', () => {
  it('construye el registro completo con las keys dadas', () => {
    const providers = createProviders({ binance: 'k1', bybit: 'k2' })

    expect(Object.keys(providers).sort()).toEqual([...PROVIDER_IDS].sort())
    for (const id of PROVIDER_IDS) {
      expect(providers[id].id).toBe(id)
    }
  })

  it('sin keys también construye el registro completo', () => {
    const providers = createProviders({})

    for (const id of PROVIDER_IDS) {
      expect(providers[id as ProviderId].id).toBe(id)
    }
  })
})
