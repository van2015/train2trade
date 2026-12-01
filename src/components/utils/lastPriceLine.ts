import {
  LineStyle,
  type CreatePriceLineOptions,
  type IPriceLine,
  type ISeriesApi,
} from 'lightweight-charts'
import type { Candle } from '@/domain/candles/candle'
import { CHART_COLORS } from '@/components/utils/chartColors'

/**
 * Sincroniza la línea punteada del precio actual (cierre de la última vela
 * cargada) sobre la serie de velas, con su etiqueta en el eje derecho: se crea
 * con la primera serie, se actualiza de precio y color (según el sentido de la
 * última vela, igual que la leyenda) con cada actualización y se retira cuando
 * no hay velas. Devuelve la línea viva para encadenar.
 */
export function syncLastPriceLine(
  series: ISeriesApi<'Candlestick'>,
  current: IPriceLine | null,
  candles: readonly Candle[],
): IPriceLine | null {
  const last = candles[candles.length - 1]
  if (last === undefined) {
    if (current !== null) series.removePriceLine(current)
    return null
  }

  const options: CreatePriceLineOptions = {
    price: last.close,
    color: last.isBullish ? CHART_COLORS.up : CHART_COLORS.down,
    lineWidth: 1,
    lineStyle: LineStyle.Dotted,
    axisLabelVisible: true,
    title: '',
  }
  if (current === null) return series.createPriceLine(options)
  current.applyOptions(options)
  return current
}
