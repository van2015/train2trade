import { Fill } from '@/domain/execution/fill'
import { OrderSide } from '@/domain/execution/order'
import { STEP_MS, t0 } from './candles'

/** Tiempo por defecto de `sell`: `t0 + 1 min` (los tests pueden pasarlo). */
const t1 = t0 + STEP_MS

/** Relleno de compra para fixtures (`orderId` estable: `b`). */
export function buy(qty: number, price: number, time = t0, fee = 0): Fill {
  return new Fill({ orderId: 'b', side: OrderSide.Buy, price, qty, fee, time })
}

/** Relleno de venta para fixtures (`orderId` estable: `s`). */
export function sell(qty: number, price: number, time = t1, fee = 0): Fill {
  return new Fill({ orderId: 's', side: OrderSide.Sell, price, qty, fee, time })
}
