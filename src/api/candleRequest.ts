import { Timeframe } from '@/domain/candles/timeframe'

/**
 * Velas que cubre el rango para un timeframe (máx. `pageSize`, el tope de
 * página que declara el proveedor); rango invertido → error.
 */
export function candleLimitForRange(
  startMs: number,
  endMs: number,
  timeframe: Timeframe,
  pageSize: number,
): number {
  if (!(startMs < endMs)) {
    throw new RangeError('Rango de fechas inválido: start debe ser estrictamente menor que end')
  }
  const limit = Math.floor((endMs - startMs) / timeframe.ms) + 1
  return Math.min(limit, pageSize)
}
