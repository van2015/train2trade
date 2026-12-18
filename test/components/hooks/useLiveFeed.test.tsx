import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MarketDataError } from '@/api/marketDataProvider'
import { useLiveFeed } from '@/components/hooks/useLiveFeed'
import { Candle } from '@/domain/candles/candle'
import { Timeframe } from '@/domain/candles/timeframe'
import { Instrument } from '@/domain/instruments/instrument'
import type { ProviderId } from '@/domain/providers/providerId'
import { fakeProvider } from '../../support/provider'

const BTC = Instrument.of('BTC', 'USDT')
const HOUR = Timeframe.HOUR
const FROM = 1_700_000_000_000

function candle(time: number, close = 100): Candle {
  return Candle.from({ time, open: close, high: close, low: close, close, volume: 1 })
}

/** Suscripción capturada por el fake de `streamCandles`. */
interface Subscription {
  providerId: ProviderId
  instrument: Instrument
  timeframe: Timeframe
  onUpdate: (candle: Candle) => void
  onError: (error: MarketDataError) => void
  cancelled: boolean
}

/** Proveedor fake cuyo `streamCandles` registra las suscripciones. */
function streamProvider() {
  const subscriptions: Subscription[] = []
  const provider = fakeProvider({
    streamCandles: (instrument, timeframe, onUpdate, onError) => {
      const subscription: Subscription = {
        providerId: provider.id,
        instrument,
        timeframe,
        onUpdate,
        onError: onError ?? (() => undefined),
        cancelled: false,
      }
      subscriptions.push(subscription)
      return () => {
        subscription.cancelled = true
      }
    },
  })
  return { provider, subscriptions }
}

/** Hook con repository y reload espiados. */
function renderFeed(options: {
  enabled: boolean
  timeframe?: Timeframe
  onTick?: (candle: Candle) => void
}) {
  const { provider, subscriptions } = streamProvider()
  const save = vi.fn(async () => undefined)
  const reload = vi.fn()
  const onError = vi.fn()
  const utils = renderHook(
    ({ enabled, timeframe }: { enabled: boolean; timeframe: Timeframe }) =>
      useLiveFeed({
        enabled,
        provider,
        instrument: BTC,
        timeframe,
        repository: { save },
        reload,
        onError,
        onTick: options.onTick,
      }),
    { initialProps: { enabled: options.enabled, timeframe: options.timeframe ?? HOUR } },
  )
  return { ...utils, subscriptions, save, reload, onError, provider }
}

/** Mascarar `document.hidden` (jsdom lo fija en false) y restaurarlo al salir. */
function withHidden(hidden: boolean, body: () => void): void {
  Object.defineProperty(document, 'hidden', { value: hidden, configurable: true })
  try {
    body()
  } finally {
    Object.defineProperty(document, 'hidden', { value: false, configurable: true })
  }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('useLiveFeed', () => {
  it('deshabilitado no suscribe nada (D5)', () => {
    const { subscriptions } = renderFeed({ enabled: false })

    expect(subscriptions).toHaveLength(0)
  })

  it('un proveedor sin streamCandles no hace nada, en silencio (D6)', () => {
    const save = vi.fn(async () => undefined)
    const { rerender } = renderHook(() =>
      useLiveFeed({
        enabled: true,
        provider: fakeProvider(),
        instrument: BTC,
        timeframe: HOUR,
        repository: { save },
        reload: vi.fn(),
        onError: vi.fn(),
      }),
    )

    expect(save).not.toHaveBeenCalled()
    rerender()
    expect(save).not.toHaveBeenCalled()
  })

  it('habilitado suscribe el par y el timeframe activos', () => {
    const { subscriptions } = renderFeed({ enabled: true })

    expect(subscriptions).toHaveLength(1)
    expect(subscriptions[0]?.instrument).toBe(BTC)
    expect(subscriptions[0]?.timeframe).toBe(HOUR)
    expect(subscriptions[0]?.cancelled).toBe(false)
  })

  it('coalesza varios mensajes en un solo save+reload con el último (D10)', async () => {
    vi.useFakeTimers()
    const { subscriptions, save, reload } = renderFeed({ enabled: true })
    const first = candle(FROM, 100)
    const second = candle(FROM, 101)
    const third = candle(FROM, 102)

    act(() => {
      subscriptions[0]?.onUpdate(first)
      subscriptions[0]?.onUpdate(second)
      subscriptions[0]?.onUpdate(third)
    })
    expect(save).not.toHaveBeenCalled() // aún dentro de la ventana de 1 s

    await act(async () => {
      vi.advanceTimersByTime(1000)
    })

    expect(save).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenCalledWith(BTC, HOUR, [third])
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('varias tandas de mensajes producen varios guardados', async () => {
    vi.useFakeTimers()
    const { subscriptions, save, reload } = renderFeed({ enabled: true })

    act(() => subscriptions[0]?.onUpdate(candle(FROM, 100)))
    await act(async () => {
      vi.advanceTimersByTime(1000)
    })
    act(() => subscriptions[0]?.onUpdate(candle(FROM, 200)))
    await act(async () => {
      vi.advanceTimersByTime(1000)
    })

    expect(save).toHaveBeenCalledTimes(2)
    expect(reload).toHaveBeenCalledTimes(2)
  })

  it('cambiar de timeframe cancela la anterior y suscribe la nueva', () => {
    const { subscriptions, rerender } = renderFeed({ enabled: true })

    rerender({ enabled: true, timeframe: Timeframe.DAY })

    expect(subscriptions).toHaveLength(2)
    expect(subscriptions[0]?.cancelled).toBe(true)
    expect(subscriptions[1]?.timeframe).toBe(Timeframe.DAY)
    expect(subscriptions[1]?.cancelled).toBe(false)
  })

  it('deshabilitar cancela la suscripción (D5)', () => {
    const { subscriptions, rerender } = renderFeed({ enabled: true })

    rerender({ enabled: false, timeframe: HOUR })

    expect(subscriptions[0]?.cancelled).toBe(true)
  })

  it('un error del stream llega a onError sin romper el hook', () => {
    const { subscriptions, onError } = renderFeed({ enabled: true })
    const error = new MarketDataError('suscripción rechazada')

    act(() => subscriptions[0]?.onError(error))

    expect(onError).toHaveBeenCalledWith(error)
  })

  it('un guardado fallido llega a onError y no llama a reload', async () => {
    vi.useFakeTimers()
    const save = vi.fn(async () => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    const reload = vi.fn()
    const onError = vi.fn()
    const { provider, subscriptions } = streamProvider()
    renderHook(() =>
      useLiveFeed({
        enabled: true,
        provider,
        instrument: BTC,
        timeframe: HOUR,
        repository: { save },
        reload,
        onError,
      }),
    )

    act(() => subscriptions[0]?.onUpdate(candle(FROM)))
    await act(async () => {
      vi.advanceTimersByTime(1000)
    })

    expect(onError).toHaveBeenCalledTimes(1)
    expect(reload).not.toHaveBeenCalled()
  })

  it('al desmontar se descarta el mensaje pendiente sin guardar', () => {
    vi.useFakeTimers()
    const { subscriptions, save, unmount } = renderFeed({ enabled: true })

    act(() => subscriptions[0]?.onUpdate(candle(FROM)))
    unmount()
    act(() => {
      vi.advanceTimersByTime(5000)
    })

    expect(save).not.toHaveBeenCalled()
    expect(subscriptions[0]?.cancelled).toBe(true)
  })

  it('un error de red del stream no tumba el render', () => {
    const { subscriptions, onError } = renderFeed({ enabled: true })

    act(() => subscriptions[0]?.onError(new MarketDataError('red caída')))

    expect(onError).toHaveBeenCalledTimes(1)
  })

  // Plan `alerts-background-plan.md`: D1/D2/D4.
  describe('onTick y coalescer con la página oculta', () => {
    it('onTick recibe el mensaje antes del coalescer (D2)', () => {
      vi.useFakeTimers()
      const onTick = vi.fn()
      const { subscriptions, save } = renderFeed({ enabled: true, onTick })
      const tick = candle(FROM, 105)

      act(() => subscriptions[0]?.onUpdate(tick))

      // Sincrónico: sin avanzar timers el tick ya llegó al evaluador.
      expect(onTick).toHaveBeenCalledWith(tick)
      expect(save).not.toHaveBeenCalled()

      act(() => {
        vi.advanceTimersByTime(1000)
      })
      expect(save).toHaveBeenCalledTimes(1)
    })

    it('onTick no se invoca tras cancelar la suscripción', () => {
      const onTick = vi.fn()
      const { subscriptions, rerender } = renderFeed({ enabled: true, onTick })
      const subscription = subscriptions[0]

      rerender({ enabled: false, timeframe: HOUR })
      act(() => subscription?.onUpdate(candle(FROM, 120)))

      expect(subscription?.cancelled).toBe(true)
      expect(onTick).not.toHaveBeenCalled()
    })

    it('con la página oculta el coalescer se estira a 10 s (D4)', () => {
      vi.useFakeTimers()
      const { subscriptions, save } = renderFeed({ enabled: true })

      withHidden(true, () => {
        act(() => subscriptions[0]?.onUpdate(candle(FROM)))
        act(() => {
          vi.advanceTimersByTime(9_999)
        })
        expect(save).not.toHaveBeenCalled()
        act(() => {
          vi.advanceTimersByTime(1)
        })
        expect(save).toHaveBeenCalledTimes(1)
      })
    })

    it('a la vista visible el coalescer sigue en 1 s (D4)', () => {
      vi.useFakeTimers()
      const { subscriptions, save } = renderFeed({ enabled: true })

      act(() => subscriptions[0]?.onUpdate(candle(FROM)))
      act(() => {
        vi.advanceTimersByTime(999)
      })
      expect(save).not.toHaveBeenCalled()
      act(() => {
        vi.advanceTimersByTime(1)
      })
      expect(save).toHaveBeenCalledTimes(1)
    })
  })
})
