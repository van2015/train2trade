# Plan de la abstracción Ventana (charts ↔ datos de precios)

> Estudio de viabilidad + diseño de una **instancia de ventana por vista**: las vistas de gráfico
> colaboran con una `ChartWindow` en lugar de con rangos sueltos, los charts **modifican** la
> ventana, la ventana **es la que pide los datos de precios** y los charts solo pintan lo que la
> ventana expone. La vista solo informa de su tipo (`MainViewId`) y recibe la instancia adecuada.
>
> **Estado: implementado (2026-11-26).** Estudio de viabilidad cerrado el 2026-11-25; las
> decisiones cerradas con el usuario siguen siendo las de abajo y las diferencias de la
> implementación están al final, en «Notas de implementación». Requisitos:
> [`architecture.md`](../architecture.md) §2/§3A;
> flujo actual: [`charts-data-flow.md`](../charts-data-flow.md); estructura:
> [`domain-diagram.md`](../domain-diagram.md).
>
> **Alcance: `src/components/**` + un módulo puro nuevo.** No toca `src/domain/**`,
> `src/storage/**` ni el contrato `MarketDataProvider` → `domain-diagram.md` no cambia.

## Contexto — qué hay hoy y qué molesta

| Hoy                                                                                                 | Problema                                                                                                          |
| --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `useMarketData` es **un único slice global**: instrumento, timeframe, velas, settings, busy, status | Las vistas no tienen estado propio: cambiar de pestaña desmonta el chart y **se pierde zoom y rango**             |
| `MainArea` calcula `visible = candles.slice(0, cursor)` y `lines = buildLines(visible, settings)`   | La política de qué ve cada vista está **escondida en la vista**, no en un objeto con nombre                       |
| Descarga manual: `DataControls` → `onFetch(range)` con fechas elegidas a mano                       | El usuario es el bucle de carga: hacer zoom out fuera del rango descargado muestra un hueco sin datos             |
| El chart solo lee: `setData` + `fitContent()`                                                       | El chart **nunca comunica** su rango visible; el estado de viewport vive dentro de lightweight-charts y se pierde |
| `CandleRepository.save` ya mergea/deduplica y `find` ya filtra por rango                            | Hay caché por rango, pero nadie la usa para decidir **qué falta**                                                 |

La propuesta convierte esa relación en un objeto con nombre: **la ventana es el mediador** entre
el viewport del chart y el pipeline de datos (`repository` + `provider`).

```mermaid
flowchart TB
    subgraph Vista["Vista (solo informa su tipo)"]
        Kind["MainViewId<br/>chart · replay · testforward"]
    end

    subgraph Registry["Registry — App crea una ventana por vista"]
        CW["ChartWindow<br/>range · candles expuestos · lines · busy · status"]
    end

    subgraph Fuente["Fuente global compartida (sin cambios)"]
        Src["useMarketData<br/>instrumento · timeframe · settings"]
        Repo["CandleRepository<br/>find(range) · save(merge)"]
        Prov["MarketDataProvider<br/>getCandles(range)"]
    end

    subgraph Charts["Charts (solo pintan)"]
        CC["CandleChart"]
    end

    Kind -->|"createWindow(kind, source)"| CW
    CW -->|"pide lo que falta (techo MAX)"| Repo
    Repo -->|"hueco no cubierto"| Prov
    Prov -->|"save + recarga"| Repo
    CW -->|"candles + lines"| CC
    CC -->|"subscribeVisibleTimeRangeChange"| CW
```

## Decisiones cerradas (con el usuario, 2026-11-25)

| Decisión                 | Elección                                                                                                                                                              |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Instrumento/timeframe    | **Globales y compartidos**: el sidebar sigue eligiendo el par para todas las ventanas; cada ventana posee solo **rango, visibilidad y carga**.                        |
| Carga de datos           | **Auto-fetch con techo**: al acercar el rango la ventana rellena huecos (repositorio → proveedor) con límite de alcance; el botón manual de `DataControls` **sigue**. |
| Destino                  | Este fichero (`docs/plans/window-plan.md`).                                                                                                                           |
| Consumidores sin ventana | `BacktestPanel`, `OptimizationPanel`, `TestForwardPanel`, `StrategyPanel`, `CsvImportPanel` siguen leyendo **`data.candles` completo** de la fuente global.           |
| Naming                   | `ChartWindow` para la ventana nueva; **`PreviewWindow` no se toca** (`strategyPreview.ts`, índices `from/to` del preview) — nombres distintos para no colisionar.     |
| Dónde vive               | `src/components/hooks/` (patrón de `useMarketData`): es orquestación con I/O, no dominio puro. La lógica pura de huecos va a un módulo aparte (ver T1).               |
| Política anti-futuro     | **Es una propiedad del tipo de ventana**: `replay`/`testforward` acotan `to` al cursor (§7B/§2.3). El `slice` de `MainArea` deja de estar suelto.                     |
| Indicadores              | Se calculan en la **serie completa disponible** y se **recortan después** a la ventana (misma trampa ya resuelta en el preview: EMA/RSI tienen memoria).              |
| Zoom por pestaña         | La ventana persiste por vista: cambiar de pestaña **conserva** el rango de esa vista (hoy se pierde con el desmontaje).                                               |

## Contratos propuestos

```ts
// T1 — planificación pura de peticiones (patrón candleRequest.ts)
// src/api/windowFetch.ts
/** Velas acumuladas que la ventana acepta cargar en una ampliación (techo de auto-fetch). */
export const MAX_WINDOW_CANDLES = 5000
/** Rango deseado + velas ya disponibles → trozos a pedir, cada uno ≤ MAX_CANDLES. */
export function planWindowRequests(
  range: TimeRange,
  available: readonly Candle[],
  timeframe: Timeframe,
): TimeRange[] // [] = todo cubierto; trozos cortados, nunca > MAX_CANDLES

// T2 — la ventana (estado por vista)
// src/components/hooks/useChartWindow.ts
export type WindowKind = 'chart' | 'replay' | 'testforward' // subconjunto de MainViewId

export interface ChartWindow {
  readonly kind: WindowKind
  /** Rango visible deseado — lo escribe el chart (o la política del tipo). */
  readonly range: TimeRange
  /** Velas de ese rango (lo que el chart pinta). */
  readonly candles: readonly Candle[]
  /** Líneas calculadas en la serie completa y recortadas a `candles`. */
  readonly lines: readonly ChartLine[]
  readonly busy: boolean
  readonly status: Status
  /** Suscripción estilo useSyncExternalStore (el chart reacciona a cambios). */
  subscribe(listener: () => void): () => void
  /** El chart modifica la ventana con su rango visible. */
  setVisibleRange(range: TimeRange): void
  /** Recarga manual (botón del sidebar / reintentar). */
  reload(): Promise<void>
}

// T3 — registry en App: la vista solo informa del tipo y recibe su instancia
// src/components/hooks/useWindows.ts
export function useWindows(source: MarketDataSource): Record<WindowKind, ChartWindow>
```

`MarketDataSource` es la rebanada de `useMarketData` que las ventanas necesitan (instrumento,
timeframe, `settings` y el par repository+provider); el sidebar sigue escribiendo ahí.

## Mapa de cambios por fichero

| Fichero                                                                                               | Cambio                                                                                                               |
| ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| **NUEVO** `src/api/windowFetch.ts`                                                                    | Puro: techo `MAX_WINDOW_CANDLES` + `planWindowRequests` (huecos → trozos ≤ `MAX_CANDLES`)                            |
| **NUEVO** `src/components/hooks/useChartWindow.ts`                                                    | Ciclo de una ventana: `range`, exposición, auto-fetch, `busy`/`status`                                               |
| **NUEVO** `src/components/hooks/useWindows.ts`                                                        | Registry: una ventana por `WindowKind`, resuelve por `MainViewId`                                                    |
| `src/components/pages/App.tsx`                                                                        | Crea el registry y lo reparte (hoy solo reparte `data`)                                                              |
| `src/components/templates/MainArea.tsx`                                                               | **Deja de calcular** `visible`/`lines`; resuelve `windows[nav.view]` y entrega la instancia                          |
| `src/components/templates/ChartView.tsx`                                                              | Recibe ventana en vez de `candles` + `lines` + `editingSpec`                                                         |
| `src/components/templates/ReplayView.tsx`                                                             | Recibe ventana (el clamp al cursor vive en la ventana) + `candles` completos para el panel                           |
| `src/components/templates/TestForwardView.tsx`                                                        | Igual que ReplayView                                                                                                 |
| `src/components/organisms/CandleChart.tsx`                                                            | `subscribeVisibleTimeRangeChange` → `window.setVisibleRange`; en vez de `fitContent()` aplica el rango de la ventana |
| `src/components/hooks/useMarketData.ts`                                                               | Se queda como **fuente global** (instrumento/timeframe/settings/importación); expone `source` a las ventanas         |
| `src/components/templates/AppSidebar.tsx`                                                             | `DataControls` sigue global; el status de carga mostrado puede ser el de la ventana activa (fase 4)                  |
| `src/components/organisms/{EquityChart,BacktestResults}.tsx`                                          | **Sin cambios** (equity no consume velas)                                                                            |
| Paneles (`BacktestPanel`, `OptimizationPanel`, `TestForwardPanel`, `StrategyPanel`, `CsvImportPanel`) | **Sin cambios**: siguen con `data.candles` completo                                                                  |
| `docs/charts-data-flow.md`                                                                            | Actualizar al final: los diagramas pasan a describir la ventana                                                      |

## Tareas (TDD: firma + tests en rojo → implementación → verde → gates)

### T1 — planificación pura de peticiones

- `src/api/windowFetch.ts`: `MAX_WINDOW_CANDLES` (5000 = 5 trozos de `MAX_CANDLES`) +
  `planWindowRequests(range, available, timeframe)`.
- Tests (nuevo `test/api/windowFetch.test.ts`): todo cubierto → `[]`; hueco parcial → solo el
  hueco; rango mayor que el techo → troceado a ≤ 1000 velas por petición y recortado al techo;
  rango invertido → `RangeError` (mismo contrato que `candleLimitForRange`).

### T2 — ventana como fachada (comportamiento idéntico)

- `useChartWindow` + `useWindows`: envuelven el estado actual **sin** auto-fetch; la ventana
  expone `candles`/`lines` como hoy calculaba `MainArea` (con el recorte anti-futuro del tipo).
- `MainArea` delega; `ChartView`/`ReplayView`/`TestForwardView` reciben la instancia.
- Tests: migrar los de `App.test.tsx` que tocan `visible`/`lines` (recorte de replay,
  indicadores, preview) y añadir uno por tipo de ventana: `replay`/`testforward` **nunca**
  exponen velas más allá del cursor.

### T3 — chart ↔ ventana (viewport persistente)

- `CandleChart`: suscripción al rango visible → `setVisibleRange`; al recibir datos aplica
  `setVisibleRange(window.range)` en lugar de `fitContent()`.
- **Guardas contra el bucle eco**: `setData` dispara el evento de rango → la ventana ignora un
  rango equivalente (mismos extremos ± tolerancia) al que ya expone.
- Tests: zoom sobrevive a cambiar de pestaña y volver; cambiar de indicador no resetea el zoom
  (invariante existente); un `setVisibleRange` idéntico no dispara recarga.

### T4 — auto-fetch con techo

- `setVisibleRange` (o cambio de instrumento/timeframe) → `planWindowRequests` → `find` para lo
  disponible → proveedor por los trozos que falten → `save` → recarga; `busy`/`status` por
  ventana; peticiones en vuelo **deduplicadas** (no dos ventanas pidiendo lo mismo a la vez).
- Errores de red → `status` de la ventana (no rompe la pantalla; patrón actual de `onFetch`).
- Tests: pedir un rango ya cubierto **no** llama al proveedor; un hueco dispara una única
  llamada con el rango justo; el techo corta las peticiones; fallo del proveedor → estado de
  error recuperable con `reload()`.

### T5 — pulido por tipo de vista

- Clamp anti-futuro en la ventana de replay/test-forward; estado vacío/leyenda de rango por
  vista; sidebar mostrando el status de la ventana activa.
- Actualizar `docs/charts-data-flow.md` (+ este fichero a «implementado»).

## Notas de implementación (2026-11-26)

T1–T5 completados. Tests: `test/api/windowFetch.test.ts` (10),
`test/components/hooks/useChartWindow.test.tsx` (15), `test/components/organisms/CandleChart.test.tsx`
(18, con bloque de viewport) y `test/components/pages/App.test.tsx` (36, con los bloques de zoom
persistente y auto-fetch). Diferencias respecto a los contratos propuestos de arriba:

- **`ChartWindow` añade `getSnapshot()`**: la instancia es un almacén **estable por vista** (no un
  objeto nuevo por render) y los consumidores (`CandleChart`, `ChartView`, `MainArea`,
  `AppSidebar`) lo leen con `useSyncExternalStore(window.subscribe, window.getSnapshot)` — ese es el
  papel de `subscribe`.
- **`candles` no se filtra por `range`**: la ventana expone la serie bajo su política
  anti-futuro (todo, o hasta el cursor), igual que calculaba `MainArea`. El `range` gobierna el
  viewport (restaurar zoom) y **qué** se rellena; filtrar por el rango visible recortaría el
  contexto y rompería el paneo.
- **Anti-futuro en las tres ventanas**: la propiedad del tipo sigue existiendo (cada ventana tiene
  su clampa), pero hoy la del gráfico también acota al cursor mientras hay sesión: es la
  invariante §7B/§2.3 que ya cumplía el `slice` único de `MainArea`.
- **`useWindows(source, cursor)`**: toma además el cursor de sesión (`useActiveSessions`), que no
  forma parte de `MarketDataSource`.
- **Status en el sidebar**: la ventana conserva su `busy`/`status` y, además, escribe el mensaje en
  el área global (`source.onStatus`), así el sidebar muestra siempre el último mensaje sin
  envejecer. `AppSidebar` usa `busy` de la ventana activa para `DataControls` y ofrece
  «Reintentar» (`window.reload()`) cuando el último status de esa ventana es un error.
- **Cambio de instrumento/timeframe**: el rango vuelve a `{}` (hoy era `fitContent` al recargar) y
  una auto-carga en vuelo del par anterior se descarta (contador de generación), no pisa el estado.
- **Viewport (T3)**: el rango de la ventana se aplica **al montar y cuando cambia el rango** — no
  en cada `setData` (la librería conserva el rango lógico) — y el rango que emite el propio chart
  se marca como _ya aplicado_: su `to` viene recortado a la última vela y re-aplicarlo
  recalcularía `barSpacing`, cerrando el hueco (zoom automático al panear hacia el futuro).
- **Par y velas atómicos**: `useMarketData` deriva `candles` **en el render** (`useMemo` sobre
  instrumento + timeframe + versión, no en un `useEffect`). Antes había un render con el timeframe
  nuevo y las velas del anterior; como el chart emite su rango en ese mismo flush, el auto-fetch
  medía las velas viejas con el paso nuevo → un «hueco» por cada par de velas → decenas de
  peticiones al **bajar** de timeframe (1h → 1m/5m/15m) y ninguna al subirlo (el paso crece).
  `planWindowRequests` suma además el techo de **peticiones** por pasada
  (`MAX_WINDOW_REQUESTS = 20`), que el techo de velas no limitaba con huecos pequeños.

## Riesgos y trampas

- **Buceo chart ↔ ventana** (T3): el eco de `setData` → evento de rango → fetch → `setData` es
  el riesgo nº 1; se resuelve con supresión de eco + techo, nunca con debounce como única defensa.
- **Memoria de indicadores**: calcular SMA/EMA/RSI sobre el trozo de la ventana falsea el
  calentamiento (trampa ya documentada en `proyectstate.md` §ventana ajustada); siempre calcular
  en la serie completa y recortar.
- **Cuota de `localStorage`**: auto-fetch agresivo + techo de 5000 velas por ventana puede
  llenar la cuota; `CandleRepository.save` ya mergea, pero conviene llevar la cuenta (hoy
  `count()` existe).
- **Una sola instancia de `lightweight-charts`**: la ventana **no** crea charts, solo estado →
  la invariante se mantiene; ojo al no montar más de una ventana «activa» con chart a la vez.
- **Tests**: `App.test.tsx` (32 tests) cubre fetch, recarga por instrumento/timeframe, estado
  vacío, errores e indicadores — es la superficie que reorganiza T2/T4.

## Fuera de alcance

- Instrumento/timeframe **por ventana** (multiplicador de pestañas tipo TradingView) — decisión
  explícita de este estudio: globales.
- Sincronización entre charts varios, dibujos (tendencias/soportes), marcadores de trades.
- `EquityChart` (no consume velas) y cualquier cambio de dominio/storage/proveedor.
- Reemplazar la descarga manual del sidebar (se conserva como atajo).

## Gates de cierre

```bash
pnpm test && pnpm typecheck && pnpm format:check && pnpm imports:check   # los cuatro en verde
pnpm docs:check                                                           # diagramas Mermaid
```

Y `docs/charts-data-flow.md` reflejando el flujo con ventana.

## Mensajes de commit sugeridos (AGENTS.md §Git: el agente no hace commits)

```
feat: add planWindowRequests for capped window auto-fetch
feat: add ChartWindow hook and per-view window registry
refactor: move visible/lines computation from MainArea into windows
feat: sync chart visible range with ChartWindow viewport
feat: fill window data gaps via repository and provider
feat: per-view window policies and active-window status
docs: describe the window abstraction in charts-data-flow
```
