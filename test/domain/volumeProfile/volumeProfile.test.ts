import { describe, expect, it } from 'vitest'
import {
  buildVolumeProfile,
  DEFAULT_VALUE_AREA_PCT,
  InvalidProfileRangeError,
  InvalidRowsError,
  InvalidValueAreaPctError,
} from '@/domain/volumeProfile/volumeProfile'
import { profileCandle, profileTime as time } from '../../support/candles'

describe('buildVolumeProfile', () => {
  describe('reparto de volumen', () => {
    it('reparte la vela proporcionalmente al solape de cada fila', () => {
      // Rango [0, 100] en 2 filas (0–50 y 50–100); la vela 40–60 solapa 10 de cada fila.
      const candles = [profileCandle(0, 40, 60, 10)]
      const profile = buildVolumeProfile(candles, { from: time(0), to: time(0), rows: 2 })

      expect(profile.rows.map((row) => row.volume)).toEqual([5, 5])
      expect(profile.totalVolume).toBe(10)
      expect(profile.minPrice).toBe(40)
      expect(profile.maxPrice).toBe(60)
      expect(profile.candleCount).toBe(1)
    })

    it('una vela que abarca todo el rango se reparte por igual entre todas las filas', () => {
      const candles = [profileCandle(0, 0, 100, 90)]
      const profile = buildVolumeProfile(candles, { from: time(0), to: time(0), rows: 3 })

      expect(profile.rows).toHaveLength(3)
      for (const row of profile.rows) expect(row.volume).toBeCloseTo(30, 9)
      expect(profile.rows[0]?.priceFrom).toBe(0)
      expect(profile.rows[2]?.priceTo).toBeCloseTo(100, 9)
    })

    it('la suma de las filas es el volumen total del rango', () => {
      const candles = [
        profileCandle(0, 0, 100, 7),
        profileCandle(1, 25, 75, 13),
        profileCandle(2, 60, 140, 5),
      ]
      const profile = buildVolumeProfile(candles, { from: time(0), to: time(2), rows: 7 })

      const sum = profile.rows.reduce((total, row) => total + row.volume, 0)
      expect(sum).toBeCloseTo(profile.totalVolume, 9)
      expect(profile.totalVolume).toBe(25)
    })

    it('una vela sin rango de precios (high === low) va entera a su fila', () => {
      // Rango [0, 100] en 2 filas; la vela plana en 50 cae en la fila superior.
      const candles = [profileCandle(0, 0, 100, 10), profileCandle(1, 50, 50, 7)]
      const profile = buildVolumeProfile(candles, { from: time(0), to: time(1), rows: 2 })

      expect(profile.rows.map((row) => row.volume)).toEqual([5, 12])
    })

    it('si todo el rango es un solo precio devuelve una única fila con el volumen total', () => {
      const candles = [profileCandle(0, 50, 50, 7), profileCandle(1, 50, 50, 3)]
      const profile = buildVolumeProfile(candles, { from: time(0), to: time(1), rows: 24 })

      expect(profile.rows).toHaveLength(1)
      expect(profile.rows[0]).toEqual({
        priceFrom: 50,
        priceTo: 50,
        volume: 10,
        upVolume: 0,
        downVolume: 10,
      })
      expect(profile.poc).toBe(50)
    })

    it('ignora las velas fuera del rango (límites inclusivos por tiempo)', () => {
      const candles = [
        profileCandle(0, 0, 100, 100),
        profileCandle(1, 0, 100, 3),
        profileCandle(2, 0, 100, 100),
      ]
      const profile = buildVolumeProfile(candles, { from: time(1), to: time(1), rows: 2 })

      expect(profile.candleCount).toBe(1)
      expect(profile.totalVolume).toBe(3)
    })
  })

  describe('up/down', () => {
    it('close > open reparte a upVolume y close <= open a downVolume', () => {
      const candles = [
        profileCandle(0, 0, 30, 10, true), // alcista → fila 0 (solapa solo 0–30)
        profileCandle(1, 30, 60, 70, true), // alcista → fila 1
        profileCandle(2, 60, 90, 20, false), // bajista → fila 2
      ]
      const profile = buildVolumeProfile(candles, { from: time(0), to: time(2), rows: 3 })

      expect(profile.rows.map((row) => row.upVolume)).toEqual([10, 70, 0])
      expect(profile.rows.map((row) => row.downVolume)).toEqual([0, 0, 20])
    })

    it('up + down = volume en cada fila', () => {
      const candles = [
        profileCandle(0, 0, 100, 7, true),
        profileCandle(1, 0, 100, 13, false),
        profileCandle(2, 0, 100, 5, true),
      ]
      const profile = buildVolumeProfile(candles, { from: time(0), to: time(2), rows: 5 })

      for (const row of profile.rows) {
        expect(row.upVolume + row.downVolume).toBeCloseTo(row.volume, 9)
      }
    })
  })

  describe('POC y value area', () => {
    // Tres velas de rango disjunto: filas [10, 70, 20] sobre [0, 90] en 3 filas.
    const candles = [
      profileCandle(0, 0, 30, 10),
      profileCandle(1, 30, 60, 70),
      profileCandle(2, 60, 90, 20),
    ]
    const from = time(0)
    const to = time(2)

    it('el POC es la fila de mayor volumen (precio medio de la fila)', () => {
      const profile = buildVolumeProfile(candles, { from, to, rows: 3 })

      expect(profile.poc).toBe(45)
    })

    it('VAH y VAL son los bordes de la value area (70% exacto → solo el POC)', () => {
      const profile = buildVolumeProfile(candles, { from, to, rows: 3 })

      expect(profile.vah).toBe(60)
      expect(profile.val).toBe(30)
    })

    it('el porcentaje por defecto es 70', () => {
      const explicit = buildVolumeProfile(candles, { from, to, rows: 3, valueAreaPct: 70 })
      const defaulted = buildVolumeProfile(candles, { from, to, rows: 3 })

      expect(defaulted).toEqual(explicit)
      expect(DEFAULT_VALUE_AREA_PCT).toBe(70)
    })

    it('con un porcentaje mayor la value area crece hacia la fila de mayor volumen vecina', () => {
      // Objetivo 95: añade la fila 2 (20; 90 ≤ 95) y la fila 0 (10; 100 > 95) no cabe.
      const profile = buildVolumeProfile(candles, { from, to, rows: 3, valueAreaPct: 95 })

      expect(profile.vah).toBe(90)
      expect(profile.val).toBe(30)
    })
  })

  describe('validación', () => {
    const candles = [profileCandle(0, 0, 100, 1)]
    const range = { from: time(0), to: time(0) }

    it('rows que no sea un entero >= 1 lanza InvalidRowsError', () => {
      for (const rows of [0, -3, 1.5]) {
        expect(() => buildVolumeProfile(candles, { ...range, rows })).toThrowError(InvalidRowsError)
      }
    })

    it('valueAreaPct fuera de [0, 100] lanza InvalidValueAreaPctError', () => {
      for (const valueAreaPct of [-1, 101, Number.NaN]) {
        expect(() =>
          buildVolumeProfile(candles, { ...range, rows: 10, valueAreaPct }),
        ).toThrowError(InvalidValueAreaPctError)
      }
    })

    it('from > to lanza InvalidProfileRangeError', () => {
      expect(() => buildVolumeProfile(candles, { from: time(0), to: 1, rows: 10 })).toThrowError(
        InvalidProfileRangeError,
      )
    })

    it('rango sin velas lanza InvalidProfileRangeError', () => {
      expect(() =>
        buildVolumeProfile(candles, { from: time(50), to: time(60), rows: 10 }),
      ).toThrowError(InvalidProfileRangeError)
    })

    it('los errores fijan this.name', () => {
      let caught: unknown
      try {
        buildVolumeProfile(candles, { ...range, rows: 0 })
      } catch (error) {
        caught = error
      }

      expect(caught).toBeInstanceOf(InvalidRowsError)
      expect((caught as Error).name).toBe('InvalidRowsError')
    })
  })

  describe('determinismo', () => {
    const candles = [
      profileCandle(0, 0, 30, 10),
      profileCandle(1, 30, 60, 70),
      profileCandle(2, 60, 90, 20),
    ]

    it('mismo input → mismo perfil', () => {
      const params = { from: time(0), to: time(2), rows: 12 }

      expect(buildVolumeProfile(candles, params)).toEqual(buildVolumeProfile(candles, params))
    })

    it('el orden de entrada de las velas no cambia el perfil', () => {
      const params = { from: time(0), to: time(2), rows: 12 }

      expect(buildVolumeProfile([...candles].reverse(), params)).toEqual(
        buildVolumeProfile(candles, params),
      )
    })
  })
})
