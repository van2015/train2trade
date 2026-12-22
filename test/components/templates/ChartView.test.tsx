import { act, render, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { MarketDataProvider, TimeRange } from '@/api/marketDataProvider'
import { ChartView } from '@/components/templates/ChartView'
import type { VolumeProfileSpec } from '@/components/utils/volumeProfileData'
import { Candle } from '@/domain/candles/candle'
import { Timeframe } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import { chartWindowStub } from '../../support/windows'
import { fakeRepository } from '../../support/repository'
import { fakeProvider } from '../../support/provider'
import { smaCrossSpec } from '../../support/specs'

const MINUTE = Timeframe.MINUTE.ms
/** Hora epoch alineada a la rejilla de 1m (como las de Binance). */
const T0 = 1_700_002_800_000
const SPEC: VolumeProfileSpec = {
  id: 'vp1',
  from: T0,
  to: T0 + 2 * MINUTE,
  toExclusive: T0 + 3 * MINUTE,
}

function candle(time: number): Candle {
  return Candle.from({ time, open: 90, high: 110, low: 80, close: 100, volume: 42 })
}

/** Proveedor que sirve velas de 1m para el rango pedido (lo que pide un perfil corto). */
function minuteProvider() {
  return fakeProvider({
    getCandles: vi.fn<MarketDataProvider['getCandles']>(async (_i, _t, range?: TimeRange) => {
      const { from, to } = range ?? {}
      if (from === undefined || to === undefined) return []
      const count = Math.floor((to - from) / MINUTE) + 1
      return Array.from({ length: count }, (_, index) =>
        Candle.from({
          time: from + index * MINUTE,
          open: 90,
          high: 110,
          low: 80,
          close: 100,
          volume: 42,
        }),
      )
    }),
  })
}

function sourceOf(provider: ReturnType<typeof minuteProvider>) {
  return { instrument: Instrument.of('BTC', 'USDT'), repository: fakeRepository(), provider }
}

describe('ChartView — serie fina de perfiles (plan frvp-lower-timeframe)', () => {
  const window = chartWindowStub({
    candles: [candle(T0), candle(T0 + MINUTE), candle(T0 + 2 * MINUTE)],
  })

  it('la pestaña Gráfico activa descarga la temporalidad de cálculo de sus perfiles', async () => {
    const provider = minuteProvider()
    const source = sourceOf(provider)

    render(
      <ChartView
        active
        window={window}
        editingSpec={null}
        source={source}
        drawings={{ profiles: [SPEC] }}
      />,
    )

    await waitFor(() => expect(provider.getCandles).toHaveBeenCalled())
    const [, timeframe] = provider.getCandles.mock.calls[0] ?? []
    expect(timeframe).toBe(Timeframe.MINUTE)
    // Deja terminar la pasada (guardado + lectura + `setSeries`) dentro de act.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
  })

  it('con la pestaña oculta no se descarga nada', () => {
    const provider = minuteProvider()

    render(
      <ChartView
        active={false}
        window={window}
        editingSpec={null}
        source={sourceOf(provider)}
        drawings={{ profiles: [SPEC] }}
      />,
    )

    expect(provider.getCandles).not.toHaveBeenCalled()
  })

  it('con el editor de estrategias abierto no se descarga nada', () => {
    const provider = minuteProvider()

    render(
      <ChartView
        active
        window={window}
        editingSpec={smaCrossSpec()}
        source={sourceOf(provider)}
        drawings={{ profiles: [SPEC] }}
      />,
    )

    expect(provider.getCandles).not.toHaveBeenCalled()
  })
})
