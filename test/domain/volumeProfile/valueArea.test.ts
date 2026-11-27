import { describe, expect, it } from 'vitest'
import { computeValueArea } from '@/domain/volumeProfile/valueArea'

describe('computeValueArea', () => {
  it('con 0% devuelve solo la fila del POC', () => {
    expect(computeValueArea([1, 10, 1], 0)).toEqual({ top: 1, bottom: 1 })
  })

  it('con 100% incluye todas las filas', () => {
    expect(computeValueArea([10, 20, 30], 100)).toEqual({ top: 2, bottom: 0 })
  })

  it('con un solo valor la value area es esa fila', () => {
    expect(computeValueArea([5], 70)).toEqual({ top: 0, bottom: 0 })
  })

  it('en empate el POC es la fila más baja (primer máximo)', () => {
    expect(computeValueArea([10, 10], 0)).toEqual({ top: 0, bottom: 0 })
  })

  it('crece eligiendo el vecino de mayor volumen y para si lo elegido supera el objetivo', () => {
    // total 140 → objetivo 98: POC 60 + arriba 30 (empate con abajo, misma
    // distancia → arriba) = 90; abajo 30 ya no cabe (90 + 30 = 120 > 98) →
    // se cierra con la fila 3 incluida y el límite inferior aún en el POC.
    expect(computeValueArea([10, 30, 60, 30, 10], 70)).toEqual({ top: 3, bottom: 2 })
  })

  it('en empate de volumen elige la fila más cercana al POC', () => {
    // Objetivo 16: primer empate a distancia 1/1 → arriba (4→ top 3);
    // segundo empate (2/1) → abajo, más cercana al POC → bottom 1.
    expect(computeValueArea([1, 3, 10, 3, 3], 80)).toEqual({ top: 3, bottom: 1 })
  })

  it('a distancia de empate elige la fila de arriba', () => {
    // Objetivo 13: POC 10 + arriba 3 (empate a distancia 1/1 → arriba) llega a 13.
    expect(computeValueArea([1, 3, 10, 3, 3], 65)).toEqual({ top: 3, bottom: 2 })
  })
})
