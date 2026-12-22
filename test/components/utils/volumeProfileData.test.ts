import { describe, expect, it } from 'vitest'
import { Candle } from '@/domain/candles/candle'
import {
  buildProfileRender,
  DEFAULT_VOLUME_PROFILE_SETTINGS,
  VolumeProfileSettings,
} from '@/components/utils/volumeProfileData'
import { profileCandle, profileTime as time } from '../../support/candles'

function settings(patch: Partial<VolumeProfileSettings> = {}): VolumeProfileSettings {
  return { ...DEFAULT_VOLUME_PROFILE_SETTINGS, ...patch }
}

/** Vela "fina" (tiempo fuera de la rejilla de minutos) para la cola del rango. */
function fineCandle(timeMs: number, high: number): Candle {
  return Candle.from({ time: timeMs, open: 1, high, low: 1, close: 2, volume: 5 })
}

const SPEC = { id: 'p1', from: time(0), to: time(2), toExclusive: time(3) }

describe('buildProfileRender', () => {
  // Tres velas de rango disjunto sobre [0, 90] en 3 filas: volúmenes [10, 70, 20].
  const candles = [
    profileCandle(0, 0, 30, 10),
    profileCandle(1, 30, 60, 70),
    profileCandle(2, 60, 90, 20, false),
  ]

  it('devuelve null si el rango no tiene velas (no lanza)', () => {
    const spec = { id: 'p1', from: time(50), to: time(60), toExclusive: time(61) }

    expect(buildProfileRender(candles, spec, settings())).toBeNull()
  })

  it('recorta el tramo sin velas y conserva el rango del usuario', () => {
    // Inicio antes de la primera vela: solo entran las velas 0 y 1 (hasta 60).
    const render = buildProfileRender(
      candles,
      { id: 'p1', from: time(-3), to: time(1), toExclusive: time(2) },
      settings(),
    )

    expect(render).not.toBeNull()
    expect(render?.maxPrice).toBe(60)
    expect(render?.from).toBe(time(-3))
  })

  describe('periodo [from, toExclusive)', () => {
    it('incluye las velas que abren dentro de la última vela ancla (la cola)', () => {
      // La vela fina abre a mitad del periodo de la vela ancla `time(2)`.
      const fine = [profileCandle(0, 0, 10, 5), fineCandle(time(2) + 30_000, 500)]

      const render = buildProfileRender(fine, SPEC, settings({ rows: 2 }))

      expect(render?.maxPrice).toBe(500)
    })

    it('la vela que abre en toExclusive queda fuera del perfil', () => {
      const fine = [profileCandle(0, 0, 10, 5), fineCandle(time(3), 900)]

      const render = buildProfileRender(fine, SPEC, settings({ rows: 2 }))

      expect(render?.maxPrice).toBe(10)
    })

    it('en la serie del propio ancla el resultado es el de siempre (to inclusive)', () => {
      const render = buildProfileRender(candles, SPEC, settings({ rows: 3 }))

      expect(render?.maxPrice).toBe(90)
      expect(render?.bars).toHaveLength(3)
    })
  })

  it('devuelve null si los ajustes son inválidos (no lanza)', () => {
    expect(buildProfileRender(candles, SPEC, settings({ rows: 0 }))).toBeNull()
    expect(buildProfileRender(candles, SPEC, settings({ valueAreaPct: 120 }))).toBeNull()
  })

  it('construye el render con las filas del dominio y los ajustes copiados', () => {
    const render = buildProfileRender(
      candles,
      SPEC,
      settings({ rows: 3, widthPct: 60, placement: 'right', mode: 'delta', showBox: false }),
    )

    expect(render).not.toBeNull()
    expect(render?.id).toBe('p1')
    expect(render?.from).toBe(time(0))
    expect(render?.to).toBe(time(2))
    expect(render?.minPrice).toBe(0)
    expect(render?.maxPrice).toBe(90)
    expect(render?.bars).toHaveLength(3)
    expect(render?.mode).toBe('delta')
    expect(render?.widthPct).toBe(60)
    expect(render?.placement).toBe('right')
    expect(render?.showBox).toBe(false)
  })

  it('las líneas van ordenadas con el POC encima y respetan los flags', () => {
    const all = buildProfileRender(candles, SPEC, settings({ rows: 3 }))
    expect(all?.lines.map((line) => line.kind)).toEqual(['vah', 'val', 'poc'])

    const noPoc = buildProfileRender(candles, SPEC, settings({ rows: 3, showPoc: false }))
    expect(noPoc?.lines.map((line) => line.kind)).toEqual(['vah', 'val'])

    const onlyPoc = buildProfileRender(
      candles,
      SPEC,
      settings({ rows: 3, showVah: false, showVal: false }),
    )
    expect(onlyPoc?.lines.map((line) => line.kind)).toEqual(['poc'])

    const none = buildProfileRender(
      candles,
      SPEC,
      settings({ rows: 3, showPoc: false, showVah: false, showVal: false }),
    )
    expect(none?.lines).toEqual([])
  })

  it('valueAreaPct de los ajustes llega al dominio (VAH/VAL cambian)', () => {
    const tight = buildProfileRender(candles, SPEC, settings({ rows: 3, valueAreaPct: 70 }))
    const wide = buildProfileRender(candles, SPEC, settings({ rows: 3, valueAreaPct: 95 }))

    expect(tight?.lines.find((line) => line.kind === 'vah')?.price).toBe(60)
    expect(wide?.lines.find((line) => line.kind === 'vah')?.price).toBe(90)
  })

  describe('normalización de las barras', () => {
    it('en modo total el peso es el volumen relativo al máximo (1 en la fila mayor)', () => {
      const render = buildProfileRender(candles, SPEC, settings({ rows: 3 }))

      expect(render?.bars.map((bar) => bar.weight)).toEqual([1 / 7, 1, 2 / 7])
    })

    it('en modo updown el peso es el volumen total y upShare reparte la fila', () => {
      const render = buildProfileRender(candles, SPEC, settings({ rows: 3, mode: 'updown' }))

      expect(render?.bars.map((bar) => bar.weight)).toEqual([1 / 7, 1, 2 / 7])
      expect(render?.bars.map((bar) => bar.upShare)).toEqual([1, 1, 0])
    })

    it('en modo delta el peso es |up − down| relativo al mayor delta', () => {
      // Filas [0,50) y [50,100): deltas +40 (alcista 10 + alcista 60/2) y 0 (bajista 30 + 30).
      const mixed = [
        profileCandle(0, 0, 50, 10),
        profileCandle(1, 50, 100, 30, false),
        profileCandle(2, 0, 100, 60),
      ]
      const delta = buildProfileRender(mixed, SPEC, settings({ rows: 2, mode: 'delta' }))
      const total = buildProfileRender(mixed, SPEC, settings({ rows: 2 }))

      expect(delta?.bars.map((bar) => bar.weight)).toEqual([1, 0])
      expect(total?.bars.map((bar) => bar.weight)).toEqual([40 / 60, 1])
      expect(delta?.bars.map((bar) => bar.upShare)).toEqual([1, 0.5])
    })

    it('con todo el volumen a cero los pesos son 0 (sin división por cero)', () => {
      const flat = [profileCandle(0, 0, 100, 0), profileCandle(1, 0, 100, 0)]
      const render = buildProfileRender(flat, SPEC, settings({ rows: 2 }))

      expect(render?.bars.map((bar) => bar.weight)).toEqual([0, 0])
      expect(render?.bars.map((bar) => bar.upShare)).toEqual([0, 0])
    })
  })
})

describe('DEFAULT_VOLUME_PROFILE_SETTINGS', () => {
  it('replica los defaults de TradingView (24 filas, value area 70)', () => {
    expect(DEFAULT_VOLUME_PROFILE_SETTINGS.rows).toBe(24)
    expect(DEFAULT_VOLUME_PROFILE_SETTINGS.valueAreaPct).toBe(70)
    expect(DEFAULT_VOLUME_PROFILE_SETTINGS.mode).toBe('total')
    expect(DEFAULT_VOLUME_PROFILE_SETTINGS.showPoc).toBe(true)
  })
})
