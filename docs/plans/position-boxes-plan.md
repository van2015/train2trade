# Plan: toolbar de dibujo y cajas de posición (long/short)

> **Estado: implementado (2026-11-29).** — T1…T7 completados con TDD.
> **Objetivo:** (a) una **toolbar flotante sobre el chart** que sustituya a los dos botones de
> herramienta del sidebar («Añadir rango» / «Añadir caja») y (b) dos herramientas nuevas —**caja de
> long position** y **caja de short position**— con niveles **entrada / stop / target**, creadas con
> **un clic** (SL en el extremo visible, TP a ratio 1:1) y afinadas con tiradores.
> **Fuentes:** `docs/architecture.md` (§3A, §11, §14), `docs/proyectstate.md`,
> `docs/casos-de-uso.md` (UC-06), `docs/plans/box-drawings-plan.md`,
> `docs/plans/drawings-resize-plan.md`, exploración del código.
> **Alcance:** `src/components/**` + documentación. **No** toca `src/domain/**` ni `src/storage/**`
> → `docs/domain-diagram.md` **no** cambia; el blob `ui:chart-state` gana campos **tolerantes**
> sin subir `v` (ver D8).

## 1. Contexto — qué hay hoy y qué molesta

| Hoy                                                                                                                              | Problema                                                                                                                        |
| -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Dos botones sueltos dentro del sidebar: «Añadir rango» (`ProfileSettingsPanel.tsx:41-46`) y «Añadir caja» (`BoxPanel.tsx:53-58`) | Elegir una herramienta está lejos del gráfico y cada herramienta vive en un panel distinto                                      |
| El estado son **dos booleanos** `drawing`/`boxTool` con exclusividad mutua escrita a mano (`useMarketData.ts:215-231`)           | Cada herramienta nueva exige otro booleano + otra exclusión; ya son 4                                                           |
| Pistas contextuales (`Hint`) repartidas en los dos paneles (`ProfileSettingsPanel.tsx:48-52`, `BoxPanel.tsx:60-64`)              | La instrucción de uso no está donde está la herramienta                                                                         |
| `drawPointer.onSelect` encadena `if (props.drawing) … if (props.boxTool) …` (`drawPointer.ts:121-171`)                           | El dispatcher crece linealmente con cada herramienta                                                                            |
| Cajas solo con `id/from/to/top/bottom/style` (`boxDrawing.ts:41-44`) y máquina de **dos clics** (`boxDrawing.ts:102-107`)        | No hay sitio donde guardar entrada/stop/target ni una creación de un clic                                                       |
| `BoxShape` solo admite `fill`/`stroke` de rect (`boxPrimitive.ts:45`); `paint` no dibuja líneas (`boxPrimitive.ts:136-149`)      | Las líneas horizontales de nivel no tienen forma (el único precedente es `ProfileLineShape`, `volumeProfilePrimitive.ts:33-41`) |
| `handleCenters`/`boxHandleAt` reciben **solo px de rect** (`boxDrawing.ts:187-221`)                                              | No pueden situar tiradores de precio (necesitan `priceToY`)                                                                     |

```mermaid
flowchart TB
    T["Toolbar flotante (NUEVO)<br/>sobre .candle-chart"] -->|"tool: 'profile' | 'box' | 'long' | 'short' | null"| M["useMarketData<br/>(estado único, reemplaza drawing/boxTool)"]
    M --> SB["Sidebar: listas, ajustes y estilos<br/>(botones de herramienta ELIMINADOS)"]
    M --> CV["MainArea → ChartView → CandleChart"]
    CV --> DP["drawPointer: dispatcher por `tool`<br/>crear / seleccionar / redimensionar"]
    DP --> PR["Primitives: layout de cajas, posiciones y tiradores"]
    PR -.->|"GapScale compartida"| SC["pintado = hit test = puntero"]
```

## 2. Decisiones

| #   | Decisión                  | Elección                                                                                                                                                                                                                   | Origen                                   |
| --- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| D1  | Dónde vive el selector    | **Toolbar vertical flotante sobre el chart** (estilo TV, con grupo desplegable para variantes); el sidebar conserva listas, ajustes y estilos                                                                              | **Usuario**                              |
| D2  | Alcance de las posiciones | **Con niveles**: entrada / stop / target y su ratio riesgo/beneficio                                                                                                                                                       | **Usuario**                              |
| D3  | ¿Reemplaza los botones?   | **Sí**: «Añadir rango» y «Añadir caja» desaparecen del sidebar                                                                                                                                                             | **Usuario**                              |
| D4  | Gesto de creación         | **Un clic** = precio de entrada; **SL** en el mínimo (long) / máximo (short); **TP** a **ratio 1:1**; después se afina con tiradores                                                                                       | **Usuario**                              |
| D5  | Qué es «mínimo/máximo»    | El **extremo de las velas visibles** (`win.candles` recortado a `win.range`): `min(low)` / `max(high)`. Si ese extremo cae del lado erróneo de la entrada, se limita al lado correcto conservando la distancia (sigue 1:1) | Plan (a corregir si no era la intención) |
| D6  | Estado de herramienta     | **Un único `tool: 'profile' \| 'box' \| 'long' \| 'short' \| null`** que reemplaza `drawing`/`boxTool` y su exclusividad: armar deselecciona, `Escape` desarma, una sola a la vez                                          | Plan                                     |
| D7  | Modelo de la posición     | `ChartBox` gana campos **opcionales** `kind?: 'box' \| 'long' \| 'short'`, `entry?`, `stop?`, `target?`; `top/bottom` siguen existiendo y se **derivan** de los niveles en un único helper                                 | Plan                                     |
| D8  | Persistencia              | Sin subir `SCHEMA_VERSION`: `parseBoxes` **defaultea** `kind` (ausente → `'box'`) y filtra niveles inválidos; un blob v1 (cajas sin `kind`) sigue cargando                                                                 | Plan                                     |
| D9  | El 1:1 es solo del clic   | Al crear, TP = espejo del SL; a partir de ahí cada nivel es **libre** (mover el stop no re-bloquea el TP)                                                                                                                  | Plan                                     |
| D10 | Tiradores de posición     | **5**: 3 de precio (entrada/stop/target) + 2 de tiempo (izq/der); se eliminan esquinas y bordes verticales (el rectángulo lo determinan los niveles)                                                                       | Plan                                     |
| D11 | Zonas y colores           | Long: zona verde `entry→target`, zona roja `stop→entry`; short invertido; los 3 niveles como líneas; el **ratio se muestra en el panel lateral** (texto DOM), no en el canvas                                              | Plan                                     |
| D12 | Montaje de la toolbar     | Dentro de `.candle-chart` (`position: relative`, `CandleChart.tsx:385`) y **centrada a la izquierda** para no chocar con la leyenda (`top:8px; left:12px`, `styles.css:609-622`)                                           | Plan                                     |
| D13 | Pistas de uso             | El `Hint` contextual lo emite **la toolbar** (bajo la herramienta activa); desaparecen los dos `Hint` del sidebar                                                                                                          | Plan                                     |

## 3. Diseño

### 3.1 Estado único de herramienta (D6)

```ts
export type DrawingTool = 'profile' | 'box' | 'long' | 'short'
/** Herramienta armada; `null` = ninguna (solo seleccionar/redimensionar). */
tool: DrawingTool | null
setTool(tool: DrawingTool | null): void   // armar deselecciona (como hoy)
```

Sustuye a `drawing`/`boxTool` + `onDrawingChange`/`onBoxToolChange` y a sus dos efectos
`useDisarmTool` de `CandleChart` (`CandleChart.tsx:197-211`) por **uno solo** (Escape → `setTool(null)`).
En `drawPointer`: prioridad `tool === 'profile'` → `'box'` → `'long' | 'short'` → selección →
`grabAt` (la guarda actual `props.drawing || props.boxTool` pasa a `props.tool !== null`).

> La fase A solo ofrece `'profile' | 'box'`; el union se amplía en la fase B con `'long' | 'short'`
> (una línea + sus slots en la toolbar).

### 3.2 Toolbar (D1, D12, D13)

`src/components/molecules/DrawingToolbar.tsx` (**NUEVO**): botones con `aria-pressed` + un botón
de grupo que abre un desplegable para las variantes (hoy: dos entradas; mañana: Rango · Caja ·
Long · Short). Props: `tool`, `onToolChange`, `hint?: string`. CSS nuevo en `src/styles.css`
(`.chart-toolbar`, `.chart-toolbar__menu`), usando las variables existentes (`--surface`,
`--border`, `--accent`, `--radius`); **no hay `z-index` en el repo**, así que basta el orden de DOM
dentro de `.candle-chart`.

### 3.3 Modelo de la posición (D4, D5, D7, D9, D10, D11)

```ts
/** Caja con niveles: `kind` distinto de 'box' ⇒ entry/stop/target obligatorios en runtime. */
export interface PositionSpec {
  kind: 'long' | 'short'
  entry: number
  stop: number
  target: number
}

/** Crea la posición desde el clic (D4/D5): SL al extremo visible, TP a 1:1 (D9). */
export function positionFromClick(params: {
  kind: 'long' | 'short'
  time: number // instante del clic → `from`
  entry: number // precio bajo el puntero
  visibleLow: number // min(low) de las velas visibles (D5)
  visibleHigh: number // max(high)
  lastTime: number // `to` por defecto = última vela visible
  style: BoxStyle
}): ChartBox
```

- `stop = kind === 'long' ? Math.min(visibleLow, entry - epsilon) : Math.max(visibleHigh, entry + epsilon)`
  (con la limitación lateral de D5); `target = 2 * entry - stop` (1:1).
- **Invariantes**: `top = max(entry, stop, target)`, `bottom = min(…)`, `from ≤ to` — todo calculado
  por un único helper `positionWithLevels(box, {entry?, stop?, target?})`, que es lo que usan la
  creación **y** cada tirador (mantiene D7 sin derivas).
- Pintado: `layoutPosition(box, coords)` → zonas (`fill`) + 3 líneas (`kind:'line'` nuevo en
  `BoxShape` + rama en `paint`, calco de `ProfileLineShape`) + 3 tiradores; `layoutHandles` deja de
  dibujar las 8 esquinas cuando `kind !== 'box'`.

## 4. Contratos propuestos

```ts
// T1 — estado único (sustituye drawing/boxTool)
export type DrawingTool = 'profile' | 'box' | 'long' | 'short'
tool: DrawingTool | null
setTool(tool: DrawingTool | null): void

// T1 — NUEVO src/components/molecules/DrawingToolbar.tsx
export interface DrawingToolbarProps {
  tool: DrawingTool | null
  onToolChange: (tool: DrawingTool | null) => void
  hint?: string
}

// T2 — modelo (boxDrawing.ts)
export type BoxKind = 'box' | 'long' | 'short'
export interface ChartBox extends BoxGeometry { id: string; style: BoxStyle; kind?: BoxKind; entry?: number; stop?: number; target?: number }
export function positionFromClick(p: PositionClick): ChartBox
export function positionWithLevels(box: ChartBox, levels: Partial<PositionSpec>): ChartBox
export type BoxLevelHandle = 'entry' | 'stop' | 'target'
export function levelCenters(box: ChartBox, coords: BoxCoordinates): { level: BoxLevelHandle; y: number }[]
export function positionLevelAt(box: ChartBox, coords: BoxCoordinates, x: number, y: number): BoxLevelHandle | null
export function resizePositionLevel(box: ChartBox, level: BoxLevelHandle, price: number): ChartBox

// T3 — pintado (boxPrimitive.ts)
export interface BoxLineShape { kind: 'line'; x0: number; x1: number; y: number; color: string; lineWidth: number; dashed?: boolean }
export function layoutPosition(box: ChartBox, coords: BoxCoordinates): BoxShape[]
export function levelsOf(id: string): { entry: number; stop: number; target: number } | null   // para el puntero

// T6 — persistencia tolerante (chartUiStorage.ts): sin subir SCHEMA_VERSION
parseBoxes(...)  // defaultea kind ausente → 'box'; filtra niveles no finitos
```

## 5. Mapa de cambios por fichero

| Fichero                                                                    | Cambio                                                                                 |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `src/components/molecules/DrawingToolbar.tsx`                              | **NUEVO** (T1)                                                                         |
| `src/components/utils/drawingTool.ts`                                      | **NUEVO** (T1) — tipo `DrawingTool` compartido sin ciclos                              |
| `src/styles.css`                                                           | **NUEVO** reglas `.chart-toolbar*` + colores de zonas (T1/T3)                          |
| `src/components/hooks/useMarketData.ts`                                    | `tool`/`setTool` en vez de `drawing`/`boxTool` (T1)                                    |
| `src/components/molecules/ProfileSettingsPanel.tsx`                        | **−botón «Añadir rango» y su Hint**; queda lista + ajustes (T1)                        |
| `src/components/molecules/BoxPanel.tsx`                                    | **−botón «Añadir caja» y su Hint**; añade ratio de la posición seleccionada (T1/T7)    |
| `src/components/molecules/IndicatorPanel.tsx`                              | deja de pasar modos (T1)                                                               |
| `src/components/templates/AppSidebar.tsx`, `MainArea.tsx`, `ChartView.tsx` | hilo de `tool` (T1)                                                                    |
| `src/components/organisms/CandleChart.tsx`                                 | prop `tool`, un solo `useDisarmTool`, monta `DrawingToolbar` (T1)                      |
| `src/components/utils/drawPointer.ts`                                      | dispatcher por `tool`; rama `long`/`short` (un clic) y tiradores de nivel (T1/T4)      |
| `src/components/utils/boxDrawing.ts`                                       | `BoxKind`, niveles, `positionFromClick`, `positionWithLevels`, tiradores de nivel (T2) |
| `src/components/utils/boxPrimitive.ts`                                     | `BoxLineShape` + `layoutPosition` + handles de posición + `levelsOf` (T3)              |
| `src/components/utils/chartUiStorage.ts`                                   | `parseBoxes` tolerante con `kind` (T6)                                                 |
| `test/components/molecules/DrawingToolbar.test.tsx`                        | **NUEVO** (T1)                                                                         |
| `test/components/utils/positionBox.test.ts`                                | **NUEVO** (T2)                                                                         |
| resto de tests                                                             | ver §6                                                                                 |

## 6. Rondas TDD

Convención: rojo → verde → `pnpm test && pnpm typecheck && pnpm format:check && pnpm imports:check`.

### Fase A — toolbar

- **T1 — estado `tool` + toolbar + retirada de botones.** Como el tipo rompe la cadena entera, va de
  una vez: `useMarketData`, cadena `AppSidebar/MainArea/ChartView/CandleChart`, `DrawPointerProps`,
  `drawPointer.onSelect/onHover/grabAt`, `DrawingToolbar` + CSS, y **borrado** de los dos botones y
  sus `Hint`.
  **Archivos:** los de §5 (T1) ↔ `DrawingToolbar.test.tsx` **NUEVO**, `useMarketData.test.tsx`,
  `IndicatorPanel.test.tsx`, `CandleChart.test.tsx`, `App.test.tsx`.
  **Aceptación:** (i) una sola herramienta armada y `Escape` la desarma; (ii) E2E en `App`: armar
  _Fixed Range VP_ desde la **toolbar** → dos clics → rango en la lista; ídem para cajas; (iii) los
  paneles del sidebar ya no tienen botones de herramienta (sus tests se reescriben sobre listas y
  ajustes).

### Fase B — cajas de posición

- **T2 — modelo** (`boxDrawing.ts`): `BoxKind`, `positionFromClick` (D4/D5), `positionWithLevels`
  (invariante de niveles), `levelCenters`/`positionLevelAt`/`resizePositionLevel`.
  **Archivos:** `boxDrawing.ts` ↔ **NUEVO** `test/components/utils/positionBox.test.ts`.
  **Tests:** SL al mínimo/máximo visible; TP 1:1 exacto; límite lateral (D5); al mover un nivel solo
  cambia él y se rederivan `top/bottom`; `from` del clic y `to` por defecto.
- **T3 — pintado** (`boxPrimitive.ts`): `BoxLineShape` + rama de `paint`, `layoutPosition` (zonas +
  3 líneas + 3 tiradores), `layoutHandles` condicional a `kind`, `levelsOf(id)`.
  **Archivos:** `boxPrimitive.ts` ↔ `boxPrimitive.test.ts`.
  **Tests:** zonas verdes/rojas en el orden correcto; líneas en los 3 precios; una posición
  seleccionada pinta 3 tiradores de nivel (no 8 esquinas); `layoutBox` de una caja normal **no
  cambia** (regresión).
- **T4 — creación de un clic + tiradores de nivel en el puntero** (`drawPointer.ts`).
  **Archivos:** `drawPointer.ts`, `CandleChart.tsx` ↔ `CandleChart.test.tsx`.
  **Tests:** con `tool='long'` un solo clic crea la posición con SL/TP esperados; `tool='short'`
  invertido; arrastrar el tirador `stop` mueve solo el stop (y `top/bottom`); el tirador `time`
  izquierdo sigue funcionando; con `tool` armado `grabAt` sigue devolviendo `null`.
- **T5 — toolbar con las 4 herramientas** (grupo desplegable + colores de zona en CSS).
  **Archivos:** `DrawingToolbar.tsx`, `boxDrawing.ts` (colores), `styles.css` ↔
  `DrawingToolbar.test.tsx`.
  **Tests:** el grupo expone las 4; elegir una llama `onToolChange` y cierra; el botón activo lleva
  `aria-pressed`; `Escape` global no rompe el desplegable.
- **T6 — persistencia tolerante** (`chartUiStorage.ts`).
  **Archivos:** `chartUiStorage.ts` ↔ `chartUiStorage.test.ts`.
  **Tests:** roundtrip con posición (niveles conservados); blob **v1 con cajas sin `kind`** ⇒ se
  cargan como `'box'`; caja con `entry` inválido ⇒ se descarta **solo esa caja**; el resto del blob
  intacto.
- **T7 — E2E y ratio en el panel.**
  **Archivos:** `App.test.tsx`, `BoxPanel.tsx` ↔ `IndicatorPanel.test.tsx`, `App.test.tsx`.
  **Tests:** crear long con un clic desde la toolbar → la lista la muestra → `unmount` → remontar ⇒
  la posición y sus niveles **persisten**; el panel muestra el ratio 1:1 calculado.
- **T8 — Documentación**: `proyectstate.md` (sección del plan + narrativa),
  `casos-de-uso.md` UC-06 («en el panel» → toolbar; exclusividad 2 → 4 herramientas),
  `box-drawings-plan.md` («otras formas» → posiciones; barra flotante ya no es alternativa
  descartada), `docs:check`.

## 7. Invariantes

- **Una sola herramienta armada**: armar deselecciona, `Escape` desarma y el modo armado tiene
  prioridad sobre seleccionar/redimensionar (`grabAt`).
- `top = max(entry, stop, target)` y `bottom = min(entry, stop, target)` **siempre** derivados en
  `positionWithLevels`: creación y tiradores pasan por ahí (nunca se muta un nivel a mano).
- El 1:1 se aplica **solo al crear** (D9); después cada nivel es libre.
- Pintado = hit test = puntero: las 3 conversiones siguen compartiendo la `GapScale`.
- El blob `v: 1` sigue cargando: una caja sin `kind` es una caja normal (D8); un campo inválido solo
  tira **su caja**.
- Nada de sesión (`tool`, desplegable abierto, selección) se persiste.

## 8. Riesgos y trampas

| Riesgo                                                                                     | Mitución                                                                                            |
| ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| **R1** El cambio `drawing`/`boxTool` → `tool` toca una cadena larga y 5 suites             | T1 va de una vez, con el E2E de `App` como red; los booleans no conviven con el union               |
| **R2** `top/bottom` de una posición se desincronizan de los niveles                        | Único helper `positionWithLevels` + test de invariante (T2)                                         |
| **R3** El extremo visible queda del lado erróneo de la entrada (entry muy cerca del borde) | Limitación lateral de D5 + test (T2)                                                                |
| **R4** Añadir `kind:'line'` al `paint` puede tocar el pintado existente                    | Rama nueva sin cambiar `layoutBox`; test de regresión de caja normal (T3)                           |
| **R5** Blob v1 con cajas sin `kind`                                                        | `parseBoxes` con **default** (no filtro) + test explícito (T6)                                      |
| **R6** Cuatro herramientas × teclado (`Escape`, `Supr`)                                    | Un solo `useDisarmTool`; `Supr` borra lo seleccionado con independencia de la herramienta           |
| **R7** La toolbar choca con la leyenda (ambos arriba a la izquierda)                       | Posición media-izquierda (D12); la leyenda conserva su sitio                                        |
| **R8** `styles.css` no tiene `z-index`                                                     | Orden de DOM dentro de `.candle-chart`; la capa del primitive vive en el canvas, no compite         |
| **R9** «Mínimo/máximo» interpretado mal (D5)                                               | Es una función pura (`visiblePriceRange`) fácil de cambiar; la decisión queda marcada para revisión |

## 9. Fuera de alcance

- Etiqueta de ratio **en el canvas** (va al panel lateral, D11) y textos dentro del chart.
- Mover niveles con teclado, undo/redo de dibujos y plantillas de posición.
- Otros tipos de orden (limit/stop-limit) o calculadora de posición (tamaño de cuenta, % de riesgo).
- Persistir la herramienta activa o la selección entre sesiones.
- Las otras formas descartadas de `box-drawings-plan.md:28` (línea/flecha/canonical).

## 10. Gates de cierre

```bash
pnpm test && pnpm typecheck && pnpm format:check && pnpm imports:check   # los cuatro en verde
pnpm docs:check                                                          # Mermaid
pnpm format                                                              # antes de dar por terminada la tarea
```

## 11. Mensajes de commit sugeridos (AGENTS.md §Git: el agente no hace commits)

```
feat: add floating drawing toolbar and replace sidebar tool buttons
feat: add long and short position boxes with entry, stop and target
docs: record drawing toolbar and position boxes plan
```

## Notas de implementación (2026-11-29)

**T1…T7 completados** (rojo → verde por tarea): **1489 tests, 101 ficheros**, `typecheck`,
`format:check`, `imports:check` y `docs:check` en verde. Deltas reales frente a los contratos
propuestos:

- **T1**: la exclusividad de selección quedó **en el estado**, no en el gráfico: el gráfico solo
  reporta el golpe (`useMarketData.onToolChange` deselecciona al armar). `useDisarmTool` pasó de
  dos llamadas con config de máquina a **una** (`{armed, disarm, notifyOff}`) que resetea ambas
  máquinas: al correr el effect el `tool` de ese render ya es `null`, así que no se puede saber
  cuál estaba armada.
- **T4**: el union `DrawingTool` creció a `'profile' | 'box' | 'long' | 'short'` **en T4** (no en
  T5): la rama de creación necesitaba los valores. La toolbar los expuso en T5 (delta: `HINTS` es
  `Record` exhaustivo, así que T4 tuvo que añadir sus dos textos).
- **T4**: `CandleChart` gana `rangeRef` (el puntero necesita saber qué velas están en pantalla para
  D5); se refresca en el mismo effect que `drawProps`.
- **T4**: el guard de commit del arrastre comparaba solo geometría → **ahora compara geometría +
  los tres niveles** (mover la entrada sin cambiar `top/bottom` no se habría commiteado).
- **T3**: `BoxDraft` gana `position?` para que la previsualización de una posición pinte zonas y
  niveles en vez de un rectángulo discontinuo.
- **T6**: `isChartBox` (que solo filtraba) pasa a `normalizeBox`, que **normaliza**: `kind` por
  defecto `'box'` (blob v1 o valor desconocido) y niveles validados como grupo (los 3 presentes y
  finitos, o ninguno); una posición rota se descarta **solo ella**.
- **T7**: `riskRewardRatio` es una función pura de `boxDrawing` y el ratio se muestra en el panel
  (texto DOM), no en el canvas (D11); el E2E de persistencia usa spy en
  `BoxDrawingPrimitive.prototype.setBoxes` con `mockRestore()`.
- **Tests ajustados** por cambios de comportamiento previstos: `IndicatorPanel` pasó de 4 tests de
  botones a 2 que afirman que **ya no** los hay; los E2E de `App` arman desde la **toolbar**.
