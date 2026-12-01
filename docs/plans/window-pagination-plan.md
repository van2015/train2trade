# Plan: paginación de descarga del chart (sin número fijo de velas)

> **Estado: implementado (2026-11-30).** — T1…T6 completados con TDD.
> **Objetivo:** que el recuento de velas descargadas lo decida **lo que falta en la ventana/rango
> tras leer el repositorio**, no una constante. La auto-carga de la ventana y el botón manual
> comparten un único cálculo (repositorio → huecos → páginas ≤ 1000) y se eliminan los techos que
> hoy dejan rangos a medias; a cambio, **la ventana tiene ancho máximo** (zoom out incluido), que es
> el único tope.
> **Fuentes:** `docs/architecture.md` (§2 Market Data), `docs/proyectstate.md` («Pendiente →
> Inmediato»: _paginación de rangos que superen `MAX_CANDLES`_; y «Serie temporal de la UI»),
> `docs/plans/window-plan.md` (arquitectura de ventana/planificador), `docs/charts-data-flow.md`,
> exploración del código.
> **Alcance:** `src/api/windowFetch.ts`, `src/components/hooks/**`, documentación de flujo. **No**
> toca `src/domain/**`, `src/storage/**` ni el contrato `MarketDataProvider` — `binanceProvider.ts`
> y `candleRequest.ts` quedan intactos (1 petición = 1 página ≤ `MAX_CANDLES`, tope real de la API)
> → `docs/domain-diagram.md` **no** cambia.

## 1. Contexto — qué hay hoy y qué corta

| Hoy                                                                                                              | Problema                                                                                                                                                                                  |
| ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `onFetch` (botón «Descargar velas») → `provider.getCandles(range)` en **una sola petición** (`useMarketData.ts`) | `candleLimitForRange` pone `limit = min(rango, 1000)`: un rango largo devuelve **silenciosamente las velas más antiguas** del tramo, y **no mira el repositorio** (re-pide lo que ya hay) |
| `planWindowRequests` corta con `budget = MAX_WINDOW_CANDLES` (5000) y `break` a las `MAX_WINDOW_REQUESTS` (20)   | Una ventana ancha queda **a medias sin reanudación**; `resolveRange` además **recorta el rango querido** (también los cerrados) a 5000                                                    |
| El recuento lo deciden `MAX_CANDLES`/`MAX_WINDOW_CANDLES`, no los huecos                                         | Contradice el requisito (§2): «el número de velas lo determinan los datos que faltan en la ventana **después de recuperar del repositorio**»                                              |
| `source.reload()` solo en el camino de éxito de `ensureData`                                                     | Un fallo a mitad deja las páginas ya guardadas **invisibles** hasta la próxima recarga                                                                                                    |
| El viewport no tiene ancho máximo                                                                                | Con datos dispersos o paneando al futuro, el rango temporal querido puede implicar millones de velas de 1m (cuota ~5 MB y cientos de peticiones)                                          |
| `BinanceProvider.getCandles` = 1 HTTP por llamada (`limit ≤ 1000`)                                               | Correcto y **se conserva**: es el tope real de la API. La paginación es un problema de quién planifica, no del proveedor                                                                  |

```mermaid
flowchart TB
    subgraph Flujos["Flujos (D1: mismo cálculo)"]
        C["Chart emite rango visible"] --> W["WindowStore.setVisibleRange<br/>(D2: acota el ancho máximo)"]
        B["Botón «Descargar velas»<br/>(fechas = rango · sin fechas = D5)"]
    end
    W --> FM["fetchMissing (D6)"]
    B --> FM
    FM --> R["repository.find → serie actual"]
    R --> P["planWindowRequests<br/>huecos = rango − repositorio (D3: sin techos)"]
    P -->|"N páginas ≤ 1000, paralelo acotado (≤5)"| Prov["provider.getCandles<br/>(1 HTTP = 1 página)"]
    Prov --> S["repository.save (merge + dedupe)"]
    S --> L["reload() SIEMPRE (D10) + status"]
    L -.->|"pan posterior / hueco nuevo"| C
```

## 2. Decisiones

| #   | Decisión                     | Elección                                                                                                                                                                                                                                      | Origen                      |
| --- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| D1  | Alcance                      | **Auto-carga + botón manual unificados**: los dos pasan por el mismo cálculo (repositorio → huecos → páginas). El botón conserva sus fechas como _rango a cubrir_ y deja de truncar en 1000                                                   | **Usuario, 2026-11-30**     |
| D2  | Techo total de velas         | **Sin tope de recuento**: manda lo que falta y se pagina hasta cubrir. **Pero la ventana tiene ancho máximo** (`MAX_WINDOW_CANDLES`, zoom out incluido): el tope es el tamaño del **viewport**, no un número de importación                   | **Usuario, 2026-11-30**     |
| D3  | Dónde vive la paginación     | En el **planificador** (`windowFetch.ts`): se quitan los techos de cobertura y se planifican todas las páginas. El proveedor sigue siendo «1 petición = 1 página»                                                                             | **Usuario, 2026-11-30**     |
| D4  | Cuota de localStorage        | **Reportar y parar**: status de error legible, se conserva lo ya cargado (y se recarga para verlo); **sin poda automática** de series                                                                                                         | **Usuario, 2026-11-30**     |
| D5  | Botón sin fechas             | Rango reciente `recentRange()` = últimas `MAX_CANDLES` (1000) → **1 sola página**; el hueco por detrás lo cubre la auto-carga de la ventana. (Revisión 2026-11-30: el arranque original de 5000 pedía 5 páginas en serie en el primer render) | **Usuario, 2026-11-30**     |
| D6  | Código compartido            | Función libre `fetchMissing(deps, range)` en `src/components/hooks/fetchMissing.ts`; `MarketDataSource` **no cambia** (su forma ya es la de `deps`) y el bucle de peticiones en vuelo (`inFlight`) se muda ahí                                | Plan                        |
| D7  | Extremo que recorta el acote | Preservar **`to`** (el presente siempre visible cuando el zoom out revienta el ancho máximo)                                                                                                                                                  | Plan (marcado para revisar) |
| D8  | Tiempo futuro                | El rango pedido **no se extiende más allá del presente** (`to = min(to, now)`; `from > now` → sin llamadas): sin páginas sabidamente vacías ni «0 velas cargadas» al paneo al futuro                                                          | Plan                        |
| D9  | Demasiados huecos            | Si los huecos de una pasada superan `MAX_WINDOW_REQUESTS` (20) se **fusiona el tramo completo** en páginas ≤ 1000 (el merge del repositorio absorbe el solape) en lugar del `break` actual que **abandona** el resto del rango                | Plan                        |
| D10 | Fallo a mitad de descarga    | `source.reload()` **siempre** (éxito o error): lo ya guardado se ve; el error queda en el status y «Reintentar» retoma desde lo que falte                                                                                                     | Plan                        |

## 3. Diseño

### 3.1 Ventana con ancho máximo — el tope es del viewport, no de la importación (D2/D7)

`clampRangeWidth(range, timeframe, max = MAX_WINDOW_CANDLES)`: ancho en velas
`(to − from) / timeframe.ms + 1`; si supera `max` → `from' = to − (max − 1) · timeframe.ms`
(preserva `to`, D7); límites sin decidir → sin tocar. Vive en `windowFetch.ts` (pura, al lado del
planificador) y `MAX_WINDOW_CANDLES` cambia de semántica — de _techo de importación_ a _ancho
máximo de la ventana_ — conservando el valor 5000 sancionado en `window-plan.md`.

Se aplica en **dos entradas** con la misma helper:

1. **`WindowStore.setVisibleRange`** (el viewport que se expone y se fetcha):

```ts
setVisibleRange = (range: TimeRange): void => {
  const clamped = clampRangeWidth(range, this.source.timeframe)
  // Eco puro (mismo rango, sin acotar) → no hace nada. Si hubo que acotar,
  // se guarda aunque sus valores coincidan: el chart está mostrando el rango ancho.
  if (equivalentRanges(clamped, range) && equivalentRanges(range, this.state.range)) return
  this.apply({ range: clamped })
  void this.ensureData(clamped)
}
```

2. **`ensureData`** (defensa para el rango inicial persistido por una versión previa, que pudo
   grabarse sin acotar).

**Rebote del zoom out.** El chart debe volver a aplicar el rango acotado. El guard actual de
`applyViewport` («salta si es equivalente al **último aplicado**») lo bloquearía cuando el
acotado coincide con lo ya aplicado. Se cambia a **«último rango emitido por el chart»**: un
`emittedRef` que actualiza la propia suscripción `subscribeVisibleTimeRangeChange`. Así
`applyViewport` solo salta los ecos de la emisión del chart (su propósito original: no reafirmar el
`to` recortado) y **cualquier rango de la ventana distinto del último emitido se aplica**. Bucle
resultante, estable:

```
chart emite W (ancho) → ventana acota a C → nueva identidad de range → efecto [win.range]
→ applyViewport(C): C ≢ W(emitido) → setVisibleRange(C) → chart emite C → eco equivalente → estable
```

`equivalentRanges` (tolerancia 1000 ms) no cambia; el efecto `[win.range]` ya depende de la
identidad del objeto, que `apply` renueva.

**Alternativa descartada:** acotar en el chart con `minBarSpacing` — acota **barras visibles**, no el
ancho temporal (con datos dispersos el rango temporal sigue disparándose) y mete política de ventana
dentro de lightweight-charts.

### 3.2 `fetchMissing`: un solo bucle para los dos flujos (D1/D6)

```ts
// src/components/hooks/fetchMissing.ts  (nuevo)
export interface FetchOutcome {
  /** Peticiones planificadas (0 ⇒ no había nada que pedir; el llamante no muestra status). */
  planned: number
  /** Velas guardadas en esta pasada. */
  loaded: number
  /** Primer error que paró la pasada; las páginas anteriores ya están guardadas. */
  error?: unknown
}

export async function fetchMissing(
  deps: {
    instrument: Instrument
    timeframe: Timeframe
    repository: CandleRepository
    provider: MarketDataProvider
  },
  range: TimeRange,
): Promise<FetchOutcome>
```

Flujo:

1. **Acota al presente** (D8): `to = min(range.to, Date.now())`; `from > to` → `{planned: 0, loaded: 0}`.
2. **Lee el repositorio** en el momento (`repository.find(instrument, timeframe)`): los huecos se
   miden contra lo último guardado — es exactamente «después de haber recuperado datos de
   repositorio». (Re-parseo del JSON por llamada: coste asumido, anotado en §8.)
3. **Planifica** con `planWindowRequests(wanted, available, timeframe)` (§3.3, sin techos).
4. **Pagina en paralelo acotado** (`MAX_PARALLEL_PAGES = 5`): dedupe en vuelo (el mapa `inFlight`
   **se muda aquí** desde `useChartWindow.ts` — misma clave `par|rango`), `provider.getCandles` →
   `repository.save` (merge + dedupe). **Primer error ⇒ deja de lanzar** y devuelve el acumulado
   (D4); las páginas ya en vuelo terminan y se guardan.
5. Devuelve el `FetchOutcome`. **No recarga ni pone status**: lo deciden los llamantes (D10).

Llamantes:

- **`WindowStore.ensureData`**: `busy` → `fetchMissing(source, wanted)` (tras `freshRange`
  anti-futuro + clamp) → `finally { source.reload() }` → status; `planned === 0` → sin status (hoy
  no hace nada, se conserva); `generation` en vuelo se descarta como ahora.
- **`useMarketData.onFetch(range)`**: `range ?? { to: Date.now() }` (D5) → `fetchMissing` →
  `finally { reload() } → status siempre (acción explícita necesita feedback): `loaded === 0` →
  «No hay datos que descargar en el rango (todo cubierto)».
- **Texto de error**: `describeFetchError(error, loaded)` en el mismo módulo —
  `QuotaExceededError` → «Almacenamiento lleno: se han guardado N velas; libera espacio (p. ej.
  borra un instrumento sin uso)»; el resto → `describeError`.

### 3.3 Planificador sin techos de cobertura (D3/D9)

En `windowFetch.ts`:

- **`resolveRange` deja de recortar rangos cerrados** (`end = min(to, start + room)` desaparece):
  un rango con `from` y `to` decididos se planifica **entero**. Los límites **abiertos** siguen
  anclándose al ancho máximo (un solo `to` ⇒ últimas `MAX_WINDOW_CANDLES` velas; es el mecanismo
  de D5). `from > to` → `RangeError` (contrato intacto).
- **Se elimina el `budget = MAX_WINDOW_CANDLES`**: los huecos suman ≤ ancho del rango pedido, y el
  ancho lo puso quien llamó (ventana acotada o fechas del botón).
- **`break` por `MAX_WINDOW_REQUESTS` → coalescing (D9)**:

```ts
const gaps = uncoveredSpans(wanted, available, timeframe)
if (gaps.length > MAX_WINDOW_REQUESTS) {
  // Huecos patológicos (serie poco densa): mejor re-pedir el tramo entero
  // (el merge del repo absorbe el solape) que abandonar la cobertura como hoy.
  return splitIntoRequests({ from: gaps[0].from, to: gaps[gaps.length - 1].to }, timeframe)
}
return gaps.flatMap((gap) => splitIntoRequests(gap, timeframe))
```

Las peticiones por pasada quedan acotadas a `max(20, ceil(ancho / 1000))` **sin** dejar huecos sin
cubrir. `splitIntoRequests` no cambia: página ≤ `MAX_CANDLES`.

### 3.4 Fallo, cuota y presente (D4/D8/D10)

- La pasada se detiene en el **primer** error (red o cuota): nada de reintentar páginas tras un
  fallo; lo guardado en páginas anteriores **persiste** (se guarda por página) y los llamantes
  **recargan siempre** (D10) → el usuario ve lo parcial y «Reintentar» planifica lo que falte.
- Detección de cuota: `error.name === 'QuotaExceededError'` (o `QuotaExceededError` como nombre)
  → mensaje amable vía `describeFetchError`; cualquier otro error → `describeError` (patrón actual).
- D8 evita la clase entera de peticiones al futuro: el paneo al hueco derecho ya no emite
  «0 velas cargadas».

## 4. Contratos propuestos

```ts
// src/api/windowFetch.ts (cambia)
export function clampRangeWidth(range: TimeRange, timeframe: Timeframe, max?: number): TimeRange
export function planWindowRequests(range, available, timeframe): TimeRange[]
//  - rangos cerrados: sin recorte por MAX_WINDOW_CANDLES (solo se anclan los abiertos)
//  - gaps > MAX_WINDOW_REQUESTS → tramo completo troceado (D9), nunca break

// src/components/hooks/fetchMissing.ts (nuevo)
export interface FetchOutcome { planned: number; loaded: number; error?: unknown }
export async function fetchMissing(deps: FetchDeps, range: TimeRange): Promise<FetchOutcome>
export function describeFetchError(error: unknown, loaded: number): string

// src/components/hooks/useMarketData.ts (cambia)
const onFetch = async (range: TimeRange | undefined) => { /* fetchMissing + reload + status */ }
//  sin fechas ⇒ { to: Date.now() } (D5)

// src/components/hooks/useChartWindow.ts (cambia)
setVisibleRange(range)   // acota el ancho (D2) antes de guardar/fetchear
private ensureData()      // clamp + freshRange + fetchMissing + finally reload (D10)

// src/components/organisms/CandleChart.tsx (cambia)
//  viewportRef (último aplicado) → emittedRef (último emitido por el chart) para el guard de applyViewport
```

## 5. Mapa de cambios por fichero

| Fichero                                          | Cambio                                                                                                                                                        |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/api/windowFetch.ts`                         | `clampRangeWidth` nuevo; `resolveRange` sin recorte de cerrados; `budget` fuera; `break` → coalescing (D9); doc de `MAX_WINDOW_CANDLES` como ancho de ventana |
| `src/components/hooks/fetchMissing.ts`           | **Nuevo**: bucle compartido (D8 + plan + páginas + `inFlight` mudado) + `describeFetchError`                                                                  |
| `src/components/hooks/useChartWindow.ts`         | clamp en `setVisibleRange` y en `ensureData`; delega en `fetchMissing`; `finally` con `reload` (D10); retira su `load`/`inFlight`                             |
| `src/components/hooks/useMarketData.ts`          | `onFetch` → `fetchMissing` (D1); sin fechas ⇒ `{ to: now }` (D5); status según `FetchOutcome`                                                                 |
| `src/components/organisms/CandleChart.tsx`       | Guard del viewport por **último rango emitido** (rebote del clamp, §3.1)                                                                                      |
| `src/api/binanceProvider.ts`, `candleRequest.ts` | **Sin cambios** (1 petición = 1 página ≤ `MAX_CANDLES`)                                                                                                       |
| `docs/charts-data-flow.md`                       | Flujo nuevo: huecos sin techos, páginas hasta cubrir, acote del viewport (3 puntos con los techos actuales)                                                   |
| `docs/proyectstate.md`                           | «paginación de rangos que superen `MAX_CANDLES`» y «Serie temporal… no hay paginación» → resueltos al implementar; sección del plan                           |

## 6. Rondas TDD

Convención: rojo → verde → `pnpm test && pnpm typecheck && pnpm format:check && pnpm imports:check`.

- **T1 — planificador puro sin techos** (`windowFetch.ts` ↔ `windowFetch.test.ts`).
  _Rojo:_ rango cerrado mayor que 5000 → plan **completo** (todas las páginas ≤ 1000, ninguna
  abandonada) — hoy truncaba; más de `MAX_WINDOW_REQUESTS` huecos → coalescido y **cubierto** —
  hoy hacía `break`; `clampRangeWidth` (≤ máximo intacto, > máximo recorta preservando `to`, sin
  límites decididos no toca). Los tests existentes que fijan `budget`/`break` se **reescritan con
  nota** (cambio de contrato deliberado, igual que `list()` en el plan de robustez).
- **T2 — `fetchMissing` compartido** (`fetchMissing.test.ts` nuevo, con repo/proveedor falsos).
  _Rojo:_ no re-pide lo disponible del repositorio; páginas secuenciales con `limit ≤ 1000`;
  dedupe de dos llamadas concurrentes al mismo rango; error a mitad ⇒ para, `loaded` parcial y
  posteriores páginas **sin** pedirse; cuota ⇒ `error` presente con `loaded > 0`; `to` futuro
  recortado y `from > now` ⇒ `planned: 0` sin llamadas; sin huecos ⇒ `planned: 0`.
- **T3 — ventana: acote + delegación** (`useChartWindow.test.tsx` + `CandleChart.test.tsx`).
  _Rojo:_ `setVisibleRange` más ancho que el máximo ⇒ rango expuesto acotado (preserva `to`) y
  `ensureData` no pide el rango ancho; auto-carga con **30 huecos** ⇒ se cubren todos; error ⇒
  `busy: false` + status de error + **`reload` llamado** (parcial visible). En `CandleChart`:
  cuando la ventana guarda un rango distinto del **último emitido** por el chart, `applyViewport`
  lo aplica (rebote del zoom out) — con el guard actual («último aplicado») el test queda en rojo.
- **T4 — botón manual unificado** (`useMarketData.test.tsx`; `DataControls` sin cambios de UI).
  _Rojo:_ rango de fechas > 1000 ⇒ N llamadas paginadas y **cobertura total** en el repositorio
  (el proveedor fake cuenta llamadas); no re-pide lo que ya hay; sin fechas ⇒ rango anclado al
  presente con ancho máximo (D5); `loaded === 0` ⇒ status «todo cubierto»; cuota ⇒ status legible.
- **T5 — E2E de aceptación** (`App.test.tsx`).
  _Rojo:_ descarga por fechas de 2 años (1h) ⇒ > 1000 velas en el repo con el proveedor paginando;
  pan a un hueco ancho ⇒ se completa; cuota forzada ⇒ error en el sidebar y lo ya cargado se ve.
- **T6 — documentación**: `charts-data-flow.md` (diagrama + tabla de flujos), `proyectstate.md`
  (pendientes → resueltos), notas de este plan.

## 7. Invariantes

- **1 petición = 1 página ≤ `MAX_CANDLES`**: el contrato `MarketDataProvider` y el proveedor no
  cambian; `MAX_CANDLES` es tope de página/API, **nunca** recuento de importación.
- **El recuento lo decide la diferencia** ventana/rango − repositorio; ninguna constante corta la
  cobertura (los únicos límites: ancho del viewport, presente, cuota y errores).
- **Ancho de ventana ≤ `MAX_WINDOW_CANDLES`**, zoom out incluido (el clamp rebota en el chart).
- **Anti-futuro** (cursor de sesión) y **`to ≤ now`** recortan **antes** de planificar (§7B/§2.3).
- **Todo lo guardado antes de un fallo se ve** (`reload` siempre) y ninguna lectura/escritura lanza
  hacia la UI.
- **Dedupe en vuelo**: dos ventanas o ventana + botón no piden el mismo trozo a la vez.
- Sin cambios en `domain/`, `storage/` ni `MarketDataProvider` → `domain-diagram.md` no cambia.

## 8. Riesgos y trampas

- **Nuevo camino de eco chart ↔ ventana** (el rebote del clamp): es la ruta de riesgo nº 1 ya
  documentada en `window-plan.md`; se defiende con el guard por último emitido + el test de rebote
  de T3. Un `applyViewport` que nunca salta (o que salta siempre) rompe zoom o dispara bucles.
- **Rangos cerrados sin techo** (fechas manuales): un rango enorme pagina hasta el agotar la cuota;
  lo mitiga D4 (reportar y parar) y el paginado secuencial. Riesgo residual: quemar cuota de la API
  de Binance en rangos absurdos — si duele, follow-up: presupuesto de peticiones por pasada con
  reanudación (no de velas).
- **Relectura del repo por llamada** (`JSON.parse` completo): ya lo hace `save` por página; asumido,
  follow-up si crece.
- **Coalescing (D9)** re-pide velas ya disponibles cuando la serie es poco densa: ancho de banda
  aceptado a cambio de no abandonar cobertura.
- **Rango persistido ancho** de una versión previa: lo acota `ensureData` (§3.1, entrada 2).
- **Coste O(n²) de `save`** (serializa la serie entera por página): preexistente; con páginas de
  1000 y series largas puede notarse — anotar en notas si los tests de tiempo lo confirman.
- **Tests en rojo deliberados**: T1 reescribe los que fijan `budget`/`break`; el «red» de T3 depende
  del guard actual de `applyViewport` (verificar el orden: rojo antes de tocar `CandleChart`).

## 9. Fuera de alcance

- **«Cargar más» / paginación en la UI de la serie** (pendiente distinto de `proyectstate.md`): la
  ventana auto-carga, la UI no grega controles nuevos.
- **Agregación desde menor granularidad** (§2): pedir 1m para 6 meses sigue sin ser escalable; este
  plan **acota el viewport**, no sustituye la agregación.
- **Podado/rotación de series** por cuota (D4 excluye poda) y límite de peso de la API.
- **Otros proveedores** (§2): el contrato no cambia, pero la paginación por página es comportamiento
  del planificador, no del nuevo proveedor.
- **Auto-descarga inicial sin usuario**: con el repo vacío el arranque sigue esperando al botón
  (no se descarga nada sin intervención).

## 10. Gates de cierre

```bash
pnpm test && pnpm typecheck && pnpm format:check && pnpm imports:check   # los cuatro en verde
pnpm docs:check                                                            # diagramas Mermaid
```

Y `docs/charts-data-flow.md` + `docs/proyectstate.md` reflejando el flujo sin techos.

## 11. Mensajes de commit sugeridos (AGENTS.md §Git: el agente no hace commits)

```
feat: drop coverage caps from the window request planner
feat: add shared fetchMissing driven by repository gaps
feat: clamp chart window width and paginate manual downloads
docs: record window pagination plan
```

## Notas de implementación (2026-11-30)

T1–T6 completados. Tests: **+26 netos** (1515 total): `windowFetch` (15), `fetchMissing` (12),
`useChartWindow` (+3), `CandleChart` (+1), `useMarketData` (+4) y `App` (+3 de aceptación).
Diferencias respecto a los contratos propuestos de arriba:

- **T3 no tocó `CandleChart.tsx`**: el plan asumía que el guard de `applyViewport` era «último
  _aplicado_» y había que cambiarlo a «último _emitido_». En realidad `viewportRef` lo actualiza
  **también la suscripción** (es «último emitido o aplicado»), así que el rebote del acote ya
  funcionaba; el test T3 queda como red de seguridad (verde desde el primer momento).
- **Seam `onPlanned` en `fetchMissing`** (no previsto): `ensureData` no puede saber si habrá
  peticiones sin planificar dos veces, y encender `busy` a ciegas notificaba de más en un rango ya
  cubierto — lo capturó el test existente «setVisibleRange guarda el rango y notifica» (una sola
  notificación), que se resolvió añadiendo el seam en vez de reescribir el test.
- **El test de troceado de T1 a nivel ventana (12 páginas) se migró en T3 al test de acote (5
  páginas)**: el tope vive ahora en el viewport (`clampRangeWidth`), no en la planificación.
- **T4 migró 2 E2E**: la descarga sin fechas pasó de 1 llamada a **5 páginas** (D5; el fake
  devuelve siempre la misma kline y el repositorio la deduplica) y el `endTime` del rango de fechas
  se alinea a velas (`1706742000000`, la última vela de 1h del tramo — misma cobertura, D1).
- **T5 (aceptación) salió verde a la primera**: la integración completa (DataControls →
  `fetchMissing` → `BinanceProvider` paginando → repositorio → UI) ya estaba cubierta por las
  pruebas unitarias; los 3 E2E la fijan extremo a extremo.
- **Status**: la ventana no muestra nada cuando `planned === 0` (comportamiento previo conservado);
  «todo cubierto» es solo del botón, donde la acción explícita necesita respuesta.

### Correcciones de carga tras probar en el navegador (2026-11-30/12-01)

Cuatro defectos verificados en el navegador (5 llamadas seguidas al primer render, llamadas
repetidas al panear y llamadas que se cortaban con huecos visibles) + un requisito nuevo de
interacción:

- **T1 — páginas alineadas a la rejilla**: `planWindowRequests` alinea los bordes del hueco
  (`alignUp`/`alignDown`, offset = primera vela `%` paso; epoch para Binance). Antes cada frontera
  perdía la vela que la atravesaba y Binance la devolvía en un `limit=1` posterior: 4 costuras en
  4999 velas. Tests migrados: fixtures `T0` → `1_700_002_800_000` epoch-alineada.
- **T2 — D5 revisado**: el botón sin fechas usa `recentRange(timeframe)` = últimas `MAX_CANDLES`
  (1000) → **1 sola página** en el arranque (antes 5 secuenciales por el ancla `now − 4999h`).
- **T3 — páginas en paralelo**: worker pool en `fetchMissing` con `MAX_PARALLEL_PAGES = 5`;
  `onFailure` se marca en el momento de la rechazo. **Trampa**: `loaded += await …` pierde
  actualizaciones (el operando izquierdo se lee antes del `await`) — siempre partir en dos
  sentencias.
- **T4 — extrapolación del viewport**: lightweight-charts recorta `timeRangeForLogicalRange` a
  `[primera, última]`, así que la ventana nunca se enteraba de los huecos más allá de los extremos
  («no llama más veces»). La suscripción lee `getVisibleLogicalRange()` y traduce los bordes con
  `GapScale.timeAtIndex()`; el valor de la librería queda de respaldo.
- **Gate de gesto (requisito nuevo)**: `viewportGate.ts` (`bindViewportGate`) mantiene el rango
  **pendiente** mientras el puntero está abajo o dura la ráfaga de rueda y lo entrega **una sola
  vez**, al soltar (`pointerup`/`pointercancel`/`click`) o tras `ZOOM_QUIET_MS` (100 ms) de
  silencio. Sin gesto la entrega es inmediata (los cambios programáticos no se retrasan). Cubierto
  a tres niveles: unitario del gate, `CandleChart` (arrastre y zoom) y E2E en `App` (una sola
  petición por gesto). **Trampa**: los promises sin drenar envenenan el mapa `inFlight` del módulo
  y arrastran timeouts al resto del fichero — drenar en `finally`.

### Mensajes de commit sugeridos (AGENTS.md §Git: el agente no hace commits)

```
feat: drop coverage caps from the window request planner
feat: add shared fetchMissing driven by repository gaps
feat: clamp chart window width and delegate window fetches to fetchMissing
feat: unify manual download with window gap fetching
test: add end-to-end acceptance for window pagination
docs: record window pagination plan
fix: align window request pages to the candle grid
feat: fetch a single page for the no-dates manual download
feat: fetch window pages in parallel with a bounded pool
feat: extend the emitted viewport range into the visible gap
feat: coalesce chart viewport emissions into one request per gesture
```
