import type { Metrics } from '@/domain/backtest/metrics'

/**
 * Orden único del ranking de runs (§9/§13): descendente por `metric`, `null`
 * al final y **empates estables** (conservan el orden de entrada). No muta la
 * entrada.
 *
 * Vive fuera de `metrics.ts` porque no calcula métricas: es la semántica de
 * ordenación que compara `rankBy` (comparación de experimentos) con los
 * `best`/`worst` de la optimización, con lo que ambos quedan coherentes por
 * construcción.
 */
export function sortByMetricDesc<T extends { metrics: Metrics }>(
  items: readonly T[],
  metric: keyof Metrics,
): readonly T[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const before = a.item.metrics[metric]
      const after = b.item.metrics[metric]

      if (before === null && after === null) return a.index - b.index
      if (before === null) return 1 // nulls al final
      if (after === null) return -1
      if (before === after) return a.index - b.index // empate → orden de entrada
      return after - before // descendente
    })
    .map(({ item }) => item)
}
