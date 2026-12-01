import type { IChartApi, ISeriesApi } from 'lightweight-charts'

/** Modos `deltaMode` del evento wheel (valores del spec `DOM_DELTA_*`). */
const DELTA_MODE_LINE = 1
const DELTA_MODE_PAGE = 2

/** Mínimo que se necesita de una serie para convertir y → precio. */
interface PriceAtY {
  coordinateToPrice(price: number): number | null
}

/** Mínimo que se necesita de un panel (`IPaneApi`) para apuntar su eje. */
interface PaneLike {
  getHeight(): number
  getSeries(): readonly PriceAtY[]
  priceScale(priceScaleId: string): { width(): number }
}

/**
 * Rueda sobre la banda del eje de precios (derecha) → zoom **vertical** del
 * panel que toca el cursor: los paneles apilan su propio eje derecho
 * (`priceScale(id, paneIndex)`) —panel 0 = velas, panel 1 = RSI—, igual que al
 * arrastrar. El arrastre del eje ya escala precios, pero la rueda —por defecto
 * de la librería— hace zoom horizontal en todo el chart. Aquí el evento se
 * intercepta en fase de capture antes de que llegue al lienzo (y se corta), y
 * el rango visible de precios del panel se amplía/reduce en torno al precio
 * bajo el cursor —con la y **relativa al panel** (`coordinateToPrice` vive en
 * el espacio del panel)— con el mismo paso por muesca que el zoom temporal
 * (10 %), con `deltaMode` línea/página normalizado como hace la librería.
 * Fuera de la banda la rueda sigue siendo zoom horizontal de la librería.
 *
 * Escalar con `setVisibleRange` deja el autoscale del panel apagado (igual que
 * arrastrar el eje); el doble clic sobre el eje lo restaura.
 */
export function bindPriceScaleWheel(
  container: HTMLElement,
  chart: IChartApi,
  fallbackSeries: ISeriesApi<'Candlestick'>,
): () => void {
  const onWheel = (event: WheelEvent) => {
    if (event.deltaY === 0) return
    const panes = chart.panes()
    const width = widestPriceScale(chart, panes)
    if (width <= 0) return

    const rect = container.getBoundingClientRect()
    if (event.clientX - rect.left < rect.width - width) return

    event.preventDefault()
    event.stopPropagation()

    const y = event.clientY - rect.top
    const pane = paneAt(panes, y)
    const priceScale = chart.priceScale('right', pane.index)
    const range = priceScale.getVisibleRange()
    if (range === null) return

    const factor = 1 + clamp(wheelSteps(event), -1, 1) / 10
    // `coordinateToPrice` vive en el espacio del panel (cada panel tiene su
    // propio lienzo y su escala mide su altura): la y se le pasa relativa al
    // panel, no al chart — para el RSI (panel 1) la diferencia es la altura
    // del panel de velas.
    const anchor =
      anchorPrice(seriesAt(panes, pane.index, fallbackSeries), y - pane.offset) ?? centerOf(range)
    priceScale.setVisibleRange({
      from: anchor - (anchor - range.from) * factor,
      to: anchor + (range.to - anchor) * factor,
    })
  }

  container.addEventListener('wheel', onWheel, { capture: true, passive: false })
  return () => container.removeEventListener('wheel', onWheel, { capture: true })
}

/** Ancho de la banda: la columna del eje es la mayor de todos los paneles. */
function widestPriceScale(chart: IChartApi, panes: readonly PaneLike[]): number {
  let width = chart.priceScale('right').width()
  for (const pane of panes) {
    width = Math.max(width, pane.priceScale('right').width())
  }
  return width
}

/** Panel que contiene la coordenada y: su índice y su desplazamiento superior (px). */
function paneAt(panes: readonly PaneLike[], y: number): { index: number; offset: number } {
  let offset = 0
  let index = 0
  let lastStart = 0
  for (const pane of panes) {
    const height = pane.getHeight()
    lastStart = offset
    if (y < offset + height) return { index, offset }
    offset += height
    index += 1
  }
  // Bajo el último panel (o sin paneles): el último/único y su inicio.
  return offset > 0 ? { index: panes.length - 1, offset: lastStart } : { index: 0, offset: 0 }
}

/** Serie del panel (convierte y → precio en su escala); sin panel → la de respaldo. */
function seriesAt(panes: readonly PaneLike[], paneIndex: number, fallback: PriceAtY): PriceAtY {
  return panes[paneIndex]?.getSeries()[0] ?? fallback
}

/** Pasos de rueda: 100 de `deltaY` ≈ una muesca (mismo criterio que la librería). */
function wheelSteps(event: WheelEvent): number {
  const speed =
    event.deltaMode === DELTA_MODE_PAGE ? 120 : event.deltaMode === DELTA_MODE_LINE ? 32 : 1
  return (speed * event.deltaY) / 100
}

/** Precio bajo el puntero (ancla del zoom); sin escala utilizable → null. */
function anchorPrice(series: PriceAtY, y: number): number | null {
  const price = series.coordinateToPrice(y)
  return typeof price === 'number' ? price : null
}

function centerOf(range: { from: number; to: number }): number {
  return (range.from + range.to) / 2
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}
