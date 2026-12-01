import { Candle } from '@/domain/candles/candle'
import { DomainError, invalidMessage } from '@/domain/errors'
import { feeFor, withSlippage } from '@/domain/execution/costs'
import { Fill } from '@/domain/execution/fill'
import { InvalidOrderError, Order, OrderSide, OrderType } from '@/domain/execution/order'

export interface ExecutionModelConfig {
  /** Desviación del precio de mercado en puntos básicos (0.01%); >= 0. Por defecto 0. */
  slippageBps?: number
  /** Comisión sobre el valor del relleno en puntos básicos; >= 0. Por defecto 0. */
  feeBps?: number
}

/** Relleno market construido **fuera** del ciclo de velas (§6). */
export interface MarketFillSpec {
  orderId: string
  side: OrderSide
  qty: number
  /** Precio de referencia **antes** del slippage (p. ej. el cierre de la última vela). */
  price: number
  /** Tiempo de simulación del relleno. */
  time: number
}

export class InvalidExecutionModelError extends DomainError {
  constructor(reason: string, raw?: unknown) {
    super('InvalidExecutionModelError', invalidMessage('Modelo de ejecución inválido', reason, raw))
  }
}

/**
 * Convierte una orden en un `Fill` dados los datos de mercado (§6).
 * Contrato anti look-ahead: `evaluate` solo recibe la vela con la que se evalúa
 * (la posterior a la decisión) y no tiene acceso a ninguna otra.
 */
export interface ExecutionModel {
  /** Relleno de `order` con `candle`; `null` si la vela no alcanza la orden. */
  evaluate(order: Order, candle: Candle): Fill | null
  /**
   * Relleno **market** al precio indicado, con el mismo sesgo y fee que el
   * relleno normal (compra cara, venta barata): fuente única de costes también
   * fuera del ciclo de velas — cierre opcional al final del backtest (§7A),
   * donde no hay vela siguiente.
   */
  fillMarketAt(spec: MarketFillSpec): Fill
}

/**
 * Ejecución a la apertura de la siguiente vela (decisión cerrada en Fase 3):
 *
 * - **Market**: rellena siempre al `open` desplazado por `slippageBps`
 *   (compra cara, venta barata: el sesgo es siempre contra el usuario).
 * - **Limit**: sin slippage. Si el `open` ya supera el límite rellena al `open`
 *   (mejor precio que el pedido); si no, rellena al límite cuando la vela lo
 *   toca (`open <= límite` en compra, `high >= límite` en venta); si no → `null`.
 * - **fee**: `price * qty * feeBps / 10_000`.
 *
 * Determinista y puro: mismas entradas → mismos resultados (reproducibilidad, §12C).
 */
export class NextOpenExecutionModel implements ExecutionModel {
  readonly slippageBps: number
  readonly feeBps: number

  constructor(config: ExecutionModelConfig = {}) {
    const { slippageBps = 0, feeBps = 0 } = config
    if (typeof slippageBps !== 'number' || !Number.isFinite(slippageBps) || slippageBps < 0) {
      throw new InvalidExecutionModelError(
        'slippageBps debe ser un número finito >= 0',
        slippageBps,
      )
    }
    if (typeof feeBps !== 'number' || !Number.isFinite(feeBps) || feeBps < 0) {
      throw new InvalidExecutionModelError('feeBps debe ser un número finito >= 0', feeBps)
    }
    this.slippageBps = slippageBps
    this.feeBps = feeBps
  }

  /** Config efectiva (defaults ya resueltos): la que realmente aplicó este modelo. */
  get config(): Required<ExecutionModelConfig> {
    return { slippageBps: this.slippageBps, feeBps: this.feeBps }
  }

  evaluate(order: Order, candle: Candle): Fill | null {
    if (!order.isPending) {
      throw new InvalidOrderError('evaluate solo admite órdenes pendientes', order.status)
    }

    if (order.type === OrderType.Market) {
      return this.fillMarketAt({
        orderId: order.id,
        side: order.side,
        qty: order.qty,
        price: candle.open,
        time: candle.time,
      })
    }

    const price = this.limitPrice(order, candle)
    if (price === null) return null
    return this.fillAt(order.id, order.side, order.qty, price, candle.time)
  }

  fillMarketAt(spec: MarketFillSpec): Fill {
    const slippage = spec.side === OrderSide.Buy ? this.slippageBps : -this.slippageBps
    return this.fillAt(
      spec.orderId,
      spec.side,
      spec.qty,
      withSlippage(spec.price, slippage),
      spec.time,
    )
  }

  /** Relleno al precio ya resuelto: la fee es la única regla que queda. */
  private fillAt(orderId: string, side: OrderSide, qty: number, price: number, time: number): Fill {
    return new Fill({ orderId, side, price, qty, fee: feeFor(price * qty, this.feeBps), time })
  }

  private limitPrice(order: Order, candle: Candle): number | null {
    const limit = order.price
    if (limit === null) return null

    if (order.side === 'buy') {
      if (candle.open <= limit) return candle.open
      return candle.low <= limit ? limit : null
    }
    if (candle.open >= limit) return candle.open
    return candle.high >= limit ? limit : null
  }
}
