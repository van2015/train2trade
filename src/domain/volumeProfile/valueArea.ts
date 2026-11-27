/**
 * Índice del primer máximo (los empates resuelven al índice más bajo). En un
 * perfil de volumen es la fila de precio más bajo entre las de volumen máximo
 * (regla de desempate del POC, documentada en `frvp-plan.md`).
 */
export function indexOfMax(values: readonly number[]): number {
  let best = 0
  for (let index = 1; index < values.length; index += 1) {
    if ((values[index] as number) > (values[best] as number)) best = index
  }
  return best
}

export interface ValueAreaBounds {
  /** Índice de la fila más alta incluida en la value area (VAH). */
  top: number
  /** Índice de la fila más baja incluida en la value area (VAL). */
  bottom: number
}

/**
 * Value area estilo TradingView: parte del POC (fila de mayor volumen) y añade
 * el vecino inmediato de arriba o de abajo eligiendo siempre el de **mayor
 * volumen**, hasta alcanzar `Σ volumen × valueAreaPct / 100`; si la fila
 * elegida superaría el objetivo, la value area queda cerrada. Desempates: fila
 * más cercana al POC y, a distancia igual, la de arriba.
 *
 * Los índices son posiciones en `volumes` (filas ordenadas de menor a mayor
 * precio). Precondiciones: `volumes` no vacío y `valueAreaPct` en `[0, 100]`
 * (los valida `buildVolumeProfile`).
 */
export function computeValueArea(
  volumes: readonly number[],
  valueAreaPct: number,
): ValueAreaBounds {
  const poc = indexOfMax(volumes)
  let top = poc
  let bottom = poc
  let accumulated = volumes[poc] as number

  let total = 0
  for (const volume of volumes) total += volume
  const target = (total * valueAreaPct) / 100

  while (accumulated < target) {
    const above = top + 1 < volumes.length ? top + 1 : null
    const below = bottom - 1 >= 0 ? bottom - 1 : null
    if (above === null && below === null) break

    const chosen = chooseSide(volumes, above, below, poc)
    const volume = volumes[chosen] as number
    if (accumulated + volume > target) break

    accumulated += volume
    if (chosen === above) top = chosen
    else bottom = chosen
  }

  return { top, bottom }
}

/** Elige entre el candidato de arriba y el de abajo (mayor volumen; desempates en `poc`). */
function chooseSide(
  volumes: readonly number[],
  above: number | null,
  below: number | null,
  poc: number,
): number {
  if (above === null) return below as number
  if (below === null) return above

  const volumeAbove = volumes[above] as number
  const volumeBelow = volumes[below] as number
  if (volumeAbove > volumeBelow) return above
  if (volumeBelow > volumeAbove) return below
  return above - poc <= poc - below ? above : below
}
