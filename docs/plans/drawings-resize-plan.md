# Plan: redimensionado de dibujos y anclaje en el hueco del chart

> **Estado: implementado (2026-11-28).** — T1…T7 completados con TDD.
> **Objetivo:** (a) **redimensionar** dibujos ya colocados — cajas por ancho y altura, volume
> profile por inicio y fin del rango — y (b) que el **puntero de dibujo pueda salirse de los
> datos** (el hueco a la derecha de la última vela / a la izquierda de la primera), donde hoy el
> clic se ignora en silencio.
> **Fuentes:** `docs/architecture.md` (§3A, §11, §14), `docs/proyectstate.md`,
> `docs/plans/box-drawings-plan.md`, `docs/plans/frvp-plan.md`, exploración del código.
> **Alcance:** `src/components/**` (utils + hooks + organismos). **No** toca `src/domain/**` ni
> `src/storage/**` → `docs/domain-diagram.md` **no** cambia; `chartUiStorage` tampoco (ver D8).

## 1. Contexto — qué hay hoy y qué corta

| Hoy                                                                                                                                   | Problema                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `coordinateToTime(x)` → `null` fuera de los puntos de datos (`drawPointer.ts:63-66`)                                                  | `pointAt` devuelve `null` → **`onSelect` ni se invoca** (`chartPointer.ts:45-46,67-68`): no se puede anclar nada en el hueco                                      |
| `snapToCandle` recorta a la primera/última vela (`profileDrawing.ts:34-45`)                                                           | El extremo de un perfil **nunca** puede pasar de los datos existentes                                                                                             |
| `timeToCoordinate` solo devuelve x si el tiempo es un punto de datos (`boxPrimitive.ts:225-228`, `volumeProfilePrimitive.ts:257-260`) | Una caja/perfil con extremo en el hueco daría `boxRect = null` → **no se pinta y no intercepta clics** (`boxPrimitive.ts:71,196`; `volumeProfilePrimitive.ts:69`) |
| `boxAt` no distingue borde de interior (`boxDrawing.ts:159-177`) y la selección es booleana (`selectedBoxId`)                         | No hay tiradores: imposible redimensionar                                                                                                                         |
| El FRVP **no tiene `hitTest`** (`volumeProfilePrimitive.ts`)                                                                          | Los perfiles solo se seleccionan/borran desde el panel (`frvp-plan.md:264-265`)                                                                                   |
| `handleScroll: true` en el chart (`chartSetup.ts:51`)                                                                                 | Un arrastre competiría con el paneo — la alternativa ya se descartó en `box-drawings-plan.md:114`                                                                 |

```mermaid
flowchart TB
    P["pointermove / clic sobre el contenedor"] --> T{"timeAt(x)<br/>coordinateToTime"}
    T -->|"null: x en el hueco"| N["pointAt → null<br/>el clic se ignora y el hover limpia"]
    T -->|"número: punto de datos"| S["onSelect → nextBoxDrawing / snapToCandle / selección"]
    N -.->|"T1: conversión con hueco"| G["xToTime con extrapolación<br/>logicalToCoordinate + índice derivado"]
    G --> S
    S --> R["Redimensionar: tiradores + sesión de arrastre (T4-T6)"]
```

## 2. Decisiones

| #   | Decisión                      | Elección                                                                                                                                                                                                                                                   | Origen                  |
| --- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| D1  | Cómo se agarra un perfil      | **Clic sobre el dibujo** lo selecciona (mismo criterio que las cajas) y aparecen sus tiradores de inicio/fin → exige `hitTest` en el primitive de perfiles                                                                                                 | **Usuario, 2026-11-28** |
| D2  | Imán del puntero              | **Dentro de los datos**: vela más cercana (como hoy). **En el hueco**: tiempo libre, sin imán. Vale igual para crear y para redimensionar                                                                                                                  | **Usuario, 2026-11-28** |
| D3  | Extremos del perfil           | **Ambos** pueden salirse de los datos (inicio antes de la primera vela, fin después de la última); el perfil pinta el tramo con velas                                                                                                                      | **Usuario, 2026-11-28** |
| D4  | Conversión tiempo/precio ↔ px | **Un único módulo con extrapolación** compartido por el puntero _y_ por los dos primitives: se conserva el invariante «pintado y selección usan las mismas conversiones» (`box-drawings-plan.md:140`)                                                      | Plan (§3.1)             |
| D5  | Tiradores                     | Cajas: **4 bordes + 4 esquinas**; perfiles: **2 extremos**. Tamaño fijo en px, visibles **solo con el dibujo seleccionado**                                                                                                                                | Plan (§3.2)             |
| D6  | Arrastre                      | **Previsualización con `setDraft`** (no se muta la lista en cada frame) y **commit al soltar** vía `onBoxesChange`/`onProfilesChange`                                                                                                                      | Plan (§3.3)             |
| D7  | Conflicto con el paneo        | Durante el arrastre se desactiva `handleScroll` y se restaura al soltar; un arrastre **cancela el clic** (el umbral de 5 px sigue solo para clics)                                                                                                         | Plan (§3.3)             |
| D8  | Persistencia                  | **Sin cambio de esquema**: la geometría sigue siendo 4 números (`from/to/top/bottom`) o 2 (`from/to`); los tiempos arbitrarios del hueco son finitos y los guardas ya los aceptan. La selección y los tiradores **no** se persisten (D5 del plan anterior) | Plan (§3.4)             |
| D9  | Teclado                       | `Escape` deselecciona también el perfil; `Supr` borra el perfil seleccionado (hasta ahora solo se borraba desde el panel)                                                                                                                                  | Plan (§3.4)             |

## 3. Diseño

### 3.1 Conversión con hueco (D4)

`lightweight-charts` corta en los dos sentidos: `timeToCoordinate` solo responde si el tiempo es un
punto de datos y `coordinateToTime` devuelve `null` más allá de la última vela. En cambio
**`logicalToCoordinate(logical)` y `coordinateToLogical(x)` son funciones lineales del índice y sí
extrapolan** (verificado en v5.2.1: `timeScale.indexToCoordinate(logical)` sin cortar en los
extremos). De ahí la estrategia:

1. Intentar el canal directo de la librería.
2. Si corta, derivar el **índice lógico** con las velas que tenemos (serie visible) y pasar por
   `logicalToCoordinate` / `coordinateToLogical` → la posición respeta `barSpacing` y `rightOffset`
   reales, no una pendiente inventada.
3. Para pasar de índice a tiempo (o al revés) fuera de los datos hace falta la **delta media** de
   la serie: `(tÚltima − tPrimera) / (n − 1)`. Con menos de 2 velas el hueco no es calculable → se
   devuelve el extremo de la serie (comportamiento de hoy).
4. Eje de precios: `priceToCoordinate` ya es lineal y responde fuera del rango de precios; solo se
   cae a la pendiente derivada de `min(low)`/`max(high)` si el canal devuelve `null` (chart vacío).

### 3.2 Tiradores y selección (D5)

| Dibujo              | Tiradores                                     | Acción                                        | Se pinta en                                                     |
| ------------------- | --------------------------------------------- | --------------------------------------------- | --------------------------------------------------------------- |
| Caja seleccionada   | `left`, `right`, `top`, `bottom` + 4 esquinas | bordes → ancho **o** altura; esquinas → ambos | `layoutSelection` (marco existente, `boxPrimitive.ts:92-109`)   |
| Perfil seleccionado | `from`, `to` (extremos del rango)             | cambian `VolumeProfileSpec.from/to`           | `layoutProfile` dibuja dos tiradores verticales en los extremos |
| Sin selección       | —                                             | —                                             | —                                                               |

- Selección: **solo puede haber un dibujo seleccionado** a la vez (elegir un perfil deselecciona la
  caja y viceversa; los modos armados `drawing`/`boxTool` siguen teniendo prioridad, como hoy en
  `drawPointer.ts:98-137`).
- `hitTest` de perfiles: recorre los `ProfileRender` al revés (como `boxAt`) y comprueba la caja
  dibujada ± tolerancia (mismo `BOX_HIT_TOLERANCE_PX = 6`).

### 3.3 Sesión de arrastre (D6/D7)

Se añade al contrato de `chartPointer` un **enganche opcional** que decide si un `pointerdown` es
un tirador:

```ts
// grabAt devuelve la sesión; null = no hay tirador bajo el puntero
grabAt?: (point: ChartPointerPoint) => ChartDragSession | null
interface ChartDragSession { move(point: ChartPointerPoint): void; end(point: ChartPointerPoint): void }
```

Flujo: `pointerdown` → `grabAt` → si hay sesión, **no se arma el clic** y se sigue con `pointermove`
→ `move` (previsualiza con `setDraft`) y `pointerup` → `end` (commit) · `pointerleave` → `end` con la
última posición válida (o `setPointerCapture` en el contenedor para no perder el puntero). Durante
la sesión se apaga `handleScroll` y se restaura en `end` (D7).

### 3.4 Dónde vive cada estado

| Estado                                                        | Sitio                                                | Se persiste                        |
| ------------------------------------------------------------- | ---------------------------------------------------- | ---------------------------------- |
| Geometría de cajas/perfiles (resultado del arrastre)          | `useMarketData.boxes` / `.profiles`                  | **Sí** (sin cambio de esquema, D8) |
| `selectedBoxId` (ya existe) + **`selectedProfileId` (nuevo)** | `useMarketData`                                      | **No** (estado de sesión)          |
| Sesión de arrastre, tiradores, drafts                         | refs de `CandleChart` + primitives                   | No                                 |
| Conversión con hueco                                          | `chartTimeScale` (puro, derivado de velas + canales) | No (derivado)                      |

## 4. Contratos propuestos

```ts
// T1 — src/components/utils/chartTimeScale.ts (NUEVO): puro, canales inyectados
export interface ScaleChannels {
  timeToX(time: number): number | null // chart.timeScale().timeToCoordinate
  xToTime(x: number): number | null // chart.timeScale().coordinateToTime
  priceToY(price: number): number | null // series.priceToCoordinate
  yToPrice(y: number): number | null // series.coordinateToPrice
}
export interface GapScale {
  timeToX(time: number): number | null // hueco incluido (T1)
  xToTime(x: number): number | null // hueco incluido (T1)
  priceToY(price: number): number | null
  yToPrice(y: number): number | null
}
// `getCandles` es un **accesor**: la instancia de la escala es estable (se
// registra una vez) y lee siempre las velas frescas, aunque lleguen después.
export function createGapScale(
  channels: ScaleChannels,
  getCandles: () => readonly Candle[],
): GapScale

// T2 — imán con hueco (D2)
export function snapToCandle(candles: readonly Candle[], time: number): number | null

// T4 — sesión de arrastre en el puntero (tipo real en `chartPointer.ts`)
export interface ChartPointerHandlers {
  timeAt(x: number): number | null
  onHover(point: ChartPointerPoint | null): void
  onSelect(point: ChartPointerPoint): void
  grabAt?(point: ChartPointerPoint): ChartDragSession | null
}

// T5 — tiradores de caja (puro)
export type BoxHandle =
  'left' | 'right' | 'top' | 'bottom' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'
export function boxHandleAt(
  rect: BoxRect,
  x: number,
  y: number,
  tolerance?: number,
): BoxHandle | null
export function resizeBox(box: ChartBox, handle: BoxHandle, point: BoxCorner): ChartBox // normaliza

// T6 — tiradores de perfil (puro) + hit test del primitive
export function resizeProfile(
  profile: VolumeProfileSpec,
  edge: 'from' | 'to',
  time: number,
): VolumeProfileSpec
export function profileAt(renders, coords, x, y, tolerance?): VolumeProfileSpec['id'] | null
```

## 5. Mapa de cambios por fichero

| Fichero                                                                | Cambio                                                                                        |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `src/components/utils/chartTimeScale.ts`                               | **NUEVO** — `createGapScale` (D4)                                                             |
| `src/components/utils/chartPointer.ts`                                 | `grabAt` + `pointerup`/`pointerleave` + supresión de clic tras arrastre                       |
| `src/components/utils/drawPointer.ts`                                  | `timeAt`/`priceAt` vía `GapScale`; `grabAt` (tiradores de caja y perfil); selección de perfil |
| `src/components/utils/boxDrawing.ts`                                   | `BoxHandle`, `boxHandleAt`, `resizeBox`                                                       |
| `src/components/utils/boxPrimitive.ts`                                 | handles en `layoutSelection`; `coordinates()` con `GapScale`                                  |
| `src/components/utils/profileDrawing.ts`                               | `snapToCandle` con hueco (D2), `resizeProfile`                                                |
| `src/components/utils/volumeProfilePrimitive.ts`                       | `hitTest`/`profileAt`, tiradores en `layoutProfile`, `coordinates()` con `GapScale`           |
| `src/components/hooks/useMarketData.ts`                                | `selectedProfileId` + `onSelectedProfileChange` (exclusivo con `selectedBoxId`)               |
| `src/components/organisms/CandleChart.tsx`                             | props nuevas, `grabAt`, `handleScroll` durante el arrastre, `Escape`/`Supr` para perfiles     |
| `src/components/templates/ChartView.tsx`, `MainArea.tsx`               | paso de props                                                                                 |
| `src/components/molecules/IndicatorPanel.tsx` → `ProfileSettingsPanel` | la lista resalta el perfil seleccionado                                                       |
| `test/components/utils/chartTimeScale.test.ts`                         | **NUEVO**                                                                                     |
| resto de tests                                                         | ver §6                                                                                        |

## 6. Rondas TDD

Convención: rojo → verde → `pnpm test && pnpm typecheck && pnpm format:check && pnpm imports:check`.

- **T1 — conversión con hueco** (`chartTimeScale.ts` ↔ `chartTimeScale.test.ts`, ambos **NUEVO**).
  Con canales fake: dentro de datos = resultado del canal; a la derecha/izquierda de la serie =
  extrapolación (y respeta el canal `logicalToCoordinate` si da número); sin velas o sin pendiente
  (1 sola vela) ⇒ devuelve el extremo de la serie o `null`; eje de precio fuera de `low..high` ⇒
  extrapolación; canal `null` en un chart vacío ⇒ `null`.
- **T2 — imán con hueco** (`profileDrawing.ts` ↔ `profileDrawing.test.ts`).
  `snapToCandle`: dentro → vela más cercana (tests actuales intactos); `time > última` o `< primera`
  → **devuelve el tiempo libre**; sin velas → `null`. Además, en `CandleChart.test.tsx`: con
  `coordinateToTime` devolviendo `null` a la derecha (hueco), el clic **sí** crea el dibujo.
- **T3 — pintado y hit test en el hueco** (`boxPrimitive.ts`, `volumeProfilePrimitive.ts`,
  `volumeProfileData.ts` ↔ sus tests).
  Caja con `to` más allá de la última vela se **pinta** y **se golpea**; `layoutProfile` ya no
  devuelve `[]` por un extremo fuera de datos; `buildProfileRender` **recorta** el tramo sin velas
  (rango completo sin datos → sigue `null`).
- **T4 — sesión de arrastre en el puntero** (`chartPointer.ts` ↔ `chartPointer.test.ts`).
  `pointerdown` sobre un tirador → `move` en cada `pointermove` y `end` en `pointerup`; el `click`
  posterior **no** dispara `onSelect`; `pointerleave` cierra; sin `grabAt` el comportamiento actual
  queda idéntico (regresión).
- **T5 — redimensionado de cajas** (`boxDrawing.ts`, `boxPrimitive.ts`, `drawPointer.ts`,
  `CandleChart.tsx` ↔ `boxDrawing.test.ts`, `boxPrimitive.test.ts`, `CandleChart.test.tsx`).
  `boxHandleAt` distingue borde/esquina con tolerancia; `resizeBox` normaliza siempre
  (`from<=to`, `top>=bottom`); los handles se pintan solo con la caja seleccionada; E2E: seleccionar
  → arrastrar el borde derecho → cambia `to` (y no `top/bottom`); esquina → cambian los cuatro;
  `Escape` durante el arrastre lo cancela sin commit.
- **T6 — selección y redimensionado de perfiles** (`volumeProfilePrimitive.ts`,
  `useMarketData.ts`, `CandleChart.tsx`, `IndicatorPanel.tsx` ↔ `volumeProfilePrimitive.test.ts`,
  `CandleChart.test.tsx`, `IndicatorPanel.test.tsx`).
  Clic sobre el perfil lo selecciona (y deselecciona la caja); tirador `from`/`to` arrastrable
  (incluido el extremo en el hueco); `Escape` deselecciona; `Supr` borra; la lista del panel
  resalta el seleccionado.
- **T7 — E2E y persistencia** (`App.test.tsx`).
  Redimensionar una caja → `unmount` → remontar → **conserva la geometría**; perfil con `to` en el
  hueco → persiste y vuelve a pintarse; un perfil cuyo rango no toca datos no se pinta pero sigue
  en la lista.
- **T8 — Documentación**: `proyectstate.md` (sección del plan), marcar como resuelto lo de
  «mover/redimensionar» en `box-drawings-plan.md:12,27`, `proyectstate.md:474-476` y «extend
  right»/selección en `frvp-plan.md:264-265,338-346`; `docs:check`.

## 7. Invariantes

- **Pintado = selección**: tiradores, `hitTest` y drafts usan la **misma** `GapScale` (invariante
  de `box-drawings-plan.md:140` extendido al hueco).
- Geometría **siempre normalizada** tras cada frame de arrastre (`boxGeometry`, `from <= to`).
- Un arrastre nunca termina en un clic, y un clic nunca arrastra (D7).
- Los modos armados tienen prioridad sobre seleccionar/redimensionar (orden de `onSelect`).
- Nada derivado ni de sesión se persiste (selección, tiradores, drafts, `handleScroll`).
- Determinismo: mismo puntero → misma geometría; sin tiempo real ni IDs nuevos en el redimensionado
  (los ids `boxN`/`vpN` no cambian → la persistencia y las listas no se rompen).

## 8. Riesgos y trampas

| Riesgo                                                                                                                       | Mitución                                                                                                                                                  |
| ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **R1** `timeToCoordinate`/`coordinateToTime` cortan fuera de datos → dibujo invisible o clic perdido                         | `GapScale` único (D4, T1) usado por pintado, hit test y puntero                                                                                           |
| **R2** La escala es **indexada** (por vela), no temporal: una extrapolación lineal en ms resbalaría si la serie tiene huecos | Derivar el índice lógico y pasar por `logicalToCoordinate` (verificado que extrapolana); con <2 velas, caer al extremo de la serie                        |
| **R3** `handleScroll` panearía mientras se arrastra                                                                          | `applyOptions({handleScroll:false})` durante la sesión (D7); la alternativa de capturar el arrastre completo ya se descartó en `box-drawings-plan.md:114` |
| **R4** `coordinateToPrice` devuelve `null` (chart sin datos)                                                                 | El eje afectado no se mueve (se conserva el último valor válido); sin pendiente calculable no hay hueco de precios                                        |
| **R5** Un perfil cuyo rango **no toca** ninguna vela no se pinta (ya era así: `buildProfileRender` → `null`)                 | Sigue en la lista del panel con sus horas; al llegar datos aparece. Documentado en T7                                                                     |
| **R6** El puntero sale del contenedor a mitad de arrastre                                                                    | `setPointerCapture` en el contenedor; si no, `pointerleave` cierra con la última posición                                                                 |
| **R7** Rendimiento: un `move` por frame                                                                                      | `setDraft` redibuja solo el primitive (sin render de React); el commit es una sola llamada                                                                |
| **R8** Persistencia: ¿habría que versionar el blob?                                                                          | No: los tipos no cambian (D8). Lo verifican los tests roundtrip de `chartUiStorage`                                                                       |
| **R9** Caja y perfil seleccionados a la vez → tiradores ambiguos                                                             | Exclusividad en `useMarketData` (solo un `selected*Id`)                                                                                                   |

## 9. Fuera de alcance

- **Mover** (trasladar) dibujos — sigue aplazado como en `box-drawings-plan.md:27`.
- Redimensionar con teclado o con ajuste fino numérico desde el panel.
- «Extend right» del FRVP con datos sintéticos (otra feature: hoy el perfil pinta solo lo que hay).
- Multi-selección, alineación, guías magnéticas entre dibujos y undo/redo de dibujos.
- Redimensionar líneas de indicadores, niveles de estrategia o el rango de la ventana.

## 10. Gates de cierre

```bash
pnpm test && pnpm typecheck && pnpm format:check && pnpm imports:check   # los cuatro en verde
pnpm docs:check                                                          # Mermaid
pnpm format                                                              # antes de dar por terminada la tarea
```

## 11. Mensajes de commit sugeridos (AGENTS.md §Git: el agente no hace commits)

```
feat: add gap-aware time and price conversion for chart drawings
feat: resize boxes and volume profiles with drag handles
feat: select volume profile by click on the chart
```

## Notas de implementación (2026-11-28)

**T1…T7 completados** (rojo → verde por tarea): **1449 tests, 99 ficheros**, `typecheck`,
`format:check`, `imports:check` y `docs:check` en verde. Deltas reales frente a los contratos
propuestos:

- **T1**: la firma quedó `createGapScale(channels, getCandles)` — el plan escribía un array; el
  **accesor** es necesario porque la instancia es estable (se registra una vez) y debe leer las
  velas frescas. La «duración nominal de vela» se implementa como la **delta más frecuente** de la
  serie (empate → la más fina), cacheada por identidad del array.
- **T2**: el contrato del puntero sigue en **segundos** (convención del chart y de
  `candlesBySecondRef`); la escala trabaja en ms y `timeAt` convierte de vuelta con `toChartTime`.
- **T4**: la trampa **R6** se resolvió con `pointerup`/`pointercancel` en `window` en lugar de
  `setPointerCapture` — el arrastre sobrevive a salir del contenedor sin depender de la semántica
  de captura en jsdom.
- **T5**: `chart` **volvió** a `DrawPointerContext` (en T2 lo había quitado): hace falta para
  apagar y restaurar `handleScroll` (D7). El test de pintado existente pasó de `strokeRect === 2` a
  `10` (contorno + marco + 8 tiradores): fijaba «selección = solo marco».
- **T6**: la **exclusividad** de selección vive en `useMarketData`, no en el gráfico (el gráfico
  solo reporta el golpe); el test del clic se renombró en consecuencia.
- **T6 → bug real detectado al probar la UI**: `MainArea` y `ChartView` no reenviaban
  `selectedProfileId` / `onSelectedProfileChange`, así que en la app el perfil no se seleccionaba y
  no aparecían sus tiradores — los tests de T6 renderizaban `CandleChart` directo y no lo pillaban.
  Se corrigió el hilo y se añadió un **E2E a nivel `App`** (dibujar → clic → seleccionar →
  resaltado en la lista). De paso: un error de unidades en el mock de ese test (segundos ÷ 3 600 000
  en vez de ÷ 3 600) dejaba el rectángulo del perfil en 0,06 px.
- **T7**: los dos E2E de persistencia — caja redimensionada → `unmount` → remontar ⇒ geometría
  conservada (spy en `BoxDrawingPrimitive.prototype.setBoxes`), y perfil con `to` en el hueco dentro
  del blob ⇒ se restaura y el primitive vuelve a tener contenido.
- **Mock**: `chartMock` gana `options()` / `applyOptions()` (espejo de `IChartApi`; el mock está
  documentado como superset de lo que la app necesita).
- **Posterior al cierre (2026-11-29)**: `panState()` en `drawPointer` — `chart.options()` devuelve
  la **referencia viva** del objeto interno y `applyOptions({handleScroll})` fusiona el booleano
  _dentro_ de ese mismo objeto (merge recursivo de la lib), así que guardar la referencia dejaba el
  chart **sin paneo tras el primer redimensionado**. Se copia el estado antes de apagarlo; test de
  regresión con un mock fiel a esa semántica (falla sin el fix: `expected false to be true`).
