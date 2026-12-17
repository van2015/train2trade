# Plan: estado del chart por par y proveedor (indicadores, cajas, posiciones y rangos)

> **Estado: implementado (2026-12-17).** — T1…T6 completados con TDD (ver «Notas de
> implementación» al final).
> **Objetivo:** que **indicadores, cajas (incluidas posiciones) y rangos** se persistan **por
> `par:proveedor`** (ej. `ui:pair-state:BTC/USDT:binance`) y que, al **cambiar de par o de
> proveedor, el chart se limpie y recupere lo persistido del destino**. El resto de la sesión
> (par abierto, pestaña, perfiles FRVP, estilos) sigue siendo global.
> **Fuentes:** [`plans/chart-persistence-plan.md`](./chart-persistence-plan.md) (esquema actual y
> su tolerancia D3/D7/D8), [`plans/multi-provider-plan.md`](./multi-provider-plan.md) (claves por
> proveedor y precedente D10 «sin migración»), `docs/architecture.md` (§2), exploración del código.
> **Rama:** `pair-provider-persistence`.
> **Alcance de ficheros:** `src/components/utils/chartUiStorage.ts`,
> `src/components/hooks/useChartUiPersistence.ts`, `useMarketData.ts`, `useWindows.ts`,
> `useChartWindow.ts`, `src/components/pages/App.tsx` y sus tests. **No** toca `src/domain/**` ni
> `src/storage/**` → `docs/domain-diagram.md` **no** cambia; `proyectstate.md` sí.

## 1. Contexto — qué hay hoy y qué corta

| Hoy                                                                                                                                                            | Problema / ausencia                                                                                                                                                       |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Un único blob `ui:chart-state`** (`StoredChartUi` v1) con todo: instrumento, timeframe, pestaña, indicadores, cajas, perfiles, estilos, rangos + `rangePair` | El contenido **no distingue par ni proveedor**: dibujas en BTC y las cajas se pintan en ETH con los precios de BTC; los ajustes de indicadores de un par son los de todos |
| El escritor (`useChartUiPersistence`) guarda el blob con debounce 300 ms y `flush` en `pagehide` (D7/R5)                                                       | Mecanismo bueno que **se conserva**; solo cambia _a qué claves_ escribe                                                                                                   |
| `App` carga `initial = loadChartUi(...)` **una sola vez** en `useState`                                                                                        | No hay recarga de estado al cambiar de par/proveedor: el estado en memoria simplemente continúa                                                                           |
| `useMarketData` siembra `settings`/`boxes` de `initial` y vive en `useState` **sin reset** al cambiar de instrumento                                           | Cambiar de par no limpia ni recupera nada (el «borrado» pedido no existe)                                                                                                 |
| Los rangos **sí** tienen guard `rangePair` (D6): al cambiar de par, `WindowStore.sync` pone `range = {}`                                                       | Se limpian pero **no se recuperan** los del par destino (solo en el arranque)                                                                                             |
| Perfiles FRVP, `boxStyle`, `profileSettings`, pestaña: globales                                                                                                | Se quedan igual (por especificación: no entran en lo que cambia)                                                                                                          |

Aclaración de alcance: «posiciones» es un `ChartBox` con `kind: 'long' | 'short'` — entran en
`boxes`, así que cajas y posiciones comparten entrada.

## 2. Decisiones

| #   | Decisión                      | Elección                                                                                                                                                                                                                                                                                                      | Origen                                                                  |
| --- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| D1  | Dónde vive el contenido       | **Una entrada por clave** en localStorage: `ui:pair-state:{instrumento}:{proveedor}` (ej. `ui:pair-state:BTC/USDT:binance`). Mismo patrón que las velas en localStorage — fallo y cuota aislados por par; no un índice único que reescribe todo en cada cambio                                                | Plan                                                                    |
| D2  | Qué va por par                | **`indicators`, `boxes` (cajas + posiciones con su estilo) y `ranges`** (por ventana), según especificación. **Siguen globales**: perfiles FRVP + `profileSettings`, `boxStyle`, instrumento/timeframe/pestaña (son sesión, no contenido del par)                                                             | **Usuario, 2026-12-17**                                                 |
| D3  | Qué queda en `ui:chart-state` | **Sesión** (mismo nombre, forma reducida): `instrument`, `timeframe`, `view`, `profiles`, `profileSettings`, `boxStyle`. El parser pasa a **ignorar** `indicators`/`boxes`/`ranges`/`rangePair` ⇒ el blob actual se reinterpreta gratis como sesión y **su contenido del par se abandona** (sin migración)    | Plan (precedente D10 multi-proveedor; «no hagas migración» del usuario) |
| D4  | Comportamiento pedido         | Al cambiar **par o proveedor** (la clave cambia en ambos casos): **limpiar y hidratar** — `indicators`/`boxes` ← entrada del destino (o defaults si no existe), `ranges` ← entrada del destino, serie ← ya la limpia el guard anti-mezcla existente                                                           | **Usuario, 2026-12-17**                                                 |
| D5  | Quién hidrata                 | **Efecto en `App`** con disparador `[instrument, providerId]` (excluyendo el arranque, sembrado con `pairInitial`): lee la entrada del destino → `data.onPairChange(state)` (indicators + boxes) y `setVisibleRange` de las tres ventanas con los rangos leídos                                               | Plan                                                                    |
| D6  | No perder cambios recientes   | **`flush()` síncrono del escritor antes de cada cambio de par/proveedor**: los dos disparadores pasan por `App` (`onInstrumentChange` envuelto y `handleProviderChange`) y hacen `flush()` **antes** del `setState` — así un cambio de <300 ms se escribe en la clave **anterior** con el estado **anterior** | Plan (continuidad de D7/R5 del plan original)                           |
| D7  | Recuperación de rangos        | Con `setVisibleRange(rangoDelPar)` en las tres ventanas: hace el clamp, guarda y dispara `ensureData` — **las velas del rango del par se piden solas** (mismo camino que el arranque). `sync` ya limpia el rango al cambiar de par, así que no hay residuo                                                    | Plan                                                                    |
| D8  | `rangePair` desaparece        | El guard D6 del plan `chart-persistence-plan` queda **subsumido** por la clave por par: el rango ya no puede leerse «del par equivocado» porque vive en su entrada. El campo se retira del esquema                                                                                                            | Plan                                                                    |
| D9  | Arranque                      | `session = loadSessionChartUi(storage)` + `pairInitial = loadPairChartUi(storage, session.instrument, providerId)` (solo en el montaje) → `useMarketData` siembra `settings`/`boxes` de `pairInitial` y `useWindows` recibe `pairRanges` (sin guard de par ya)                                                | Plan                                                                    |
| D10 | Sin poda                      | Las claves de pares abandonados se quedan ahí (KBs; mismo criterio que D10 de multi-proveedor: limpieza manual si aprieta)                                                                                                                                                                                    | Plan                                                                    |

## 3. Diseño

### 3.1 Esquema: dos claves, dos formas

```ts
// src/components/utils/chartUiStorage.ts (reescribe su contrato)

/** Sesión global (antes parte del blob único): lo que sobrevive a cambiar de par. */
export interface SessionChartUi {
  v: 1
  instrument: string // restaura el último par abierto al recargar
  timeframe: TimeframeCode
  view: MainViewId
  profiles: readonly VolumeProfileSpec[] // FRVP: global (D2)
  profileSettings: VolumeProfileSettings
  boxStyle: BoxStyle // estilo de la herramienta: global (D2)
}

/** Contenido del par: lo que se persiste por `par:proveedor` (D1/D2). */
export interface PairChartUi {
  v: 1
  indicators: IndicatorSettings
  boxes: readonly ChartBox[] // cajas + posiciones
  ranges: Partial<Record<WindowKind, TimeRange>>
}

/** `ui:pair-state:BTC/USDT:binance` (D1). */
export function pairChartKey(instrument: Instrument, provider: ProviderId): string

export function loadSessionChartUi(storage: Storage | null): SessionChartUi | null
export function buildSessionChartUi(pieces: SessionPieces): SessionChartUi
export function loadPairChartUi(
  storage: Storage | null,
  instrument: Instrument,
  provider: ProviderId,
): PairChartUi | null
export function buildPairChartUi(pieces: PairPieces): PairChartUi
```

- **Tolerancia** (patrón D3 actual, se conserva): JSON roto / forma ajena ⇒ `null` → defaults; un
  campo inválido se sustituye por su default sin tirar el resto. `parseSessionChartUi` **no lee**
  `indicators`/`boxes`/`ranges`/`rangePair`: el blob v1 actual aporta su sesión y su contenido se
  descarta (D3).
- `StoredChartUi`, `ChartUiPieces` y `buildStoredChartUi` se **sustituyen** por los tipos
  anteriores (cambio de contrato deliberado, ver §6).

### 3.2 Guardado: un escritor, dos claves, flush en el cambio

```mermaid
flowchart TB
    subgraph Escritura["useChartUiPersistence (debounce 300 ms + flush en pagehide/desmonte)"]
        P["pieces: sesión + providerId + indicadores/cajas/rangos"] --> B["buildSessionChartUi + buildPairChartUi"]
        B --> S["save():<br/>ui:chart-state (sesión)<br/>ui:pair-state:PAR:PROVEEDOR"]
    end
    U["Usuario cambia de par o proveedor<br/>(los dos handlers pasan por App)"] --> F["flush() síncrono:<br/>estado ANTERIOR → clave ANTERIOR (D6)"]
    F --> N["setState → render nuevo<br/>payload cambio → agenda su guardado"]
```

- El hook gana `pieces.providerId` y **devuelve `{ flush }`** (hoy es `void`). `save()` escribe
  **ambas claves** con el estado renderizado actual; el debounce, el `pagehide` y el flush al
  desmontar son los mismos de siempre (D7/R5 del plan original).
- `flush()` escribe `stateRef` **tal cual está ahora** — los handlers de cambio lo llaman antes
  del `setState`, cuando la memoria todavía es el par anterior (D6).

### 3.3 Hidratación al cambiar de par o proveedor (D5)

En `App` (único punto por donde pasan los dos cambios):

```ts
// Carga del destino tras el arranque (el montaje va por `pairInitial`, D9).
const firstPairRef = useRef(true)
useEffect(() => {
  if (firstPairRef.current) {
    firstPairRef.current = false
    return
  }
  const state = loadPairChartUi(storage, instrument, providerId)
  data.onPairChange(state) // indicators + boxes ← destino (o defaults)
  windows.chart.setVisibleRange(state.ranges.chart ?? {})
  windows.replay.setVisibleRange(state.ranges.replay ?? {})
  windows.testforward.setVisibleRange(state.ranges.testforward ?? {})
}, [instrument, providerId])
```

- `data.onPairChange(state)` es un callback nuevo en `MarketDataSlice` (estable): setea
  `settings` y `boxes` con los del destino (o `DEFAULT_INDICATOR_SETTINGS`/`[]` si `null`).
  Los perfiles y el estilo **no se tocan** (D2).
- `setVisibleRange({})` es no-op (eco), así que un par sin rangos persistidos no pisa nada.
- **El chart «se borra»** porque en el mismo ciclo: la serie expuesta queda `[]` (guard
  anti-mezcla existente), las ventanas limpian su rango (`sync` con `pairChanged`), y el efecto
  sustituye indicadores/cajas/rangos por los del destino. El único matiz: la hidratación corre
  **post-render** (un frame con el estado anterior sobre un chart ya vacío) — ver §8.

### 3.4 Arranque (D9)

```ts
// App
const [session] = useState(() => loadSessionChartUi(storage))
const pairInitial = useMemo(
  () => loadPairChartUi(storage, Instrument.from(session?.instrument ?? ''), providerIdInicial),
  [], // solo en el montaje
)
useMarketData({ ..., initial: session, pairInitial, ... })
useWindows(source, cursor, pairInitial?.ranges ?? {}, view)
```

`useMarketData`: `initial` (sesión) alimenta `instrument`/`timeframe`/`profiles`/`profileSettings`/
`boxStyle`; `pairInitial` alimenta `settings`/`boxes`. `useWindows` deja de recibir
`StoredChartUi` y recibe `pairRanges: Partial<Record<WindowKind, TimeRange>>` —
`initialRangeFor` pierde el guard `rangePair` (D8) y el constructor de `WindowStore` siembra con
esos rangos (mismo `ensureData` del arranque actual).

## 4. Mapa de cambios por fichero

| Fichero                                         | Cambio                                                                                                                                                                                                            |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/components/utils/chartUiStorage.ts`        | **Reescribe el contrato**: `SessionChartUi` + `PairChartUi`, `pairChartKey`, load/build por forma; el parser de sesión ignora el contenido (D3); `StoredChartUi`/`ChartUiPieces`/`buildStoredChartUi` desaparecen |
| `src/components/hooks/useChartUiPersistence.ts` | `pieces` gana `providerId` e indica qué es contenido del par; `save()` escribe las dos claves; **devuelve `{ flush }`** (D6)                                                                                      |
| `src/components/hooks/useMarketData.ts`         | Opción `pairInitial` (siembra `settings`/`boxes`) + `onPairChange(state)` en la rebanada (D4/D5)                                                                                                                  |
| `src/components/hooks/useWindows.ts`            | Firma: `initial: StoredChartUi` → `pairRanges` (D9)                                                                                                                                                               |
| `src/components/hooks/useChartWindow.ts`        | `initialRangeFor` sin guard `rangePair` (D8): siembra directamente los rangos dados                                                                                                                               |
| `src/components/pages/App.tsx`                  | Carga sesión + `pairInitial` (D9); efecto de hidratación `[instrument, providerId]` (D5); **`flush()` en los handlers de cambio** (D6)                                                                            |
| Tests                                           | `chartUiStorage.test` y `useChartUiPersistence.test` se reescriben (contrato); + E2E en `App.test`                                                                                                                |
| `docs/proyectstate.md`                          | Sección del plan + pendientes                                                                                                                                                                                     |

`docs/domain-diagram.md` **no cambia**: todo el alcance es `src/components/**` (fuera de su
cobertura: ver «No requiere actualizarlo» en `AGENTS.md`).

## 5. Rondas TDD

Convención: rojo → verde → `pnpm test && pnpm typecheck && pnpm format:check && pnpm imports:check`.

- **T1 — esquema de sesión y de par** (`test/components/utils/chartUiStorage.test.ts`, reescrito).
  _Rojo:_ `pairChartKey` = `ui:pair-state:BTC/USDT:binance`; roundtrip de sesión (con perfiles y
  estilo) y de par (indicadores/cajas/rangos); `loadSessionChartUi` **ignora** `indicators`/
  `boxes`/`ranges` de un blob v1 existente (se reinterpreta como sesión, D3); JSON roto / forma
  ajena ⇒ `null`; campo inválido ⇒ default sin tirar el resto (patrón D3 actual).
- **T2 — el escritor con dos claves y flush** (`useChartUiPersistence.test.tsx`, ampliado).
  _Rojo:_ `save()` escribe sesión **y** `ui:pair-state:PAR:PROVEEDOR`; debounce 300 ms intacto;
  flush en `pagehide`/desmonte; **`flush()` manual escribe ya** (sin esperar al debounce) y con
  el estado/clave vigentes; sin storage ⇒ no-op.
- **T3 — `onPairChange` en `useMarketData`** (`useMarketData.test.tsx`).
  _Rojo:_ cambiar de par vía el callback sustituye `settings`/`boxes` por los dados; con `null`
  → defaults; los perfiles/estilo **no cambian** (D2); `pairInitial` siembra `settings`/`boxes`
  en el arranque.
- **T4 — rangos del par en las ventanas** (`useChartWindow.test.tsx` / `useWindows`).
  _Rojo:* `pairRanges` siembra el `initialRange` de cada ventana (sin guard de par); un par sin
  rangos ⇒ `{}` y sin peticiones.
- **T5 — E2E de cambio de par y proveedor** (`App.test.tsx`).
  _Rojo:* (a) dibujar caja en BTC → cambiar a ETH ⇒ **chart sin cajas** → volver a BTC ⇒
  **la caja reaparece**; (b) idem con indicadores (encender SMA en BTC → en ETH los del
  persistido/defaults → volver); (c) idem con rangos (BTC con rango fijo → cambiar de par → el
  rango del destino se aplica y sus velas se piden); (d) **cambiar de proveedor** ⇒ clave
  distinta ⇒ se limpia y se recupera la del `par:proveedor` destino; (e) el último cambio hecho
  a <300 ms del cambio de par **sí queda persistido** en la clave anterior (D6).
- **T6 — documentación**: `proyectstate.md`, notas de este plan. `pnpm docs:check`.

## 6. Invariantes

- **Todo cambio de par/proveedor pasa por `App`** (los dos handlers) ⇒ el `flush()` previo (D6)
  no tiene puntos ciegos.
- **El contenido nunca se mezcla**: al exponer un par, indicators/cajas/rangos provienen de su
  entrada (o defaults) — mismo espíritu que el guard anti-mezcla de la serie.
- **Sesión ≠ contenido**: recargar restaura dónde estabas (par/pestaña/perfiles), pero el
  contenido visible es siempre el del par activo.
- **Tolerancia**: cualquier blob corrupto o de forma ajena degrada a defaults sin romper la UI
  (patrón D3 existente).
- **Sin migración** (D3/D10): un único esquema de lectura por forma; lo viejo no se relee como
  contenido.
- El resto de gates de siempre (los cuatro en verde + `docs:check`).

## 7. Riesgos y trampas

- **Rango inyectado vs `fitContent` del chart**: al cambiar de par el chart queda sin velas y,
  al llegar las nuevas, el encaje de vista del plan multi («al quedar sin velas») puede competir
  con el rango que acabamos de inyectar. Mitigación: `setVisibleRange` posterior manda (el chart
  emite y el guard de eco descarta lo equivalente) — **T5(c) fija el comportamiento**; si la
  pelea aparece, el orden a revisar es «inyectar tras el primer `sync` de la ventana».
- **Un frame con el estado anterior**: la hidratación es post-render (efecto). Sobre un chart ya
  sin velas el frame es inofensivo en la práctica; si se quisiera atómico, habría que hidratar en
  el mismo handler de cambio (acoplamiento App↔hooks) — queda fuera por ahora.
- **Pérdida de <300 ms**: cubierta por el `flush()` (D6); si aparece un tercer disparador de
  cambio de par que no pase por `App`, se perdería — invariant de §6.
- **`initial`/`pairInitial` reescriben contratos en tests**: `useMarketData.test` (su `INITIAL`
  mezcla sesión+contenido), `useWindows`/`useChartWindow` (firma nueva) y `chartUiStorage.test`
  se reescriben — cambio deliberado, como en planes anteriores.
- **Cuota de localStorage**: una entrada por par (pocos KB). Con el tiempo, pares abandonados
  ocupan (D10: sin poda).
- **Doble escritura en el mismo `save()`**: si falla la cuota a mitad (sesión OK, par no), el
  patrón de error ya es el actual (cuota → status legible); no se complica.

## 8. Fuera de alcance

- **Perfiles FRVP por par** (D2: siguen globales; moverlos = añadir campos a `PairChartUi`,
  cambio menor posterior).
- **Migración del contenido del blob v1** (D3: abandonado) y **poda de claves** (D10).
- **Persistir también el par/pestaña dentro de la entrada del par** (la sesión ya lo hace).
- Velas/catálogo (ya claveados por proveedor en `multi-provider-plan.md`) y CSV.
- Cambios en `src/domain/**` o `src/storage/**` (ninguno: todo vive en `components/`).

## 9. Gates de cierre

```bash
pnpm test && pnpm typecheck && pnpm format:check && pnpm imports:check   # los cuatro en verde
pnpm docs:check                                                            # Mermaid
```

Y `docs/proyectstate.md` reflejando el estado real (§4).

## 10. Mensajes de commit sugeridos (AGENTS.md §Git: solo si el usuario lo pide)

```
feat: split chart ui storage into session and per-pair entries
feat: hydrate and reset chart state on pair or provider change
feat: flush pending chart state before changing pair
test: cover per-pair chart state end to end
docs: record per-pair chart state plan
```

## Notas de implementación (2026-12-17)

T1–T6 completados. Tests: **+15 netos** (1753 total): `chartUiStorage` reescritos (18),
`useChartUiPersistence` +7 (incluidos 2 de `flush`), `useMarketData` +4 (`onPairChange`),
`useChartWindow` ±4 y `App` +5 (E2E T5). Diferencias respecto a los contratos propuestos:

- **`pairInitial` se carga aunque no haya sesión** (par por defecto `BTC/USDT`): descubierto en
  `providerCalls.test`, que siembra la entrada del par sin sembrar sesión — sin este caso, los
  rangos sembrados no se restauraban en el arranque.
- **El escritor guarda `{ session, pair, key }` en un único ref** (no dos): `flush()` escribe la
  clave y el estado vigentes en el mismo objeto — sin posibilidad de desincronizarlos.
- **Slice con `onInstrumentChange` interceptado** (`dataWithFlush` en `App`): `AppSidebar` recibe
  el slice envuelto para que el cambio de instrumento pase por el `flush` (D6); `MainArea` usa el
  slice crudo (no consume ese callback).
- **El efecto de hidratación usa `lastPairRef`** (par actual) en vez de un flag de «primera vez»:
  es idempotente ante un segundo effect (StrictMode) — si el par no cambió, no re-aplica.
- **`onPairChange` re-adelanta `syncBoxSequence`**: las ids de caja del par destino pueden ser
  mayores que el contador global (se comparte entre pares); sin esto, las cajas nuevas
  colisionarían con las restauradas.
- **Test del contador con ids altas** (`box99` → `box100`): la secuencia de ids es global entre
  tests — fijar `box8` en un test posterior era frágil.
- **`toHaveBeenCalledWith(matcher)` sin segundo `undefined`**: el fetch se invoca con un solo
  argumento; pasar `undefined` explícito exige dos y el aserto falla siempre.
- **El id de la caja no se fija en los E2E** (es una secuencia global): el test del `flush`
  comprueba `boxes.length > 0` en la entrada de la clave anterior.
- **`providerCalls.test`** dejó de sembrar el blob de sesión: su helper ahora siembra
  `ui:pair-state:BTC/USDT:binance` directamente (la sesión null ⇒ par por defecto, ver arriba).
- **Test «un rango de otro par no se aplica» transformado**: el guard `rangePair` ya no existe
  (D8) — ahora fija que, sin rangos, la ventana arranca vacía sin peticiones.
