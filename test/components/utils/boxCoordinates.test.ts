import { describe, expect, it } from 'vitest'
import { boxGeometry } from '@/components/utils/boxDrawing'
import {
  BOX_HANDLE_PX,
  BOX_HIT_TOLERANCE_PX,
  boxAt,
  boxHandleAt,
  boxRect,
  type BoxCoordinates,
} from '@/components/utils/boxCoordinates'
import { profileTime as time } from '../../support/candles'

const corner = (t: number, price: number) => ({ time: time(t), price })

/** Conversión lineal: 1 px por vela y `300 − precio` (panel de 300 px). */
const coords: BoxCoordinates = {
  timeToX: (ms) => (ms - time(0)) / 60_000,
  priceToY: (price) => 300 - price,
}

describe('boxRect', () => {
  it('convierte la geometría a px normalizados', () => {
    expect(boxRect(boxGeometry(corner(2, 60), corner(0, 90)), coords)).toEqual({
      x: 0,
      y: 210,
      width: 2,
      height: 30,
    })
  })

  it('calla si el chart no conoce el tiempo o el precio', () => {
    expect(
      boxRect(boxGeometry(corner(1, 60), corner(0, 90)), { ...coords, timeToX: () => null }),
    ).toBeNull()
    expect(
      boxRect(boxGeometry(corner(1, 60), corner(0, 90)), { ...coords, priceToY: () => null }),
    ).toBeNull()
  })
})

describe('boxAt', () => {
  const targets = [
    { id: 'box1', rect: { x: 0, y: 0, width: 100, height: 100 } },
    { id: 'box2', rect: { x: 50, y: 50, width: 100, height: 100 } },
  ]

  it('selecciona la caja que contiene el punto', () => {
    expect(boxAt(targets, 10, 10)).toBe('box1')
    expect(boxAt(targets, 60, 60)).toBe('box2')
    expect(boxAt(targets, 400, 400)).toBeNull()
  })

  it('con solape gana la última pintada (la de encima)', () => {
    expect(boxAt(targets, 60, 60)).toBe('box2')
    expect(boxAt([...targets].reverse(), 60, 60)).toBe('box1')
  })

  it('admite pulsar en el borde con tolerancia, pero no lejos', () => {
    expect(boxAt(targets, -BOX_HIT_TOLERANCE_PX, 10)).toBe('box1')
    expect(boxAt(targets, -BOX_HIT_TOLERANCE_PX - 1, 10)).toBeNull()
    expect(boxAt(targets, 101, 101)).toBe('box2')
    expect(boxAt(targets, 107, 157)).toBeNull()
  })

  it('sin cajas no hay selección', () => {
    expect(boxAt([], 10, 10)).toBeNull()
  })
})

describe('boxHandleAt', () => {
  const rect = { x: 0, y: 0, width: 100, height: 50 }

  it('distingue las esquinas y los bordes por su centro', () => {
    expect(boxHandleAt(rect, 0, 0)).toBe('top-left')
    expect(boxHandleAt(rect, 100, 0)).toBe('top-right')
    expect(boxHandleAt(rect, 100, 50)).toBe('bottom-right')
    expect(boxHandleAt(rect, 0, 50)).toBe('bottom-left')
    expect(boxHandleAt(rect, 50, 0)).toBe('top')
    expect(boxHandleAt(rect, 100, 25)).toBe('right')
    expect(boxHandleAt(rect, 50, 50)).toBe('bottom')
    expect(boxHandleAt(rect, 0, 25)).toBe('left')
  })

  it('el interior y los puntos lejos no son tiradores', () => {
    expect(boxHandleAt(rect, 50, 25)).toBeNull()
    expect(boxHandleAt(rect, 5, 0)).toBeNull()
    expect(boxHandleAt(rect, 120, 0)).toBeNull()
  })

  it('en una caja pequeña las esquinas mandan sobre los bordes', () => {
    const small = { x: 0, y: 0, width: BOX_HANDLE_PX, height: BOX_HANDLE_PX }

    expect(boxHandleAt(small, BOX_HANDLE_PX, 0)).toBe('top-right')
  })
})
