/** Punto del chart: tiempo en segundos + px relativos al contenedor. */
export interface ChartPointerPoint {
  time: number
  x: number
  y: number
}

export interface ChartPointerHandlers {
  /** x en px relativos al contenedor → tiempo en segundos; `null` si no hay datos. */
  timeAt(x: number): number | null
  /** El puntero se movió sobre el chart (`null` al salir del contenedor). */
  onHover(point: ChartPointerPoint | null): void
  /** Clic válido (sin arrastre) sobre el chart, con tiempo y px del punto. */
  onSelect(point: ChartPointerPoint): void
  /**
   * Clic derecho sobre el chart (menú contextual, plan `price-alerts-plan.md`
   * D6): el listener hace `preventDefault` **solo** si está presente (sin
   * handler se mantiene el menú nativo). El precio lo convierte el llamador
   * (`scale.yToPrice(point.y)`).
   */
  onContextMenu?: (point: ChartPointerPoint) => void
  /** Enganche de arrastre: ausente o `null` ⇒ el puntero sigue siendo un clic. */
  grabAt?: (point: ChartPointerPoint) => ChartDragSession | null
}

/** Arrastre iniciado sobre un tirador (plan `drawings-resize-plan.md`, T4). */
export interface ChartDragSession {
  move(point: ChartPointerPoint): void
  end(point: ChartPointerPoint): void
}

/** Distancia manhattan (px) a partir de la cual un `pointerdown`+`click` es un arrastre. */
const CLICK_MOVE_THRESHOLD_PX = 5

/**
 * Interacción de puntero del chart en **eventos nativos del contenedor**
 * (`pointerdown`/`pointermove`/`pointerleave`/`click`): una sola forma de
 * gestionar el puntero para hover de la leyenda, dibujo de rangos, dibujo de
 * cajas y selección de cajas.
 *
 * Se descartaron las suscripciones de puntero de lightweight-charts:
 * `subscribeClick` clasifica los clics con una ventana de 500 ms y **se come el
 * segundo** (doble-clic si es en la misma posición, descarte si está a ≥5 px),
 * de modo que el cierre de un rango dibujado se perdía. `subscribeCrosshairMove`
 * se sustituye por `pointermove` para que hover y dibujo compartan mecanismo
 * (`pointermove` cubre también táctil, como el crosshair).
 *
 * El punto lleva `x`/`y` además del tiempo: el precio bajo el cursor solo
 * sale de `series.coordinateToPrice(y)` (el tiempo sí lo da `timeAt`).
 *
 * Devuelve la función que desvincula los listeners (limpieza del effect).
 */
export function bindChartPointer(target: HTMLElement, handlers: ChartPointerHandlers): () => void {
  let down: { x: number; y: number } | null = null
  /** Arrastre en curso; `last` es el último punto válido (respaldo del cierre). */
  let drag: { session: ChartDragSession; last: ChartPointerPoint } | null = null

  const pointAt = (event: MouseEvent): ChartPointerPoint | null => {
    const rect = target.getBoundingClientRect()
    const x = event.clientX - rect.left
    const y = event.clientY - rect.top
    const time = handlers.timeAt(x)
    return time === null ? null : { time, x, y }
  }

  /** El soltar llega a `window`: el puntero puede quedar fuera del contenedor. */
  const onDragEnd = (event: PointerEvent) => {
    const active = drag
    if (active === null) return
    drag = null
    window.removeEventListener('pointerup', onDragEnd)
    window.removeEventListener('pointercancel', onDragEnd)
    active.session.end(pointAt(event) ?? active.last)
  }

  const onPointerDown = (event: PointerEvent) => {
    const point = pointAt(event)
    if (point !== null && handlers.grabAt !== undefined) {
      const session = handlers.grabAt(point)
      if (session !== null) {
        drag = { session, last: point }
        down = null // no es un clic: es un arrastre
        window.addEventListener('pointerup', onDragEnd)
        window.addEventListener('pointercancel', onDragEnd)
        return
      }
    }
    down = { x: event.clientX, y: event.clientY }
  }

  const onPointerMove = (event: PointerEvent) => {
    const active = drag
    if (active !== null) {
      const point = pointAt(event)
      if (point === null) return
      active.last = point
      active.session.move(point)
      return
    }
    handlers.onHover(pointAt(event))
  }

  const onPointerLeave = () => {
    // Un arrastre no se corta al salir: lo cierra el `pointerup` de window.
    if (drag !== null) return
    handlers.onHover(null)
  }

  const onClick = (event: MouseEvent) => {
    if (down === null) return
    const moved = Math.abs(event.clientX - down.x) + Math.abs(event.clientY - down.y)
    down = null
    if (moved >= CLICK_MOVE_THRESHOLD_PX) return // arrastre/pan del chart

    const point = pointAt(event)
    if (point !== null) handlers.onSelect(point)
  }

  const onContextMenu = (event: MouseEvent) => {
    if (handlers.onContextMenu === undefined) return
    // Sin handler no se toca el menú nativo; con handler, nunca aparece.
    event.preventDefault()
    const point = pointAt(event)
    if (point !== null) handlers.onContextMenu(point)
  }

  target.addEventListener('pointerdown', onPointerDown)
  target.addEventListener('pointermove', onPointerMove)
  target.addEventListener('pointerleave', onPointerLeave)
  target.addEventListener('click', onClick)
  target.addEventListener('contextmenu', onContextMenu)

  return () => {
    // Un arrastre sin cerrar se abandona: al desmontar no hay nada que commitear.
    drag = null
    window.removeEventListener('pointerup', onDragEnd)
    window.removeEventListener('pointercancel', onDragEnd)
    target.removeEventListener('pointerdown', onPointerDown)
    target.removeEventListener('pointermove', onPointerMove)
    target.removeEventListener('pointerleave', onPointerLeave)
    target.removeEventListener('click', onClick)
    target.removeEventListener('contextmenu', onContextMenu)
  }
}
