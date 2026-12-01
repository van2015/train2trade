import { describe, expect, it } from 'vitest'
import { priceFormatFor } from '@/components/utils/chartFormat'

describe('priceFormatFor', () => {
  it('usa dos decimales para precios grandes', () => {
    expect(priceFormatFor(75_894.45)).toEqual({ precision: 2, minMove: 0.01 })
    expect(priceFormatFor(1_000)).toEqual({ precision: 2, minMove: 0.01 })
  })

  it('aumenta la precisión a medida que el precio baja', () => {
    expect(priceFormatFor(250.5)).toEqual({ precision: 4, minMove: 0.0001 })
    expect(priceFormatFor(0.5)).toEqual({ precision: 6, minMove: 0.000001 })
    expect(priceFormatFor(0.0000123)).toEqual({ precision: 8, minMove: 0.00000001 })
  })

  it('usa el valor absoluto (también funciona con precios negativos)', () => {
    expect(priceFormatFor(-5_000)).toEqual({ precision: 2, minMove: 0.01 })
  })
})
