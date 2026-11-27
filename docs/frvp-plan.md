# Plan: Fixed Range Volume Profile (FRVP)

> **Estado: propuesta (sin implementar).**
> Objetivo: añadir el indicador **Fixed Range Volume Profile**, tal como está implementado en
> TradingView: el usuario marca **dos puntos** en el gráfico (rango temporal fijo) y sobre ese
> rango se dibuja un **histograma horizontal precio → volumen** con POC, VAH y VAL.
>
> Decisiones cerradas con el usuario (§1):
>
> 1. **Alcance = dibujable en el gráfico** (estilo herramienta de dibujo de TV): dos clics → perfil.
>    No se optó por "rango elegido en el panel" (fechas/N velas) ni por las dos opciones.
> 2. **Datos = volumen por vela repartido uniformemente en su rango `high–low`**. No se piden datos
>    de timeframe inferior a la API (que es como calcula TV): con velas OHLCV el perfil es una
>    aproximación que se vuelve exacta a medida que baja el timeframe de la serie.

## 1. Qué replica de TradingView

Entradas (Inputs de TV):

| Input             | TV default       | Aquí                                                 |
| ----------------- | ---------------- | ---------------------------------------------------- |
| Rows Layout       | `Number Of Rows` | Solo `Number Of Rows` (ver §2.5)                     |
| Row Size          | `24`             | `rows`, entero ≥ 1, default 24, cap 1000 en la UI    |
| Volume            | `Total`          | `total` / `updown` / `delta` (afecta solo al render) |
| Value area volume | `70`             | `valueAreaPct`, 0–100, default 70                    |

Estilo (Style de TV) — **global para todos los perfiles** (como en TV, los ajustes son del
indicador y los rangos son los dibujos):

- Histograma de filas con **Width (% of the box)** y **Placement** (left/right).
- Colores **Up volume / Down volume / Value area up / down** (los de `CHART_COLORS`).
- Visibilidad de **POC** (línea roja), **VAH** y **VAL** (líneas discontinuas dentro del rango).
- **Histogram Box** (fondo del rango).
- **Values** (números en cada fila) → **fuera de alcance v1** (ver §7).

Cálculo (§Calculation de TV):

- El rango es **temporal**: `from`/`to` son tiempos de vela (los clics se **snapean a la apertura de
  la vela más cercana**); el perfil abarca el rango de precios (`min low`…`max high`) de esas velas.
- **Reparto de volumen**: cada vela reparte su `volume` proporcionalmente al solape de su rango
  `[low, high]` con cada fila (vela sin cuerpo de precio `high === low` → todo su volumen a la fila
  que lo contiene).
- **Up/Down**: siguiendo la regla de TV _"building on a single bar"_: `close > open` → todo el
  volumen de la vela es **up**; `close <= open` → **down**. (Con `total` este split se ignora.)
- **POC**: fila con mayor volumen total.
- **Value area**: algoritmo exacto de TV (`Value area volume`): objetivo = `total × pct / 100`,
  arrancar en el POC, comparar la fila de arriba y la de abajo, elegir la mayor, añadirla si no
  supera el objetivo (si la supera, para); desempates: **fila más cercana al POC** y, a distancia
  igual, **la de arriba**. VAH = borde superior de la fila más alta de la VA; VAL = borde inferior
  de la fila más baja. La VA se calcula **siempre sobre volumen total** (independiente del modo de
  visualización).
- **Empate en POC**: fila más baja (determinista, documentado).

## 2. Diseño

### 2.1 El contrato `Indicator` no sirve

`Indicator.calculate(candles): IndicatorValue[]` devuelve **una salida por vela** (serie temporal).
El FRVP produce una **distribución `precio → volumen` sobre un rango**; no es una serie alineada con
las velas y no tiene sentido usarlo en reglas de estrategia (§3B de `architecture.md` no cambia).

→ **Nuevo paquete de dominio** `src/domain/volumeProfile/`, paralelo a `indicators/`, sin
dependencias hacia `strategies/` ni `indicators/`:

```
src/domain/volumeProfile/
├── volumeProfile.ts   # tipos + buildVolumeProfile + errores de dominio
└── valueArea.ts        # algoritmo de value area de TV (puro, testeable en solitario)
```

Contrato propuesto:

```ts
export interface VolumeProfileParams {
  from: number            // timestamp ms (inclusive) — apertura de la vela inicial
  to: number              // timestamp ms (inclusive) — apertura de la vela final
  rows: number            // entero ≥ 1 (assertRows, análogo a assertPeriod)
  valueAreaPct: number    // 0–100 (default 70)
}

export interface ProfileRow {
  priceFrom: number
  priceTo: number
  volume: number
  upVolume: number
  downVolume: number
}

export interface VolumeProfile {
  rows: ProfileRow[]
  totalVolume: number      // Σ rows.volume === totalVolume
  minPrice: number         // min low del rango
  maxPrice: number         // max high del rango
  poc: number              // precio de la fila POC (borde medio: (from+to)/2)
  vah: number
  val: number
  candleCount: number
}

export function buildVolumeProfile(candles, params): VolumeProfile
export class InvalidProfileRangeError extends DomainError   // from > to · 0 velas en el rango
export class InvalidRowsError extends DomainError           // rows no entero ≥ 1
```

### 2.2 Cómo se reparte el volumen (binning)

- `rowHeight = (maxPrice - minPrice) / rows`; si `maxPrice === minPrice` → 1 fila degenerada.
- Por vela: índice de fila de `low` y de `high` (`floor((p - min) / rowHeight)` clampado a
  `[0, rows-1]`) y solo se itera sobre las filas **solapadas** → coste `O(Σ velas × filas solapadas)`,
  no `O(n × rows)`.
- Invariante testeada: `Σ rows.volume === Σ candle.volume` del rango (con `upVolume + downVolume =
volume` por fila).

### 2.3 Modelo de datos en la UI

```ts
// src/components/utils/volumeProfileData.ts (módulo puro, patrón chartData.ts)
export interface VolumeProfileSpec {
  id: string
  from: number
  to: number
} // rangos dibujados
export interface VolumeProfileSettings {
  rows: number // default 24
  valueAreaPct: number // default 70
  mode: 'total' | 'updown' | 'delta'
  widthPct: number // % del ancho del box, default 40
  placement: 'left' | 'right'
  showPoc: boolean
  showVah: boolean
  showVal: boolean
  showBox: boolean
}
export const DEFAULT_VOLUME_PROFILE_SETTINGS: VolumeProfileSettings
export function buildProfileRender(candles, spec, settings): ProfileRender | null
// try/catch por perfil (patrón strategyPreview): rango sin velas → null + silencio en el render
export function profileRowRects(profile, settings, box): Rect[] // ancho, placement, color por modo
```

- `mode` **no** entra en el dominio: `ProfileRow` lleva `volume/upVolume/downVolume` y el modo
  decide colores/largos al pintar (`total` → un color; `updown` → dos barras o dos colores según
  fila; `delta` → signo).
- Colores nuevos en `CHART_COLORS`: `vpTotal`, `vpUp`/`vpDown` (reutilizan `volumeUp/volumeDown`
  si encajan), `vpPoc`, `vpVah`, `vpVal`, `vpBox`.

### 2.4 Dónde vive el estado

| Estado                      | Sitio                                                                                               |
| --------------------------- | --------------------------------------------------------------------------------------------------- |
| `profiles` (rangos)         | `useMarketData`, junto a `settings` de indicadores (se resetea al recargar la app, igual que ellos) |
| `profileSettings` (ajustes) | `useMarketData`, junto a `settings`                                                                 |
| Estado de dibujo (ancla)    | Dentro de `CandleChart` (solo existe al interactuar)                                                |
| Cálculo                     | `CandleChart` sobre `win.candles` (`useMemo`), **no** en `useChartWindow`                           |

- Props nuevas: `ChartView → CandleChart { profiles, onProfilesChange, profileSettings }`.
  `ChartView` las recibe de `App` (desde `data`). Las tres ventanas (`chart`, `replay`,
  `testforward`) comparten la misma lista: en replay/test-forward el perfil se calcula sobre
  `win.candles` **ya recortadas por cursor** ⇒ anti-futuro gratis.
- **Diferencia con las líneas**: `buildLines` se calcula sobre la serie completa y se recorta
  (memoria de EMA/RSI). Un perfil **no tiene memoria**: es función pura del prefijo visible, así
  que calcularlo sobre `win.candles` es exactamente equivalente a "calcular completo y recortar".
  Comentario de intención en el código.
- Cambio de instrumento/timeframe: los specs se conservan (los tiempos siguen siendo válidos);
  si el rango no contiene velas, `buildProfileRender` devuelve `null` y ese perfil no se pinta.

### 2.5 Por qué solo `Number Of Rows`

`Ticks Per Row` necesita el **tick size** del símbolo, que el modelo `Instrument`/la API no trae.
Se deja documentado como fuera de alcance (§7); el layout de filas es `rows` directo.

### 2.6 Render: series primitive (no plugins ni capa DOM)

lightweight-charts **5.2.1** expone `ISeriesPrimitive` + `series.attachPrimitive()` /
`detachPrimitive()` (verificado en `node_modules/lightweight-charts/dist/typings.d.ts`): el
primitive se suscribe a los redibujados del chart (pan/zoom automáticos) y convierte coordenadas con
`series.priceToCoordinate()` y `chart.timeScale().timeToCoordinate()`. Es el punto de extensión
soportado para gráficos personalizados en v5 y evita una capa DOM que habría que sincronizar a mano
con la leyenda/viewport.

```ts
// src/components/utils/volumeProfilePrimitive.ts
export class VolumeProfilePrimitive implements ISeriesPrimitive<Time> {
  constructor(private spec: { profile: ProfileRender | null; draft: DraftRender | null }) {}
  attached(params: SeriesAttachedParameter<Time>) {
    /* guarda chart/series/requestUpdate */
  }
  update(next) {
    /* datos nuevos → requestUpdate */
  }
  updateAllViews() {
    /* recalcula px: timeToCoordinate(from/to), priceToCoordinate(priceFrom/To) */
  }
  paneViews() {
    return [this.view]
  }
}
```

- **Lógica de layout separada y pura**: `layoutProfile(profilePx): Shape[]` (rects + líneas ya en
  px, con clipping horizontal al rango visible) — testeable sin canvas; el renderer solo pinta los
  `Shape[]` con `useMediaCoordinateSpace`.
- Orden de pintado: caja → filas → VAH/VAL → POC (encima).
- Si `timeToCoordinate` devuelve `null` (rango fuera de pantalla) → no se pinta ese elemento.
- **Sin `priceValueRange`/autoscale extra**: el rango de precios del perfil es el de las velas del
  rango ⇒ ya está en la escala.
- Reconciliación con el patrón `syncLineSeries`: `syncVolumeProfiles(series, ref, renders)`
  (mapa `useRef<Map<id, VolumeProfilePrimitive>>`; attach al aparecer, `update` al cambiar datos,
  `detach` al borrar).
- El **preview de dibujo** (caja temporal entre el primer clic y el crosshair) es el mismo primitive
  con el campo `draft`.

### 2.7 Interacción de dibujo

Máquina de estados **pura** en `src/components/utils/profileDrawing.ts` (testeable sin React):

```ts
type DrawingState = { phase: 'idle' } | { phase: 'anchored'; from: ProfilePoint }
type DrawingEvent =
  | { kind: 'click'; point: ProfilePoint }
  | { kind: 'move'; point: ProfilePoint }
  | { kind: 'cancel' }
function nextDrawing(
  state,
  event,
): { state: DrawingState; committed?: { from: number; to: number } }
```

- `click` en `idle` → ancla; `click` en `anchored` → cierra (intercambia si `to < from`;
  mismo timestamp ⇒ descarta). `cancel` (Escape o botón) → `idle`.
- Eventos del chart: `chart.subscribeClick` (nuevo en el mock: `param.time` +
  `candleSeries.coordinateToPrice(param.point.y)`) y `subscribeCrosshairMove` (ya usado) para el
  preview. **Snapeo a vela**: el tiempo resultante se mapea a la apertura de la vela existente más
  cercana (`candlesBySecondRef`); si el precio es `null` o no hay vela → clic ignorado.
- Activación desde `IndicatorPanel` (sección nueva **Fixed Range Volume Profile**):
  - botón **Añadir rango** (arma el modo; mientras está armado los clics dibujan),
  - **lista de perfiles** añadidos con botón ✕ (borrado; en TV se borra seleccionando el dibujo —
    aquí, desde el panel, mucho más simple),
  - controles de los ajustes globales (filas, modo, %VA, width, placement, POC/VAH/VAL/box).

## 3. Alternativas descartadas

| Alternativa                                     | Por qué se descarta                                                                                                                                           |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Forzar el perfil en el contrato `Indicator`     | Su salida no es una serie por vela; meterla obligaría a valores sintéticos por precio y a exponerlo a estrategias donde no aporta.                            |
| Histograma como N `HistogramSeries`/price lines | lightweight-charts no tiene barras horizontales; serían 100 series por perfil con peor rendimiento y sin caja ni control de ancho.                            |
| Capa DOM/canvas superpuesta al chart            | Habría que re-sincronizar coordenadas en cada pan/zoom/resize a mano; el primitive ya recibe los redibujados y las conversiones de coordenadas.               |
| Rango elegido por fechas en el panel            | Descartado por el usuario: TV se usa **señalando en el gráfico** (dos clics).                                                                                 |
| Pedir datos de timeframe inferior (como TV)     | Descartado por el usuario: peticiones extra, límites de `MAX_CANDLES` y paginación; con reparto uniforme por vela el resultado ya es útil (y exacto en 1m).   |
| State de dibujo en `ChartWindow`                | El dibujo es interacción pura del chart (no viaja por la cadena de datos); meterlo en el store obligaría a tocar `useChartWindow`/`useWindows` sin necesidad. |

## 4. Rondas TDD

Convención: rojo → verde → `pnpm test && pnpm typecheck && pnpm format:check && pnpm imports:check`.

- **T1 — Dominio** (`src/domain/volumeProfile/`): `buildVolumeProfile` + `valueArea`.
  Tests `test/domain/volumeProfile/volumeProfile.test.ts` y `valueArea.test.ts`: reparto uniforme
  (vela solapando 2 filas), `high === low`, `Σ filas = Σ volumen`, POC (+ empate), VA con 70%,
  desempates (cercana al POC / de arriba), `valueAreaPct` 0 y 100, errores (`InvalidRowsError`,
  `InvalidRangeError`), determinismo, `upVolume/downVolume` por `close > open`.
- **T2 — Mapeo de render puro** (`src/components/utils/volumeProfileData.ts`): `buildProfileRender`
  (try/catch → `null`), `profileRowRects` (width %, placement, colores por modo), settings
  default, `CHART_COLORS.vp*`. Tests `test/components/utils/volumeProfileData.test.ts`.
- **T3 — Primitive** (`src/components/utils/volumeProfilePrimitive.ts`): `layoutProfile` puro
  (px + clipping) + renderer. Ampliar `test/support/lightweightChartsMock.ts`
  (`attachPrimitive`/`detachPrimitive`, `priceToCoordinate`, `coordinateToPrice`,
  `timeScale().timeToCoordinate`, `subscribeClick`). Tests de `layout` y de la clase.
- **T4 — Integración en `CandleChart`**: `syncVolumeProfiles` + props
  (`profiles`/`profileSettings`/`onProfilesChange`) + máquina de dibujo enlazada a
  `subscribeClick`/`subscribeCrosshairMove` (+ tecla Escape). Tests en
  `test/components/organisms/CandleChart.test.tsx`: attach/detach por id, click1+click2 →
  `onProfilesChange` saneado (orden e intercambio), clic sin vela → no-op, preview `draft`.
- **T5 — UI y estado**: sección FRVP en `IndicatorPanel` (añadir/lista/borrar/ajustes) + estado en
  `useMarketData` + plumbing `App → ChartView → CandleChart`. Tests de `IndicatorPanel` y, si
  procede, flujo en `App.test`.
- **T6 — Documentación**: actualizar `proyectstate.md`, `domain-diagram.md` (**paquete nuevo**
  `src/domain/volumeProfile/` con su flecha `volumeProfile → candles`), `pnpm docs:check`,
  `pnpm format`.

## 5. Invariantes

- **Conservación de volumen**: `Σ rows.volume === Σ candle.volume` del rango y
  `upVolume + downVolume === volume` por fila.
- **Determinismo** (§12C): mismas velas + mismos params ⇒ mismo perfil (empates con regla fija).
- **Anti-futuro**: el perfil se calcula sobre `win.candles` (recortadas por cursor en
  replay/test-forward); un rango con `to` futura solo ve velas ya expuestas.
- **VA independiente del modo**: la value area usa volumen total siempre.
- **Un solo chart**: los primitives viven en la serie de velas de la instancia existente (no se
  crea ninguna segunda instancia de lightweight-charts).
- El contrato `Indicator` y `buildIndicator` **no cambian**; las estrategias no ven el FRVP.

## 6. Riesgos conocidos

- `subscribeClick`/`coordinateToPrice` no existen aún en el mock de tests → T3 los amplía antes que
  T4 los use (red temprana).
- Filas con `rows` grande (cap 1000) × 1000 velas: el binning por solape mantiene el coste bajo;
  el render pinta `rows` rects (≤ 1000) solo cuando el rango es visible.
- El perfil se recalcula si el rango acumulado crece (append de velas nuevas): el **origen de las
  filas** (`minPrice`) cambia y las filas se re-binnan. Es determinista por prefijo, pero el usuario
  puede notar que "se reajusta"; documentado (TV con datos de chart pasa igual).

## 7. Fuera de alcance (v2+)

- **Values** (números en cada fila), **Developing POC / Developing VA**, **Extend right**.
- Layout **Ticks Per Row** (requiere tick size del símbolo, §2.5).
- Datos de timeframe inferior para el reparto de volumen (decisión del usuario, §0).
- Persistencia de perfiles/ajustes en `localStorage` (hoy tampoco se persisten los ajustes de
  indicadores).
- FRVP dentro del preview de estrategia (`strategyPreview`).
- Uso del perfil en reglas/estrategias (fuera del contrato `Indicator`, §2.1).
