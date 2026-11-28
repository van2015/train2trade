# Plan: persistencia del estado del gráfico de análisis

> **Estado: implementado (2026-11-28).** — T1…T7 completados con TDD.
> **Objetivo:** que ajustes de indicadores, ventanas (viewport), cajas, perfiles FRVP, pestaña
> activa e instrumento/timeframe **sobrevivan a una recarga** del navegador, con el mismo patrón
> tolerante que ya usa la sección del sidebar.
> **Fuentes:** `docs/architecture.md` (§2, §3A, §11, §12C, §14), `docs/proyectstate.md`,
> `docs/charts-data-flow.md`, exploración del código.
> **Alcance:** `src/components/**` (módulo de persistencia + hooks). **No** toca `src/domain/**`
> ni `src/storage/**` → `docs/domain-diagram.md` **no** cambia (por qué el módulo vive en
> `components/`: ver §3.1).

## 1. Contexto — qué hay hoy y qué se pierde

| Hoy                                                                                 | Problema                                                                                                                         |
| ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `IndicatorSettings` en `useMarketData` (`src/components/hooks/useMarketData.ts:94`) | Se reinicia a `DEFAULT_INDICATOR_SETTINGS` al recargar: el usuario pierde sus periodos                                           |
| `range` por ventana en `WindowStore` (`src/components/hooks/useChartWindow.ts:117`) | El zoom/posición se pierde; el viewport solo lo cambia el usuario y solo vive en memoria                                         |
| Cajas `ChartBox[]` + `boxStyle` (`useMarketData.ts:99-100`)                         | «En memoria (se pierden al recargar)» — decisión 4 de `plans/box-drawings-plan.md`; fuera de alcance v1 en `proyectstate.md:470` |
| Perfiles `VolumeProfileSpec[]` + `profileSettings` (`useMarketData.ts:96-98`)       | Ídem: fuera de alcance v1 en `proyectstate.md:443`                                                                               |
| `instrument`/`timeframe` (`useMarketData.ts:87-88`)                                 | Vuelven a `BTC/USDT · 1h` en cada arranque                                                                                       |
| Pestaña activa `MainViewId` (`src/components/hooks/useMainView.ts:23`)              | Siempre arranca en `chart`                                                                                                       |
| Único estado de UI persistido: sección del sidebar (`ui:sidebar-section`)           | Precedente a seguir: `src/storage/sidebarState.ts`                                                                               |

**Lo que hoy se persiste ya** (no se toca): velas en `candles:<par>:<tf>`
(`src/storage/candleRepository.ts:98`), estrategias en `strategies:` y experimentos en
`experiments:`.

```mermaid
flowchart TB
  A["Arranque: loadChartUi(storage)"] --> B{"¿blob válido?"}
  B -- "sí" --> C["Sembrar estado inicial de los hooks"]
  B -- "no / fallo" --> D["Defaults actuales"]
  C --> E["WindowStore: rango solo si rangePair coincide"]
  E --> F["Chart monta y aplica el rango → ensureData"]
  F --> G["Cambios del usuario → debounce 300 ms → saveChartUi"]
  G --> H["pagehide / unmount → flush"]
  D --> G
```

## 2. Decisiones

| #   | Decisión               | Elección                                                                                                                                                                                                                        | Origen                  |
| --- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| D1  | Alcance del contenido  | Indicadores + rangos de las 3 ventanas + cajas/estilo + perfiles y ajustes FRVP + instrumento/timeframe + pestaña activa                                                                                                        | **Usuario, 2026-11-28** |
| D2  | Granularidad           | **Un blob global** `ui:chart-state` (≈1–2 KB), no una clave por par: el estado hoy es global, no por par                                                                                                                        | **Usuario, 2026-11-28** |
| D3  | Tolerancia             | Patrón `sidebarState`: lectura/escritura en `try/catch`, `Storage \| null` ⇒ sin preferencia; forma desconocida o `v` desconocido ⇒ defaults. **Nunca** `CorruptedStorageError` (es UI, no datos)                               | Plan (§3.1)             |
| D4  | Casa del módulo        | `src/components/utils/chartUiStorage.ts`, **no** `src/storage/`: los tipos que serializa (`IndicatorSettings`, `ChartBox`, `VolumeProfileSpec`…) viven en `components/` y `storage → components` invertiría las capas (§11/§14) | Plan (§3.1)             |
| D5  | Qué **no** se persiste | velas (ya persistidas), `lines` y `ProfileRender` (derivados), máquinas de dibujo, `hovered`, `busy`/`status`, `drawing`/`boxTool`/`selectedBoxId` (estado de sesión)                                                           | Plan (§3.2)             |
| D6  | Rangos y par           | Los 3 rangos se guardan junto a `rangePair`; al restaurar, **solo se aplican si el par coincide** (si no, `{}`)                                                                                                                 | Plan (§3.3)             |
| D7  | Escritura              | Un único efecto con **debounce de 300 ms** + `flush` en `pagehide` y en desmontaje (el pan/zoom emite en cada frame)                                                                                                            | Plan (§3.4)             |
| D8  | IDs `boxN`/`vpN`       | Al restaurar se **adelanta el contador** por encima del mayor id guardado (`syncBoxSequence`/`syncProfileSequence`), para que no colisione una `box3` vieja con una nueva                                                       | Plan (§5)               |

## 3. Diseño

### 3.1 Modelo serializable y casa del módulo

```ts
// src/components/utils/chartUiStorage.ts — sin React, con Storage inyectado
export interface StoredChartUi {
  /** Versión del esquema (§12C: lo guardado se puede leer o descartar). */
  v: 1
  instrument: string // 'BTC/USDT'  → Instrument.from(value)
  timeframe: TimeframeCode // '1h'        → Timeframe.from(value)
  view: MainViewId
  indicators: IndicatorSettings
  profiles: readonly VolumeProfileSpec[]
  profileSettings: VolumeProfileSettings
  boxes: readonly ChartBox[]
  boxStyle: BoxStyle
  /** Rango visible por ventana; vacío si aún no lo ha fijado el usuario. */
  ranges: Partial<Record<WindowKind, TimeRange>>
  /** Par al que pertenecen los rangos (D6): cambiar de par los invalida. */
  rangePair: string
}

export const CHART_UI_KEY = 'ui:chart-state'
export function loadChartUi(storage: Storage | null): StoredChartUi | null
export function saveChartUi(storage: Storage | null, state: StoredChartUi): void
```

**Por qué en `components/` y no en `storage/`** (D4): `src/storage/**` solo depende de
`candles`, `instruments`, `execution`, `strategies`, `backtest`, `errors` y `guards` (tabla de
paquetes de `docs/domain-diagram.md`); importar `components/utils/boxDrawing` añadiría la flecha
`storage → components`, que es justo lo que §11/§14 separan. La validación reutiliza los guardas
ya existentes (`src/domain/guards.ts`: `isRecord`, `isFiniteNumber`, `isPositiveNumber`), que sí
puede importar cualquier capa.

### 3.2 Dónde vive cada estado y quién lo guarda

| Estado                                                                                    | Sitio actual                                        | ¿Se persiste?                                 |
| ----------------------------------------------------------------------------------------- | --------------------------------------------------- | --------------------------------------------- |
| `instrument`, `timeframe`, `settings`, `profiles`, `profileSettings`, `boxes`, `boxStyle` | `useMarketData` (`:87-100`)                         | **Sí** — semillas en los `useState` iniciales |
| `range` de las 3 ventanas                                                                 | `WindowStore.state.range` (`useChartWindow.ts:117`) | **Sí** — semilla en el ctor + `ensureData`    |
| `view` (pestaña)                                                                          | `useMainView` (`:23`)                               | **Sí** — semilla del `useState`               |
| `drawing`, `boxTool`, `selectedBoxId`                                                     | `useMarketData` (`:97-101`)                         | **No** (D5): se arranca en `false/false/null` |
| `candles`, `lines`, `ProfileRender`                                                       | store + `useMemo`                                   | **No**: derivados o ya en `candles:`          |
| Máquinas de dibujo, `viewportRef`, `hovered`, `busy`, `status`                            | refs/estado local de `CandleChart`                  | **No** (transitorios)                         |
| Sección del sidebar                                                                       | `ui:sidebar-section`                                | Ya existente, sin cambios                     |

### 3.3 Orden de restauración

1. **`instrument` + `timeframe`** — en los inicializadores perezosos de `useMarketData`
   (`useState(() => …)`), antes que cualquier ventana: si el par difiere, `sync()` limpia el
   rango (`useChartWindow.ts:144-150`).
2. **`settings` / `profiles` / `profileSettings` / `boxes` / `boxStyle`** — mismos
   inicializadores; `lines` se recalcula en el ctor del `WindowStore` con lo restaurado.
3. **Secuencias de ids** (`syncBoxSequence`, `syncProfileSequence`) — en cuanto entran las
   cajas/perfiles, y **antes** de cualquier `nextBoxId()`/`nextProfileId()` posterior (D8).
4. **Rangos** — solo si `rangePair === \`${instrument}:${timeframe}\``; se siembran en el ctor
del `WindowStore`**disparando`ensureData`** (trampa en §9 R1).
5. **`view`** — último: solo selecciona qué pestaña se monta; id desconocido ⇒ `'chart'`.
6. Nunca se restauran las herramientas de dibujo ni la selección (D5).

### 3.4 Escritura

Un único hook `useChartUiPersistence` (§5) con un `useEffect` que construye el
`StoredChartUi` completo desde las rebanadas vigentes, con **debounce de 300 ms**; `flush()`
en el cleanup del efecto y en `window.addEventListener('pagehide', flush)`. El guardado es
best-effort: si `saveChartUi` no puede escribir (cuota, modo privado), la app sigue en memoria.

## 4. Contratos propuestos

```ts
// T1 — carga tolerante: cualquier anomalía ⇒ null (usa los guardas de guards.ts)
loadChartUi(storage: Storage | null): StoredChartUi | null
// T1 — escritura best-effort: fallo ⇒ no-op, jamás lanza
saveChartUi(storage: Storage | null, state: StoredChartUi): void

// T2 — adelanta el contador de ids por encima de los restaurados (D8)
syncBoxSequence(ids: readonly string[]): void          // boxDrawing.ts
syncProfileSequence(ids: readonly string[]): void      // profileDrawing.ts

// T3 — rebanada con semillas opcionales (sin ellas, el comportamiento actual)
useMarketData(options: UseMarketDataOptions & { initial?: StoredChartUi | null }): MarketDataSlice

// T4 — el store acepta un rango inicial y lo carga (ensureData) en el ctor
new WindowStore(kind, source, cursor, initialRange?: TimeRange)
useWindows(source, cursor, initial?: StoredChartUi | null): Windows

// T5 — pestaña inicial validada
useMainView(initialView?: MainViewId): MainViewSlice

// T6 — persistencia orquestada desde App
useChartUiPersistence(options: { storage: Storage | null; data; nav; windows }): void
```

## 5. Mapa de cambios por fichero

| Fichero                                                    | Cambio                                                                                                       |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `src/components/utils/chartUiStorage.ts`                   | **NUEVO** — `StoredChartUi`, `loadChartUi`, `saveChartUi`, validación con guardas                            |
| `src/components/utils/browserStorage.ts`                   | **NUEVO** — mueve `browserStorage()` de `AppSidebar.tsx:35-41` (lo necesita `App`)                           |
| `src/components/hooks/useChartUiPersistence.ts`            | **NUEVO** — efecto de guardado con debounce + flush                                                          |
| `src/components/hooks/useMarketData.ts`                    | `UseMarketDataOptions.initial` → inicializadores perezosos + `syncBoxSequence`/`syncProfileSequence`         |
| `src/components/hooks/useChartWindow.ts`                   | `initialRange` en el ctor del store (con `ensureData`); `useWindows(source, cursor, initial)`                |
| `src/components/hooks/useMainView.ts`                      | `initialView` validado (`isMainViewId`)                                                                      |
| `src/components/utils/boxDrawing.ts` / `profileDrawing.ts` | `syncBoxSequence` / `syncProfileSequence` y comentario de «no se persisten» actualizado                      |
| `src/components/pages/App.tsx`                             | resuelve `uiStorage` (antes solo `AppSidebar`), carga una vez, siembra hooks y monta `useChartUiPersistence` |
| `src/components/templates/AppSidebar.tsx`                  | consume `browserStorage` compartido (sin duplicar el helper)                                                 |
| `test/components/utils/chartUiStorage.test.ts`             | **NUEVO** — espejo de T1                                                                                     |
| `test/components/hooks/useChartUiPersistence.test.tsx`     | **NUEVO** — espejo de T6                                                                                     |
| `docs/proyectstate.md`, `docs/charts-data-flow.md`         | sección del plan + diagrama de persistencia ampliado                                                         |

## 6. Rondas TDD

Convención: rojo → verde → `pnpm test && pnpm typecheck && pnpm format:check && pnpm imports:check`.

- **T1 — módulo de carga/guardado** (`chartUiStorage.ts`).
  **Archivos:** `src/components/utils/chartUiStorage.ts` ↔ `test/components/utils/chartUiStorage.test.ts`.
  **Tests:** roundtrip idéntico; `storage === null` ⇒ `null`/no-op; storage que lanza ⇒ sin
  excepción; JSON roto ⇒ `null`; forma incompleta o `v: 2` ⇒ `null`; ids/tiempo desconocidos ⇒
  descartados campo a campo (no el blob entero).
- **T2 — secuencias de ids** (`syncBoxSequence`, `syncProfileSequence`).
  **Archivos:** `src/components/utils/boxDrawing.ts`, `profileDrawing.ts` ↔ tests existentes
  `test/components/utils/boxDrawing.test.ts` (+ el de `profileDrawing` si existe; si no, crearlo).
  **Tests:** tras `syncBoxSequence(['box1','box7'])`, `nextBoxId()` devuelve `box8`; ids no
  numéricos se ignoran; sin ids no cambia nada.
- **T3 — semillas en `useMarketData`.**
  **Archivos:** `src/components/hooks/useMarketData.ts` ↔ `test/components/hooks/useMarketData.test.tsx`.
  **Tests:** sin `initial` ⇒ defaults actuales (regresión); con `initial` ⇒ instrumento,
  timeframe, settings, cajas y perfiles restaurados; `drawing/boxTool/selectedBoxId` siguen
  `false/false/null`; un `initial` corrupto ⇒ defaults.
- **T4 — rango inicial por ventana.**
  **Archivos:** `src/components/hooks/useChartWindow.ts`, `useWindows.ts` ↔
  `test/components/hooks/useChartWindow.test.tsx` (bloque «viewport persistente»).
  **Tests:** rango del ctor llega al snapshot **y** dispara `ensureData` (petición al
  proveedor); `rangePair` distinto ⇒ rango `{}`; sin `initialRange` ⇒ comportamiento actual.
- **T5 — pestaña inicial.**
  **Archivos:** `src/components/hooks/useMainView.ts` ↔ test nuevo `test/components/hooks/useMainView.test.tsx`.
  **Tests:** id válido ⇒ lo adopta; id desconocido ⇒ `'chart'`; sin semilla ⇒ `'chart'`.
- **T6 — guardado con debounce.**
  **Archivos:** `src/components/hooks/useChartUiPersistence.ts` ↔ `test/components/hooks/useChartUiPersistence.test.tsx`.
  **Tests:** con `vi.useFakeTimers()`, un cambio escribe tras 300 ms y no antes; varios cambios
  en el intervalo ⇒ **una** escritura; `pagehide` y desmontaje ⇒ flush inmediato; storage nulo ⇒
  cero escrituras.
- **T7 — integración en `App` (aceptación).**
  **Archivos:** `src/components/pages/App.tsx` ↔ `test/components/pages/App.test.tsx`.
  **Tests:** montar con `uiStorage={new MemoryStorage()}` → cambiar indicador, dibujar caja,
  hacer zoom y cambiar de pestaña → `unmount()` → **remontar con el mismo storage** → todo
  restaurado (patrón del test de la sección del sidebar, `App.test.tsx:189-204`); segundo caso:
  storage con un blob inválido ⇒ arranca con defaults y la app funciona.

## 7. Notas de implementación (2026-11-28)

**T1…T7 completados** (rojo → verde por tarea): **1394 tests, 98 ficheros**, `typecheck`,
`format:check`, `imports:check` y `docs:check` en verde. Deltas reales frente a los contratos
propuestos:

- **T6 cambió de firma**: `useChartUiPersistence({ storage, pieces })` en vez de
  `{ storage, data, nav, windows }`. `App` compone las piezas con el nuevo
  `buildStoredChartUi(pieces)` (que deriva `v` y `rangePair`, imposible de desincronizar del par
  activo) y el hook queda como «persiste este objeto»: testeable sin fabricar tres slices.
- **T5**: el guard `isMainViewId` se deriva de la tabla `TABS` de `MainTabs`, no de una lista
  paralela de ids (fuente única en runtime).
- **T4**: el chequeo de par vive en `initialRangeFor` (dentro de `useChartWindow`) y no en
  `useWindows`, para poder probarlo en el mismo fichero de tests; la trampa **R1** quedó fijada por
  un test que cuenta la petición al proveedor (`getCandles` llamado 1 vez; sin el `ensureData` del
  constructor, 0).
- **T7**: `browserStorage()` se movió de `AppSidebar` a `utils/browserStorage.ts` y `App` resuelve
  el almacén **una vez** (le baja a `AppSidebar` ya resuelto); `main.tsx` no cambia.
- **T1**: la tolerancia es en **dos niveles** — el blob entero solo se descarta si `v !== 1`; un
  campo inválido cae a su default sin tirar el resto del estado.
- Utilidades de test: `CountingStorage` (subclase de `MemoryStorage` que cuenta `setItem`) en T6 y
  `vi.resetModules()` con import dinámico en T2 (los contadores `boxN`/`vpN` son estado de módulo).

## 8. Invariantes

- **Roundtrip:** `loadChartUi` de lo que escribió `saveChartUi` devuelve el mismo estado (§12C:
  el registro tiene versión y se puede leer o descartar, nunca interpretarse a medias).
- **Tolerancia total:** ninguna lectura ni escritura de UI lanza hacia arriba; el fallo de
  `localStorage` deja la app exactamente como hoy.
- **Nada derivado se persiste:** velas, líneas de indicadores y renders FRVP se recalculan; el
  blob solo contiene entradas del usuario (≤ ~2 KB frente a los cientos de KB de `candles:`).
- **Determinismo (§2/§12C):** mismo blob + mismas velas ⇒ mismas líneas y mismo rango pintado;
  restaurar no altera la numeración `boxN`/`vpN` ni el orden z de las cajas.
- **Límites (§11/§14):** el módulo no importa React ni el dominio; la UI no hace `JSON.parse`
  por su cuenta. `src/storage/**` y `src/domain/**` **no cambian** → `docs/domain-diagram.md`
  queda intacto.

## 9. Riesgos y trampas

| Riesgo                                                                                                                                                                                      | Mitución                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| **R1** Sembrar `state.range` sin pasar por `setVisibleRange` ⇒ el eco de `equivalentRanges` (`useChartWindow.ts:116`) hace que la auto-carga **nunca** ocurra y el rango se pinte sin datos | El ctor llama a `ensureData(range)` tras sembrar (T4 lo fija con un test de petición al proveedor) |
| **R2** IDs `boxN`/`vpN` colisionan tras restaurar                                                                                                                                           | `syncBoxSequence`/`syncProfileSequence` antes del primer `nextBoxId()` (D8, T2)                    |
| **R3** `sync()` borra el rango si cambia de par (`useChartWindow.ts:144-150`)                                                                                                               | Comprobar `rangePair` antes de sembrar; descartar en silencio si no coincide (D6)                  |
| **R4** Pan/zoom dispara el effect en cada frame                                                                                                                                             | Debounce 300 ms + una sola escritura por lote (T6)                                                 |
| **R5** Cerrar la pestaña dentro de la ventana de debounce pierde el último cambio                                                                                                           | `flush` en `pagehide` y en el cleanup (T6)                                                         |
| **R6** `uiStorage` no llega de `main.tsx` (solo lo usa `AppSidebar`)                                                                                                                        | Extraer `browserStorage()` y resolver la instancia **una vez en `App`** (§5)                       |
| **R7** Blob de otra versión del repo (o editado a mano)                                                                                                                                     | `v: 1` explícito + guardas campo a campo ⇒ `null` (T1)                                             |
| **R8** Cuota de `localStorage` (riesgo ya documentado en `plans/window-plan.md`)                                                                                                            | Estado ~2 KB es desprecilable; escritura best-effort sin lanza                                     |
| **R9** Restaurar una pestaña cuyo contenido no existe (histórico borrado)                                                                                                                   | Validación de id (T5); el render ya tolera paneles vacíos                                          |

## 10. Fuera de alcance

- Persistir **sesiones** de replay/test-forward (log, equity, cursor): exige un `SessionRecord`
  (`proyectstate.md:507`), no forma parte de este plan.
- Volver a persistir **velas** o añadir paginación: ya lo cubre `candles:` y el backlog de §2.
- Migración de esquemas v1 → v2 (hasta que exista un `v: 2`); solo se detecta y descarta.
- Ajustes de indicadores **por instrumento**, plantillas de cajas o sincronización entre
  dispositivos.
- Auto-guardado de estrategias (ya existe en `StrategyRepository`).

## 11. Gates de cierre

```bash
pnpm test && pnpm typecheck && pnpm format:check && pnpm imports:check   # los cuatro en verde
pnpm docs:check                                                          # Mermaid
pnpm format                                                              # antes de dar por terminada la tarea
```

Actualizaciones de documentación al cerrar: sección `## Plan: …` en `docs/proyectstate.md`
(tabla Módulo/Archivos/Tests) y el diagrama de persistencia de `docs/charts-data-flow.md`.

## 12. Mensajes de commit sugeridos (AGENTS.md §Git: el agente no hace commits)

```
feat: persist analysis chart state (indicators, viewport, boxes, FRVP, tab)
```

Tareas sueltas, si se entregan por separado:

```
feat: add chartUiStorage module with tolerant load and save
refactor: extract browserStorage helper shared by App and sidebar
```
