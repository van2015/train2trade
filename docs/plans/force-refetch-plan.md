# Plan: re-descarga forzada del rango de la ventana

> **Estado: implementado (2026-12-22)** — T1…T4 completados con TDD (ver «Notas de
> implementación» al final).
>
> **Objetivo:** un botón que **vuelva a pedir al proveedor el rango que la ventana está
> mostrando**, ignorando lo que ya está almacenado, para remediar datos de velas **presentes pero
> incompletos/malos** (barra en curso guardada como cerrada, cierre provisional, velas truncadas
> por un corte de red, stale).
>
> **Fuentes:** código actual — `DataControls` («Descargar velas» → `useMarketData.onFetch` →
> `fetchMissing`), `WindowStore.ensureData` (auto-fetch por huecos de la ventana),
> `planWindowRequests`/`uncoveredSpans` (`src/api/windowFetch.ts`).
>
> **Rama:** `force-window-refetch` (creada desde `main`).
>
> **Alcance de ficheros:** `src/components/hooks/{fetchMissing,useChartWindow}.ts`,
> `src/components/molecules/DataControls.tsx`, `src/components/templates/AppSidebar.tsx`, el
> contrato `ChartWindow` (+ stub `test/support/windows.ts`) y sus tests. **No** toca
> `src/domain/**` ni `src/storage/**` ⇒ `docs/domain-diagram.md` **no** cambia; `proyectstate.md`
> sí al terminar.

## 1. Contexto

Hoy hay dos caminos de descarga y **ambos son por huecos**:

| Camino                   | Quién lo dispara                                   | Rango                                                              |
| ------------------------ | -------------------------------------------------- | ------------------------------------------------------------------ |
| `useMarketData.onFetch`  | botón «Descargar velas» del panel                  | fechas del panel (`buildRange`) o la última página si están vacías |
| `WindowStore.ensureData` | auto-fetch al abrir la pestaña / mover el viewport | `state.range` (acotado a `MAX_WINDOW_CANDLES`)                     |

Los dos llaman a `fetchMissing`, que calcula los **huecos** con `planWindowRequests(range,
available, …)`: compara el rango contra el repositorio y solo pide lo que falta. Por eso, si los
datos **existen pero están mal**, la respuesta es «todo cubierto» y no se pide nada — el problema
que ve el usuario en el gráfico no se arregla con ninguna de las dos acciones actuales.

La ventana es el alcance correcto: es lo que el usuario está mirando y `state.range` ya viene
acotado por `clampRangeWidth` a `MAX_WINDOW_CANDLES` (5000 velas ⇒ ≤ 5 páginas de 1000).

## 2. Decisiones

| #   | Decisión                     | Elección                                                                                                                                                                                               | Origen  |
| --- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------- |
| D1  | Alcance                      | El **rango de la ventana activa** (`state.range`). No el rango del panel: sus inputs son a nivel de día y no expresan lo visible                                                                       | Usuario |
| D2  | Mecanismo                    | `force` en `fetchMissing`: planifica el rango **aunque esté cubierto** (`available = []`). **Nunca se borra nada local**: el upsert del repositorio reemplaza lo existente y añade lo que falte        | Plan    |
| D3  | Anti-futuro (§12B)           | Intacto: `clampToPresent` dentro de `fetchMissing` + `freshRange` (cursor de sesión) en la ventana                                                                                                     | Plan    |
| D4  | Optimización «última página» | El refresh **no** aplica `clampToRecentWindow` (eso es del auto-fetch hacia el presente: aquí se pide el rango visible entero); sí `clampRangeWidth` y `freshRange`                                    | Plan    |
| D5  | API de `fetchMissing`        | Tercer parámetro pasa a opciones: `fetchMissing(deps, range, options?: { onPlanned?; force? })` — solo dos call sites (`ensureData` y el test de `onPlanned`)                                          | Plan    |
| D6  | Contrato de ventana          | `ChartWindow.refresh(): Promise<void>` → `ensureData(this.state.range, { force: true })`, junto a `reload`                                                                                             | Plan    |
| D7  | UI                           | Botón **«Re-descargar rango visible»** en `DataControls`, junto a «Descargar velas», `disabled={busy}`. Cableado en `AppSidebar`, que ya tiene `windows`, `nav` y `activeWindow` (**`App` no cambia**) | Plan    |
| D8  | Status                       | Mismo canal (`source.onStatus`): «X velas **re-descargadas** de BTC/USDT (1h)» cuando es forzado; los errores siguen con `describeFetchError`                                                          | Plan    |
| D9  | Series de perfil             | **No** se tocan las series de la temporalidad de cálculo de los perfiles (decisión del usuario: solo la serie visible)                                                                                 | Usuario |

## 3. Diseño

### 3.1 `fetchMissing`: `force`

```ts
export interface FetchOptions {
  /** Se dispara síncrono con el plan (antes de la primera página). */
  onPlanned?: (planned: number) => void
  /** Pide el rango entero aunque esté cubierto (D2): `available` cuenta como vacío. */
  force?: boolean
}

export async function fetchMissing(
  deps: FetchDeps,
  range: TimeRange,
  options: FetchOptions = {},
): Promise<FetchOutcome>
```

- Dentro del `try` de planificación: `const available = options.force ? [] : await deps.repository.find(...)`.
  El resto (alineación a la rejilla, troceado a `pageSize`, anti-futuro `clampToPresent`, dedup
  por repositorio, paralelo acotado) **no cambia**.
- Con `available = []`, `uncoveredSpans` devuelve el rango alineado a la rejilla (`alignUp`/
  `alignDown` con offset 0, igual que la primera descarga de cualquier serie) ⇒ ≤ 5 páginas.
- Comentario de intención: por qué `force` no borra (upsert = renovar sin arriesgar datos).

### 3.2 `WindowStore`: `refresh`

```ts
/** Re-pide el rango visible aunque esté cubierto (plan force-refetch, D1/D2/D4). */
refresh = async (): Promise<void> => {
  await this.ensureData(this.state.range, { force: true })
}
```

- `ensureData(range, options: { force?: boolean } = {})`:
  - mantiene `clampRangeWidth` (D1: ancho de ventana) y `freshRange` (D3: cursor anti-futuro),
  - aplica `clampToRecentWindow` **solo si no es forzado** (D4),
  - pasa `force` a `fetchMissing`,
  - mantiene el guard de `generation` (cambio de par en vuelo) y `source.reload()` cuando
    `planned > 0` (D10 del plan de paginación),
  - status con el verbo según `force` (D8).
- Rango sin decidir (`{}`) ⇒ `freshRange` devuelve `null` ⇒ no-op (en la práctica el chart emite
  su rango al montar).

### 3.3 Contrato `ChartWindow`

Nuevo miembro `refresh(): Promise<void>` en la interfaz (`useChartWindow.ts`) + `test/support/
windows.ts` (el stub de tests lo implementa como `async () => {}`, como `reload`).

### 3.4 UI

```tsx
// DataControls: un prop más y el botón hermano del actual
onRefresh: () => void
…
<div className="field__row">
  <Button disabled={busy} onClick={handleFetch}>…</Button>
</div>
<Button disabled={busy} onClick={onRefresh} data-testid="refresh-window">
  Re-descargar rango visible
</Button>
```

- `AppSidebar` ya calcula `activeWindow = windowForView(nav.view, windows)` (línea 266) y
  `fetching = data.busy || win.busy` (línea 270): solo hay que pasar
  `onRefresh={activeWindow.refresh}` por `DataSection` → `DataControls`. **`App` no cambia.**
- El botón refresca la ventana de la **pestaña activa** (en pestañas sin ventana propia,
  `windowForView` devuelve la del gráfico).

## 4. Alternativas descartadas

| Alternativa                                          | Por qué se descarta                                                                                                                         |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Borrar el rango local y re-pedir («invalidate» real) | Si la descarga falla a mitad se pierden datos que ya estaban; el upsert renueva igual sin riesgo (D2)                                       |
| Reutilizar el botón actual con un checkbox «forzar»  | El rango del panel es por **días** y no expresa lo visible; además mezclaría dos semánticas en un botón                                     |
| Forzar también en el auto-fetch de la ventana        | Rompería el reporte de «última página» (`anchored-window-fetch-plan.md` D1) y multiplicaría peticiones en cada paneo                        |
| Auto-refresh al detectar velas stale/incompletas     | Magia no pedida: pelea con el feed en vivo, dispara descargas sin que el usuario lo pida y no hay forma fiable de validar OHLCV contra nada |
| Refrescar también las series de cálculo de perfiles  | Decisión del usuario (D9); queda como follow-up en §8 del plan `frvp-lower-timeframe-plan.md`                                               |

## 5. Rondas TDD

Convención: rojo → verde → `pnpm test && pnpm typecheck && pnpm format:check && pnpm imports:check`.

- **T1 — `fetchMissing`** (`test/components/hooks/fetchMissing.test.ts`):
  - `force` en un rango **ya cubierto** vuelve a llamar al proveedor y lo guarda (2ª pasada:
    `provider.getCandles` otra vez, `loaded` = rango entero);
  - re-pedir **no duplica** velas: pasada por `StorageCandleRepository` real y `count`/`find`
    sin crecer (upsert) — el repo falso de `test/support` acumula, por eso se usa el real;
  - `force` sigue recortando al presente (`clampToPresent`: un `to` futuro no se pide);
  - sin `force` nada cambia (regresión del comportamiento por huecos);
  - `onPlanned` sigue funcionando desde la forma-options.
- **T2 — Ventana** (`test/components/hooks/useChartWindow.test.tsx`):
  - `refresh()` pide el rango visible entero aunque el repo esté cubierto (el proveedor recibe
    las páginas del rango, no solo el hueco);
  - un rango que llega al presente se pide **entero** (sin `clampToRecentWindow`);
  - respeta el cursor (nada más allá del cursor en sesiones) y `clampRangeWidth` (≤ 5000 velas);
  - informa status «re-descargadas» y recarga la serie (`reload`);
  - rango sin decidir ⇒ no-op; cambio de par en vuelo ⇒ el guard de `generation` corta.
- **T3 — UI**: `DataControls.test.tsx` (botón presente, llama a `onRefresh`, deshabilitado con
  `busy`), `AppSidebar` cablea `activeWindow.refresh` (test de props) y **E2E** en
  `App.test.tsx`: click en «Re-descargar rango visible» → el proveedor vuelve a servir el rango
  visible y el status lo cuenta («re-descargadas»).
- **T4 — Documentación** (§9).

## 6. Invariantes

- **Nunca se borran datos locales**: `force` solo añade/reemplaza por upsert.
- **Anti-futuro (§12B)**: un refresh no pide más allá de `Date.now()` ni del cursor de sesión.
- **Coste acotado**: ≤ `MAX_WINDOW_CANDLES` (5000) velas ⇒ ≤ 5 páginas de 1000, en paralelo
  acotado y con dedup por repositorio (fix de `frvp-lower-timeframe-plan.md`).
- **Sin regresiones**: el botón actual y el auto-fetch siguen siendo por huecos (solo se añade
  la opción `force`).
- Sin cambios en `src/domain/**` ni `src/storage/**` ⇒ `domain-diagram.md` intacto.

## 7. Riesgos conocidos

- **El proveedor no tiene esos datos**: si devuelve menos velas (o nada), nada cambia — el botón
  no inventa datos; el status muestra `loaded` y, si falla, el error traducido (`describeFetchError`).
- **Ventana sin rango decidido** (`{}`): no-op; en la práctica el chart emite su rango al montar.
- **Doble click**: el dedup por repositorio evita páginas duplicadas en vuelo; si la primera pasada
  ya terminó, la segunda vuelve a planificar (≤ 5 páginas, coste conocido).
- **Feed en vivo activo**: re-pedir refresca la vela en curso con la versión del exchange y el
  siguiente tick la vuelve a escribir — es el comportamiento deseado.
- **`localStorage`** (`DEFAULT_CANDLE_STORE` es `indexeddb`; el selector permite `storage`): el
  upsert reemplaza claves existentes ⇒ la cuota no crece por este botón.

## 8. Fuera de alcance (v2+)

- Refrescar las series de la temporalidad de cálculo de los perfiles FRVP (§8 del plan
  `frvp-lower-timeframe-plan.md`).
- Detección/refresh automático de velas stale o truncadas.
- Refresco por múltiples temporalidades de golpe o «todo el historial del par».
- Auditoría de qué rango se re-pidió y cuándo (más allá del `status`).

## 9. Documentación al terminar

- `docs/proyectstate.md`: sección nueva «Plan: re-descarga forzada del rango de la ventana
  (completa, AAAA-MM-DD)» con la tabla de módulos e invariantes.
- Este plan: estado _implementado_ + notas de implementación (T1…T4 y deltas).
- `pnpm format` (Markdown incluido) y los cuatro comandos de AGENTS.md en verde; `pnpm docs:check`
  (no debería haber bloques Mermaid nuevos).
- Mensaje de commit sugerido (AGENTS.md §Git: no se hace commit):
  `feat: add a button to re-request the visible window range`

## 10. Notas de implementación

**T1…T4 completados con TDD (2026-12-22)** — `pnpm test && pnpm typecheck && pnpm format:check &&
pnpm imports:check` en verde (**1880 tests**, 133 ficheros; **+13** de este plan).

- **T1 — `fetchMissing`**: `FetchOptions { onPlanned, force }` (el 3.º parámetro dejó de ser el
  callback) + 3 tests (force pide el rango cubierto, re-pedir no duplica —upsert con
  `StorageCandleRepository` real—, force sigue recortando al presente).
- **T2 — Ventana**: `ChartWindow.refresh()` → `ensureData(state.range, { force: true })`, sin
  `clampToRecentWindow` (D4) pero con `clampRangeWidth` y `freshRange` (D1/D3), status
  «re-descargadas» + 5 tests.
- **T3 — UI**: botón en `DataControls` (`onRefresh`) cableado en `DataSection` desde
  `activeWindow.refresh` (AppSidebar ya tenía la ventana activa; **`App` no cambió**) + 2 tests
  de unidad y 1 E2E en `App.test`.
- **T4 — Documentación**: `proyectstate.md` y este plan.

Dos deltas respecto al borrador:

1. **`planWindowRequests` ganó `PlanOptions.force` (D5 cambiado)**: la solución inicial
   (`available = []` en `fetchMissing`) **perdía el offset de la rejilla de la serie** — con una
   vela no alineada a la época (un instrumento con sesión desplazada, o el rango de una sola
   vela del E2E) el tramo alineado quedaba vacío y **no se planificaba nada**, que es
   precisamente el caso que el botón quiere arreglar. Ahora `force` se expresa en el
   planificador: tramo **entero alineado con el offset de `available[0]`**, y `fetchMissing`
   sigue leyendo el repositorio siempre.
2. **Guard de `generation` sin test nuevo**: vive en `ensureData`, compartido con el auto-fetch
   («cambio de par en vuelo»), cuyos tests ya lo cubren; duplicarlo no añadía señal.

Detalle de E2E: el chart mock solo emite su rango visible en `fitContent` si el test enciende
`chartEvents.emitRangeOnFitContent` — sin ese rango decidido `refresh` no tendría qué pedir.
