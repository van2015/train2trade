# Plan: FRVP con datos de temporalidad inferior (perfil invariante al cambiar de temporalidad)

> **Estado: implementado (2026-12-22)** — T1…T6 completados con TDD (ver «Notas de
> implementación» al final).
>
> **Objetivo:** que el Fixed Range Volume Profile se calcule con velas de una **temporalidad de
> cálculo elegida por el rango dibujado** (como hace TradingView), en vez de con las velas de la
> temporalidad visible. Con eso se consiguen dos cosas que hoy no pasan: (1) **el histograma no
> cambia al cambiar de temporalidad** y (2) deja de "emborronarse" en TF altos (una vela de 4h
> solo sabe su `high`/`low` y su volumen total: hay que repartirlo por todo su rango).
>
> **Fuentes:**
>
> - [Cálculo del FRVP en TradingView](https://www.tradingview.com/support/solutions/43000480324-fixed-range-volume-profile-indicator/):
>   recorre la secuencia `1, 5, 15, 30, 60, 240, 1D` y se queda con la primera en la que el rango
>   tiene **< 5000 velas**; si no hay datos finos para el periodo (historia muy antigua) usa el
>   TF del gráfico; up/down = `close > open` → up, si no down.
> - [`docs/plans/frvp-plan.md`](./frvp-plan.md): implementación actual. Su **§0 D2** y su tabla
>   §3 («Pedir datos de timeframe inferior (como TV)») recogen la decisión de **no** hacer esto;
>   este plan la **revierte** (petición del usuario, 2026-12-22) — ver §9.
> - Código: `src/domain/volumeProfile/volumeProfile.ts` (binning), `src/components/utils/
volumeProfileData.ts` (render), `src/components/hooks/fetchMissing.ts` +
>   `src/api/windowFetch.ts` (descarga paginada con detección de huecos).
>
> **Rama:** `frvp-lower-timeframe` (creada desde `main`).
>
> **Alcance de ficheros:** `src/domain/volumeProfile/profileTimeframe.ts` (nuevo),
> `src/components/hooks/useProfileSeries.ts` (nuevo), `src/components/utils/{volumeProfileData,
profileDrawing, drawPointer, drawings, chartUiStorage}.ts`,
> `src/components/{organisms/CandleChart, templates/ChartView, templates/MainArea}.tsx` y sus
> tests (`test/…` espejo). **Toca `src/domain/**`** → `docs/domain-diagram.md` **sí** cambia (§5);
> `proyectstate.md` también al terminar.

## 1. Contexto

Hoy el perfil se calcula en `CandleChart` con `buildProfileRender(candles, spec, settings)` sobre
`win.candles` — las velas de la temporalidad visible (`frvp-plan.md` §2.4). El binning reparte el
volumen de cada vela proporcionalmente al solape de su `[low, high]` con cada fila
(`volumeProfile.ts:140`), de modo que:

- **Al cambiar de temporalidad cambian las velas del rango** → cambian `min(low)`/`max(high)`,
  cambian los límites y la altura de las filas → se reubican POC/VAH/VAL.
- **En TF altos el perfil se emborrona**: con datos de 4h el reparto es uniforme a lo largo de
  bandas de 4h de precio; TradingView, en cambio, reparte con sub-barras (1m/5m…) que dicen en
  qué precio se negoció realmente.

TradingView resuelve ambos problemas eligiendo **una temporalidad de cálculo propia**, que solo
depende de la longitud del rango dibujado (secuencia + tope de 5000 velas). Por eso su histograma
es el mismo en un gráfico de 5m y en uno de 4h.

## 2. Decisiones

| #   | Decisión               | Elección                                                                                                                                                                                                                                                                                                                             | Origen                  |
| --- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------- |
| D1  | Fuente de datos        | Velas de una **temporalidad de cálculo** (`calcTf`) descargadas **bajo demanda** al proveedor activo, para el rango dibujado. El binning y el dominio **no cambian**: solo cambia qué serie se les pasa                                                                                                                              | Plan                    |
| D2  | Elección de `calcTf`   | `resolveProfileWindow(from, toExclusive)`: primera de `Timeframe.ALL` (`1m, 5m, 15m, 1h, 4h, 1d`) con **≤ 5000 velas** en el rango. **Solo función del rango**: ni el hook ni el dominio reciben el TF visible ⇒ invariante estructural                                                                                              | TV / usuario (opción 1) |
| D3  | Tope de velas          | `PROFILE_MAX_BARS = 5000` (el mismo que TV y que `MAX_WINDOW_CANDLES`). Si ni `1d` cabe (rango > ~13,7 años) se **recorta el inicio** conservando el final (regla de `clampRangeWidth`)                                                                                                                                              | Plan                    |
| D4  | Almacenamiento         | **Repositorio de velas existente**, claveado por la `calcTf` (`repository.save/find(instrument, calcTf, …)`): reutiliza `fetchMissing` (huecos, paginación ≤ 5000 velas, dedup en vuelo, paralelismo acotado) y persiste entre sesiones                                                                                              | Usuario                 |
| D5  | Semántica del rango    | El spec pasa a ser un **periodo** `[from, toExclusive)`; `toExclusive = to + ancla` se guarda al crear y al redimensionar el borde derecho. `from` sigue siendo la apertura de la primera vela (no cambia)                                                                                                                           | Plan                    |
| D6  | Anti-futuro (§12B)     | El extremo se recorta a `min(toExclusive, fin del periodo de la última vela expuesta)` — **no** a su apertura +1: eso dejaría fuera la cola de la última vela visible y reintroduciría el corte del borde derecho. `fetchMissing` recorta además a `Date.now()`. En sesión con cursor el perfil no pide ni pinta más allá del cursor | T4                      |
| D7  | Fallback               | Sin datos de `calcTf` (fetch fallido, proveedor sin ese histórico, rango en el hueco) → **se pinta con las velas expuestas del gráfico** (el comportamiento actual), como TV cuando no hay datos finos. Pintado progresivo: primero grueso, luego fino                                                                               | Plan                    |
| D8  | Dónde vive la descarga | Hook `useProfileSeries` llamado en **`ChartView`** (tiene la ventana y `drawings`); prop nueva `source` que le pasa `MainArea` desde `data.source`                                                                                                                                                                                   | Plan                    |
| D9  | Sin `reload()`         | La descarga de un perfil **no** recarga la ventana (evita bucles y auto-fetch fantasma): el chart se entera por su propio camino cuando navega al rango                                                                                                                                                                              | Plan                    |
| D10 | Status / busy          | **Silencioso**: un fallo de descarga degrada a D7 sin tocar `status` (un status por perfil sería ruido). Documentado como conocido                                                                                                                                                                                                   | Plan                    |
| D11 | Caja y tiradores       | La geometría sigue usando `from`/`to` (aperturas ancla, siempre presentes en los datos). `toExclusive` **solo selecciona datos** — `timeToX(toExclusive)` devolvería `null` si esa vela aún no está cargada y tumbaría la caja                                                                                                       | Plan                    |

## 3. Diseño

### 3.1 Dominio: ventana de cálculo (nuevo fichero)

```ts
// src/domain/volumeProfile/profileTimeframe.ts
import { Timeframe } from '@/domain/candles/timeframe'

/** Tope de velas de un perfil: el mismo que TV (< 5000) y que `MAX_WINDOW_CANDLES`. */
export const PROFILE_MAX_BARS = 5000

export interface ProfileWindow {
  from: number
  toExclusive: number
  timeframe: Timeframe
}

export function resolveProfileWindow(
  from: number,
  toExclusive: number,
  maxBars: number = PROFILE_MAX_BARS,
): ProfileWindow
```

- **Fase 1 — acotar**: `bars(from, toExclusive, 1d) > maxBars` ⇒ `from = toExclusive - maxBars × 1d`
  (conserva el final; `clampRangeWidth` hace lo mismo con el inicio).
- **Fase 2 — elegir**: primera `Timeframe` de `Timeframe.ALL` (ya está ordenado `1m…1d`) con
  `bars ≤ maxBars`, donde `bars = floor((toExclusive − 1 − from) / tf.ms) + 1` (los límites del
  periodo son `[from, toExclusive)`, inclusive→exclusivo).
- Rango **vacío o invertido** (`toExclusive ≤ from`) ⇒ devuelve `1m` sin lanzar: el que falla
  es `buildVolumeProfile` (`InvalidProfileRangeError` → `null`), igual que hoy.
- **Desviación de TV**: no existe `30m` en el catálogo (`timeframe.ts`), así que entre `15m` y
  `1h` se salta ese paso (rangos de > ~52 días); y no hay TFs de segundos (TV usa `1S` para
  rangos ≤ 5 min y en charts de segundos) — nuestro fino mínimo es `1m`.

`volumeProfile` ya importa de `candles` (`Candle`), así que la flecha del diagrama **no cambia**.

### 3.2 El spec pasa a ser un periodo: `toExclusive`

```ts
// src/components/utils/volumeProfileData.ts
export interface VolumeProfileSpec {
  id: string
  /** Apertura de la primera vela del rango (inclusive). */
  from: number
  /** Apertura de la última vela ancla (la usan la caja, los tiradores y el hit-test). */
  to: number
  /** Fin del periodo que cubre el perfil, exclusivo: `[from, toExclusive)`. */
  toExclusive: number
}
```

- **Creación** (`drawPointer.ts:143`): `toExclusive = to + anchorMs`. `DrawPointerProps` gana
  `profileAnchorMs: number` (los ms del TF visible, que es con el que se snapea; lo aporta
  `CandleChart` con `timeframe?.ms ?? 0`).
- **Redimensionado** (`profileDrawing.ts:resizeProfile`): gana el parámetro `anchorMs` —
  - borde `from`: solo cambia `from` (`toExclusive` intacto, D5),
  - borde `to`: `to = max(time, from)` y `toExclusive = to + anchorMs` (re-anclado al TF actual,
    que puede ser distinto con el que se creó).
  - La comprobación de «sin cambios» de `drawPointer.ts:241` pasa a comparar también `toExclusive`
    (arrastrar el borde derecho hasta la misma vela en otro TF sí debe re-anclar).
- **Borradores/preview** (`ProfileDraft`, `layoutDraft`, `profileRect`): **sin cambios** (D11).
- **Persistencia** (`chartUiStorage.ts`): `isProfileSpec` acepta `toExclusive` finito; un blob
  legado **no lo trae** ⇒ en `parseSessionChartUi` se normaliza con
  `to + Timeframe.from(timeframeGuardado).ms` (mejor esfuerzo: el TF de la sesión es el último
  activo; si el usuario redimensiona después, queda re-anclado bien). El parser de sesión ya
  conoce el `timeframe` del blob, así que `parseProfiles` recibe los ms como parámetro.
- **Lectura** (`volumeProfileData.ts:buildProfileRender`): el único cambio de cálculo —

  ```ts
  profile = buildVolumeProfile(candles, {
    from: spec.from,
    // El spec define el periodo [from, toExclusive); el dominio trabaja con
    // aperturas inclusivas ⇒ último ms del periodo. Times en ms enteros:
    // `time <= toExclusive - 1` ⇔ `time < toExclusive`.
    to: spec.toExclusive - 1,
    rows: settings.rows,
    valueAreaPct: settings.valueAreaPct,
  })
  ```

  Con la serie del propio TF ancla esto da **exactamente el resultado de hoy** (el último
  candle incluido es el ancla); con un TF más fino se incluyen también las velas que caen dentro
  de la última vela ancla (el fallo del borde derecho actual).

### 3.3 Descarga y lectura: `useProfileSeries`

```ts
// src/components/hooks/useProfileSeries.ts
export interface ProfileSeriesDeps {
  /** Lo mínimo de `MarketDataSource` que hace falta para pedir y leer. */
  source: Pick<MarketDataSource, 'instrument' | 'repository' | 'provider'>
  profiles: readonly VolumeProfileSpec[]
  /** Velas expuestas de la ventana (recorte anti-futuro, D6). */
  exposed: readonly Candle[]
  /** Solo la pestaña Gráfico activa con perfiles (D8). */
  enabled: boolean
}

export function useProfileSeries(deps: ProfileSeriesDeps): ReadonlyMap<string, readonly Candle[]>
```

Por cada spec, en un `useEffect` con **clave serializada** (no identidad del array, para que los
ticks del feed en vivo no re-disparen nada):

1. **Recorte temporal (D6)**: `end = min(spec.toExclusive, exposedEnd + step)`, con `step` = el
   hueco positivo menor de la serie expuesta (su anchura de vela; tolerante a huecos). Si
   `end ≤ from` o no hay velas expuestas ⇒ sin serie (fallback D7). `fetchMissing` recorta
   además a `now`.
2. **`resolveProfileWindow(spec.from, end)`** → `{ from, toExclusive, timeframe }` (D2/D3).
3. **`fetchMissing({ instrument, timeframe: calcTf, repository, provider }, { from, to: end − 1 })`**
   — lee el repositorio, planifica solo los huecos y baja las páginas que falten (≤ 5000 velas ⇒
   ≤ 5 páginas de 1000). Si ya está todo, **cero peticiones**.
4. **`repository.find(instrument, calcTf, { from, to: end − 1 })`** → la serie del perfil.
   Vacía ⇒ no se registra (D7). Error de red ⇒ se ignora y se sirve lo que haya (D7/D10).
5. Resultado en el `Map<specId, serie>`; se descartan las ids que ya no están en `profiles`.

Detalles:

- **Secuencial entre specs** (no `Promise.all`): `fetchMissing` ya hace ≤ 5 páginas en paralelo,
  así que el techo global se mantiene en 5 peticiones concurrentes.
- **`alive` en el cleanup**: `fetchMissing` no se puede cancelar; sus resultados solo se aplican
  si el efecto sigue vigente (mismo patrón que `useMarketData`).
- **Sin bucles**: el estado de la ventana **no** se recarga (D9), así que `win.candles` no cambia
  por culpa de este efecto; la clave del efecto solo cambia si cambia un spec, el instrumento o el
  extremo expuesto que recorta (no en cada tick).
- **No recibe `timeframe`**: es la garantía estructural de D2 — el resultado no puede depender del
  TF visible.

### 3.4 Render: serie fina con fallback

`CandleChart.tsx:174`:

```ts
const renders = useMemo(
  () =>
    profiles
      .map((spec) =>
        buildProfileRender(profileSeries?.get(spec.id) ?? candles, spec, profileSettings),
      )
      .filter((render): render is ProfileRender => render !== null),
  [candles, profileSeries, profiles, profileSettings],
)
```

- `profileSeries` es la nueva prop opcional (`ReadonlyMap<string, readonly Candle[]>`).
- Mientras la serie fina no llega se pinta con `candles` (grueso) y, cuando llega, se refina:
  pintado progresivo, sin estado de carga (D7).
- `buildProfileRender` no cambia de firma; solo pasa a filtrar con `toExclusive` (§3.2).

### 3.5 Plumbing

```
App ─ useMarketData → MarketDataSlice.source
  └─ MainArea ─ <ChartView source={data.source} drawings={data.alerts…} />
        └─ ChartView ─ useProfileSeries({ source, profiles, exposed: win.candles, enabled })
              └─ CandleChart ─ profileSeries={profileSeries}
```

- `ChartViewProps` gana `source?: MarketDataSource` (type-only) y llama al hook **antes** del
  `if (!active) return null` (reglas de hooks), con
  `enabled = active && editingSpec === null && (drawings?.profiles?.length ?? 0) > 0`.
- `CandleChartProps` gana `profileSeries?`. Nada más cambia en la cadena: replay/test-forward no
  reciben `drawings` ni `source` ⇒ siguen sin perfiles.

### 3.6 Vida de los datos

- **Clave de persistencia**: `instrument + calcTf` (la misma que el resto de la app). Si `calcTf`
  coincide con el TF visible, los datos son **los mismos que los del chart** (cero descarga si el
  rango está cubierto). Si es distinta, es una serie nueva que el usuario verá si algún día
  selecciona ese TF (con huecos que la ventana rellena sola al navegar — `windowFetch` ya sabe).
- **Entre sesiones**: persistida ⇒ la segunda vez no hay descarga (solo `find`).
- **Coste máximo por perfil**: ≤ 5000 velas ⇒ ≤ 5 páginas de 1000 (`pageSize` de los tres
  proveedores), deduplicadas en vuelo por `fetchMissing`.

## 4. Alternativas descartadas

| Alternativa                                       | Por qué se descarta                                                                                                                                                                       |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Usar el TF del gráfico si cabe en 5000 velas      | Es hoy el comportamiento: el histograma **sigue** cambiando con el TF (decisión del usuario: invariante primero)                                                                          |
| Preferir los datos ya cargados del TF visible     | Más nítido y sin descarga, pero el resultado pasaría a depener de qué haya en el repositorio ⇒ no determinista (§12C) y rompe la invariante                                               |
| Caché en memoria en vez del repositorio           | Descartado por el usuario: se pierde la reutilización entre sesiones y habría que reescribir el planificador de huecos                                                                    |
| Recargar la ventana tras la descarga (`reload()`) | Dispara el auto-fetch de la ventana y un bucle potencial con el efecto del hook (D9)                                                                                                      |
| Pintar solo cuando llegue la serie fina (sin D7)  | Un proveedor sin datos finos dejaría el perfil **en blanco** en vez de degradar; TV sí cae al TF del gráfico                                                                              |
| Cambiar el dominio a rangos exclusivos            | `buildVolumeProfile` está testeado y documentado con límites inclusivos; la conversión `toExclusive − 1` es exacta en ms enteros y vive en la capa que conoce el spec                     |
| Extender la caja a `timeToX(toExclusive)`         | `timeToCoordinate` devuelve `null` para tiempos sin vela cargada y `profileRect` dejaría de pintar **todo** el perfil (D11). Posible mejora visual con fallback a `to` (fuera de alcance) |
| TFs de segundos / `30m`                           | No existen en `Timeframe` (catálogo cerrado, `timeframe.ts:3`)                                                                                                                            |

## 5. Rondas TDD

Convención: rojo → verde → `pnpm test && pnpm typecheck && pnpm format:check && pnpm imports:check`.

- **T1 — Dominio** (`src/domain/volumeProfile/profileTimeframe.ts`,
  `test/domain/volumeProfile/profileTimeframe.test.ts`): elección por longitud de rango (rango de
  1 vela de 1h ⇒ `1m`; 4 días ⇒ `5m`; 30 días ⇒ `15m`), frontera exacta (5000 velas ⇒ cabe, 5001
  ⇒ salta de TF), rango vacío/invertido ⇒ `1m` sin lanzar, recorte cuando ni `1d` cabe (conserva
  `toExclusive`), determinismo e independencia de cualquier TF visible (no hay tal parámetro).
- **T2 — Spec y render** (`volumeProfileData.ts` + `profileDrawing.ts` + `drawPointer.ts`,
  tests espejo): `buildProfileRender` incluye la vela que abre **dentro** de la cola
  (`to ≤ time < toExclusive`) y excluye la que abre en `toExclusive`; en el TF ancla el resultado
  es idéntico al de hoy; `resizeProfile` con borde `to` re-ancla `toExclusive` y con borde `from`
  lo conserva; creación con `profileAnchorMs`.
- **T3 — Persistencia** (`chartUiStorage.test.ts`): round-trip de un spec con `toExclusive`;
  blob legado sin el campo ⇒ normalizado con el TF de la sesión; campo no finito ⇒ mismo
  fallback (y el resto del blob no se tira).
- **T4 — Hook** (`test/components/hooks/useProfileSeries.test.ts`, con `renderHook`/`render`):
  elige la `calcTf` por el rango **ignorando** el TF visible (misma serie de entrada con
  `timeframe` 1h y 4h ⇒ mismas claves), descarga solo los huecos (cubierto ⇒ `provider` no se
  llama), recorta al final de las velas expuestas (anti-futuro: no pide más allá del cursor),
  no re-pide en cada tick (clave estable), specs borrados ⇒ entradas fuera del mapa, fetch
  fallido o serie vacía ⇒ sin entrada (fallback), specs secuenciales (≤ 5 peticiones en vuelo).
  **Extraído a `test/support/`:** `fakeRepository` (hoy local en `fetchMissing.test.ts:33`) —
  regla de AGENTS.md (compartido por ≥ 2 ficheros, construye sin `expect`).
- **T5 — Integración** (`CandleChart.test.tsx`): con `profileSeries` en la prop se pinta la serie
  fina; sin ella se pinta `win.candles` (como hoy); **cambiar `timeframe` no cambia el render**
  cuando hay serie fina (la invariante del plan, en el punto donde se ve el síntoma);
  `ChartView` pasa `source` y solo monta el hook en la pestaña Gráfico activa.
- **T6 — Documentación** (§9).

## 6. Invariantes

- **Invariante del plan**: para un spec dado, el histograma **no depende del TF visible** —
  `resolveProfileWindow` y `useProfileSeries` no reciben ningún timeframe; solo se degrada (D7)
  cuando **no existen** datos de la `calcTf`, igual que TV.
- **Anti-futuro (§12B)**: ni peticiones ni velas más allá de `min(toExclusive, última vela
expuesta, ahora)`.
- **Determinismo (§12C)**: mismos specs + mismos datos ⇒ mismo perfil; la elección de `calcTf`
  es una función pura del rango.
- **Conservación de volumen**: `Σ filas = Σ volumen` de la serie usada (dominio intacto).
- **Sin cambios en el dominio**: `buildVolumeProfile`/`valueArea` y su contrato `Indicator` no
  se tocan; las estrategias siguen sin ver el FRVP.
- **Un solo chart, sin recargas**: el hook no llama `reload()` ni crea instancias de datos
  paralelas.

## 7. Riesgos conocidos

- **Borde derecho legado**: specs guardados antes de este plan se normalizan con el TF de la
  sesión (mejor esfuerzo, §3.2); si el spec se creó en otro TF, el periodo puede excluir o
  incluir de más una vela hasta que el usuario redimensiona.
- **`toExclusive` en el hueco**: al dibujar fuera de datos el tiempo no se snapea
  (`snapToCandle` devuelve el tiempo libre) y el ancla es una aproximación; el perfil en el hueco
  ya devuelve `null` hoy, así que el efecto visible es nulo.
- **Series a medias en el repositorio**: una `calcTf` solo tendrá los rangos de perfiles; si el
  usuario luego abre ese TF, la ventana verá huecos y los rellenará sola (mecanismo existente).
  En `localStorage` (`DEFAULT_CANDLE_STORE` es `indexeddb`) el crecimiento puede acercar la
  cuota: el error ya se traduce con `describeFetchError`.
- **Primer pintado progresivo** (grueso → fino): el POC puede "saltar" una vez cuando llegan los
  datos finos; documentado, sin estado de carga.
- **Coste en rangos largos sobre TFs muy finos**: p. ej. rango de 4 días en un gráfico de 1m ⇒
  `calcTf = 5m` (10080 velas de 1m > 5000) — se descargan ~1200 velas de 5m aunque las de 1m
  estén cargadas. Es exactamente lo que hace TV (el tope de 5000 es su decisión) y queda
  registrado como desviación aceptada en §8.

## 8. Fuera de alcance (v2+)

- TFs de segundos (`1S`) y `30m`: no están en el catálogo `Timeframe`.
- **Extend right**, _developing_ POC/VA, `Ticks Per Row`, `Values` por fila (pendientes desde
  `frvp-plan.md` §7).
- Mostrar la `calcTf` en la UI (p. ej. junto al perfil o en el status) — se valorá si el usuario
  nota las descargas.
- Perfiles en replay/test-forward (siguen solo en la pestaña Gráfico).
- Ampliar el tope de 5000 velas para datos **ya locales** (más nitidez en TFs finos a costa de
  no ser estrictamente TV).
- Caja visual extendida hasta el borde derecho de la última vela ancla (D11, con fallback ante
  `timeToX` nulo).

## 9. Documentación al terminar

- `docs/domain-diagram.md` §5: añadir `resolveProfileWindow`, `PROFILE_MAX_BARS` y el tipo
  `ProfileWindow` (paquete `volumeProfile` ya existente; sin flechas nuevas). `pnpm docs:check`.
- `docs/proyectstate.md`: sección nueva «Plan: FRVP con datos de temporalidad inferior (completa,
  AAAA-MM-DD)» con el resumen y el enlace a este plan.
- `docs/plans/frvp-plan.md`: marcar **§0 D2**, la fila «Pedir datos de timeframe inferior (como
  TV)» de §3 y el ítem de §7 como **revocados por este plan** (con enlace), para que no queden
  dos decisiones contradictorias.
- `pnpm format` (Markdown incluido) y los cuatro comandos de AGENTS.md en verde.
- Mensaje de commit sugerido (AGENTS.md §Git: no se hace commit):
  `feat: calculate fixed range volume profiles with lower-timeframe data`

## 10. Notas de implementación

**T1…T6 completados con TDD (2026-12-22)** — `pnpm test && pnpm typecheck && pnpm format:check &&
pnpm imports:check` en verde (**1867 tests**, 133 ficheros; **+34** de este plan).

- **T1 — Dominio**: `src/domain/volumeProfile/profileTimeframe.ts` (`resolveProfileWindow`,
  `PROFILE_MAX_BARS`, `ProfileWindow`) + 13 tests.
- **T2 — Spec y render**: `VolumeProfileSpec.toExclusive`, `buildProfileRender` con
  `to: toExclusive − 1`, `resizeProfile` con `anchorMs`, `DrawPointerProps.profileAnchorMs`
  (`timeframe?.ms ?? 1` en `CandleChart`) + tests de cola/corte/re-anclaje.
- **T3 — Persistencia**: `chartUiStorage` normaliza specs legados con el TF de la sesión (junto
  con T2: sin esto los perfiles guardados habrían dejado de pintar).
- **T4 — Hook**: `src/components/hooks/useProfileSeries.ts` + 8 tests; `fakeRepository` extraído a
  `test/support/repository.ts` (compartido con `fetchMissing`).
- **T5 — Plumbing**: `MainArea → ChartView → CandleChart` con `source` (prop requerida) y
  `profileSeries`; el hook corre siempre (reglas de hooks) pero solo `enabled` en la pestaña
  Gráfico activa, sin editor abierto y con perfiles (D8). Tests: descarga desde `ChartView` (+3) y
  en `CandleChart` la serie fina manda, el fallback a la ventana y **el test de la invariante**
  (cambiar `timeframe` no cambia el render).
- **T6 — Documentación**: `proyectstate.md` (sección nueva), este plan en «implementado» y
  `domain-diagram.md` §5 (ya actualizado en T1); `frvp-plan.md` marcado como revocado en §0/§3/§7.

Dos deltas respecto al borrador, ambos salidos con TDD:

1. **Recorte anti-futuro (D6)**: era `exposedEnd + 1` y **cortaba la cola de la última vela
   expuesta** — exactamente el fallo del borde derecho que `toExclusive` viene a arreglar: con un
   perfil que toca el precio actual, el histograma volvía a depender del TF visible. Ahora el
   periodo se corta en el **fin del periodo de la última vela expuesta** (su anchura = hueco
   positivo menor de la serie, tolerante a huecos).
2. **`fetchMissing`: dedup con alcance por repositorio** (`WeakMap<repo, Map<clave, promesa>>`):
   la clave era solo `instrumento|tf|from|to`, así que dos fuentes con el mismo rango compartían
   la página en vuelo y **el segundo repositorio se quedaba sin datos** (lo descubrió el test de
   granularidad de T4; en producción solo hay un repo, pero un cambio de proveedor en vuelo
   podía dispararlo). Test de regresión en `fetchMissing.test.ts`.
