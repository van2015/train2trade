import { LineStyle, type IPriceLine, type ISeriesApi } from 'lightweight-charts'
import type { PriceAlert } from '@/domain/alerts/priceAlert'
import { CHART_COLORS } from '@/components/utils/chartColors'

/**
 * Sincroniza las líneas de precio de las alertas (plan `price-alerts-plan.md`,
 * D8): una línea discontinua por alerta **activa** —con su precio en el eje—;
 * las disparadas o eliminadas se retiran. Mismo patrón que `syncLastPriceLine`:
 * se crea con la serie y muere con ella. Devuelve el mapa vivo para encadenar.
 */
export function syncAlertLines(
  series: ISeriesApi<'Candlestick'>,
  current: Map<string, IPriceLine>,
  alerts: readonly PriceAlert[],
): Map<string, IPriceLine> {
  for (const [id, line] of current) {
    const stillActive = alerts.some((alert) => alert.id === id && alert.status === 'active')
    if (stillActive) continue
    series.removePriceLine(line)
    current.delete(id)
  }

  for (const alert of alerts) {
    if (alert.status !== 'active' || current.has(alert.id)) continue
    current.set(
      alert.id,
      series.createPriceLine({
        price: alert.price,
        color: CHART_COLORS.alert,
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: 'Alerta',
      }),
    )
  }

  return current
}
