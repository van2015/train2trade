# Plan: Cajas dibujables sobre el gráfico (chart drawings)

> **Estado: implementado (2026-11-27).**
> Objetivo: dibujar **cajas** encima del gráfico (estilo herramientas de TradingView) con
> **interior y contorno configurables** (color y opacidad cada uno) y **selección para editarlas
> o borrarlas** una vez colocadas.
>
> Decisiones cerradas con el usuario (§1):
>
> 1. **Entrada = dos clics** (primer clic ancla una esquina, segundo cierra la opuesta); sin snap
>    manual — `coordinateToTime` ya devuelve el tiempo de la vela bajo el puntero.
> 2. **v1 = seleccionar, cambiar estilo y borrar.** Sin mover (sigue pendiente); el
>    **redimensionado** se resolvió el 2026-11-28 en [`drawings-resize-plan.md`](./drawings-resize-plan.md).
> 3. **Estilo por caja**, ajustable al seleccionarla; hay además un estilo **por defecto** para
>    las cajas nuevas (mismos controles, aplicados cuando no hay selección).
> 4. **En memoria** (como los perfiles FRVP): se pierden al recargar la app.

## 1. Qué replica de TradingView

| TV                                                    | Aquí                                                                                              |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Herramienta de rectángulo (2 clics)                   | **Caja** en la toolbar flotante (`DrawingToolbar`); ancla → preview → cierre; Esc cancela         |
| Estilo del dibujo (color/opacidad de relleno y línea) | 4 controles por caja seleccionada (`input color` + `range` 0–100 %)                               |
| Selección con clic + ✕ / Supr                         | Clic sobre la caja la selecciona (marco de selección); ✕ en la lista y tecla Supr/Supr. retroceso |
| Cursor de mano sobre el dibujo                        | `hitTest` del primitive devuelve `cursorStyle: 'pointer'`                                         |
| Capa por encima del resto                             | `zOrder() → 'top'` (encima de series y líneas; el FRVP va en `'normal'`)                          |

Fuera de alcance v1: mover, otras formas (línea/flecha/canonical) y plantillas. **Resueltos el
2026-11-28**: redimensionar (8 tiradores, [`drawings-resize-plan.md`](./drawings-resize-plan.md)) y
guardado en `localStorage` ([`chart-persistence-plan.md`](./chart-persistence-plan.md)) — y el
2026-11-29, **cajas de posición long/short** con niveles entrada/stop/objetivo
([`position-boxes-plan.md`](./position-boxes-plan.md)).

## 2. Diseño

### 2.1 Modelo de datos puro (`src/components/utils/boxDrawing.ts`)

```ts
export interface BoxCorner {
  time: number /* ms */
  price: number
}
export interface BoxGeometry {
  from: number
  to: number
  top: number
  bottom: number
} // normalizado
export interface BoxStyle {
  fill: string
  fillOpacity: number
  stroke: string
  strokeOpacity: number
}
export interface ChartBox extends BoxGeometry {
  id: string
  style: BoxStyle
}
export const DEFAULT_BOX_STYLE: BoxStyle // azul TV, relleno 15 %, contorno opaco

export function boxGeometry(a: BoxCorner, b: BoxCorner): BoxGeometry
export function nextBoxDrawing(state, event): BoxDrawingOutcome // idle → anchored → idle+committed
export function nextBoxId(): string // "box<n>" (sesión, como vp<n>)
export function boxRect(geometry, coords): BoxRect | null // datos → px
export function boxAt(targets, x, y, tolerance = 6): string | null // hit test, última encima
```

La máquina es idéntica a la del FRVP (`profileDrawing.ts`) salvo que el ancla lleva **tiempo y
precio**; `boxGeometry` normaliza las cuatro esquinas en el cierre.

### 2.2 Primitive (`src/components/utils/boxPrimitive.ts`)

Clona la estructura de `volumeProfilePrimitive.ts`:

- `layoutBox(box, coords) → [fill, stroke]` puro (px) — el relleno lleva `rgba` compuesto con
  `withAlpha(color, opacity)`; el trazo del preview va discontinuo.
- `layoutSelection(box, coords)` → marco de selección (contorno de acento 1 px más grande).
- `BoxDrawingPrimitive implements ISeriesPrimitive<Time>`: `setBoxes` / `setDraft(geometry)` /
  `setSelected(id)`, `paneViews()` con `zOrder: () => 'top'` y **`hitTest(x, y)`** — el hook
  oficial de lightweight-charts: devuelve `{ externalId: id, zOrder: 'top', cursorStyle:
'pointer' }`, con lo que `CandleChart` selecciona con un clic y la librería pone el cursor.
  El hit test es `boxRect` + `boxAt` sobre la lista de cajas (se recorre **al revés**: lo último
  pintado está encima).

### 2.3 Interacción (`utils/chartPointer.ts` + `CandleChart.tsx`)

- `bindChartPointer` pasa a entregar un **punto** `{ time, x, y }` (px relativos al contenedor)
  tanto en `onHover` como en `onSelect`: el precio sale de `series.coordinateToPrice(y)`, que no
  estaba disponible con el solo tiempo.
- `x`/`y` del contenedor coinciden con las coordenadas del pane (el eje de precios está a la
  derecha y el de tiempos abajo), igual que ya pasaba con `timeAt(x)`.
- Prioridad en `onSelect`: **modo dibujo de perfiles armado → modo caja armado → hit test →
  deseleccionar**. El modo caja ancla con `nextBoxDrawing`; al cerrar añade la caja con
  `DEFAULT_BOX_STYLE`… es decir, con el **estilo por defecto vigente** y la selecciona.
- `onHover` con el ancla puesta pinta el `draft` (geometría entre el ancla y el puntero).
- Escape: cancela el modo armado que esté activo; sin modo, deselecciona. Supr /
  Retroceso: borra la caja seleccionada (ignorado si el foco está en un campo del panel).

### 2.4 Dónde vive el estado

| Estado                   | Sitio                                           |
| ------------------------ | ----------------------------------------------- |
| `boxes` (cajas)          | `useMarketData`, junto a `profiles`             |
| `boxStyle` (por defecto) | `useMarketData`                                 |
| `boxTool` (modo armado)  | `useMarketData` (lo comparten panel y chart)    |
| `selectedBoxId`          | `useMarketData` (panel y chart deben coincidir) |
| Ancla del dibujo         | Dentro de `CandleChart` (`boxDrawingStateRef`)  |

- Props nuevas: `MainArea → ChartView → CandleChart { boxes, boxTool, selectedBoxId, boxStyle,
onBoxesChange, onBoxToolChange, onSelectedBoxChange, onBoxStyleChange }`;
  `AppSidebar → IndicatorPanel` recibe los mismos datos. **Solo la pestaña Gráfico**.
- **Una sola herramienta armada** (`tool` en `useMarketData`, desde 2026-11-29): no pueden
  competir dos clics; armar deselecciona y Escape desarma. El botón «Añadir caja» pasó a ser la
  opción **Caja** de la toolbar.

## 3. Alternativas descartadas

| Alternativa                                   | Por qué se descarta                                                                                      |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Arrastre `pointerdown → pointerup`            | Compite con el paneo (`handleScroll`); los dos clics ya son el patrón del FRVP y de TV.                  |
| Selección vía `subscribeClick` de la librería | La librería clasifica los clics con ventana de 500 ms y ya se comió el segundo (§2.7 de `frvp-plan.md`). |
| Capa DOM/canvas superpuesta al chart          | Habría que resincronizar coordenadas en cada pan/zoom; el primitive ya las recibe.                       |
| Estilo global único                           | Descartado por el usuario: cada caja tiene su estilo.                                                    |

## 4. Rondas TDD

Convención: rojo → verde → `pnpm test && pnpm typecheck && pnpm format:check && pnpm imports:check`.

- **T1 — `boxDrawing.ts`**: máquina + geometría + `boxRect`/`boxAt`. Tests
  `test/components/utils/boxDrawing.test.ts`.
- **T2 — `boxPrimitive.ts`**: `layoutBox`/`layoutSelection`/`withAlpha` puros + `hitTest` +
  renderer con `zOrder 'top'`. Amplía `test/support/lightweightChartsMock.ts` si hace falta.
  Tests `test/components/utils/boxPrimitive.test.ts`.
- **T3 — `chartPointer.ts`**: `onHover`/`onSelect` con punto `{ time, x, y }`. Tests existentes
  actualizados.
- **T4 — `CandleChart`**: segundo primitive adjunto, props, draft, Escape/Supr. Tests en
  `CandleChart.test.tsx`.
- **T5 — Estado y UI**: `useMarketData`, plumbing y sección **Cajas** en `IndicatorPanel`
  (arma/desarma, lista con ✕, controles de color/opacidad) + estilos. Tests en
  `IndicatorPanel.test.tsx`.
- **T6 — Documentación**: `proyectstate.md` (`src/components/**` no toca `domain-diagram.md`).

## 5. Invariantes

- **Coherencia de coordenadas**: el pintado y el hit test comparten `timeToX`/`priceToY`; un clic
  selecciona exactamente lo que se ve (misma tolerancia de 6 px en los cuatro bordes).
- **Z-order**: las cajas están en `'top'`, por encima de series, líneas e indicadores.
- **Un solo chart**: el segundo primitive se adjunta a la misma serie de velas; no se crea otra
  instancia de lightweight-charts.
- **Modos excluyentes**: solo puede estar armado el dibujo de perfiles o el de cajas.
- Los dibujos no son datos de dominio: no entran en `src/domain/**` ni en el contrato `Indicator`.
