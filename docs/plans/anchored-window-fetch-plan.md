# Plan: auto-fetch anclado a la ventana actual (sin puente hasta hoy)

> **Estado: implementado (2026-12-18).** — T1…T4 completados con TDD (ver «Notas de
> implementación»).
> **Problema reportado (2026-12-18):** «se hacen llamadas consecutivas a la api: si el navegador
> parte de una fecha anterior a la actual, la aplicación va a ir llamando a la api y guardando
> velas hasta que llega a la fecha actual (por ejemplo, no usamos la aplicación varios días, el
> chart está configurado a1 minuto)».
> **Fuentes:** [`plans/window-pagination-plan.md`](./window-pagination-plan.md) (planificador de
> huecos, D1/D3), [`plans/live-feed-plan.md`](./live-feed-plan.md) (D5 revisado: «una sola
> página; la ventana completa el resto al acercarse»), exploración con tests.
> **Decisiones del usuario (2026-12-18):** el auto-fetch pide **solo la última página
> (`pageSize`) anclada a hoy**; el **botón «Descargar» con fechas del usuario no se toca**.
> **Alcance de ficheros:** `src/api/windowFetch.ts`, `src/components/hooks/useChartWindow.ts` y
> sus tests. **No** toca `src/domain/**` ni `src/storage/**` → `docs/domain-diagram.md` **no**
> cambia; `proyectstate.md` sí.

## 1. Contexto — qué se reprodujo

Tests exploratorios sobre el escenario real (1m, `pageSize` 1000, datos de hace2 días):

| Escenario                                           | Comportamiento observado                                                                                                                                           |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **A — auto-fetch** (el chart emite rango hasta hoy) | **3 llamadas consecutivas** caminando desde la última vela persistida (hace2 días) hasta hoy, página a página (con más días, hasta5: tope de ventana de5000 velas) |
| **B — botón con «Desde» antiguo + «Hasta» hoy**     | **16 llamadas** recorriendo los10 días solicitados (paginación legítima del rango que el usuario pidió)                                                            |

El origen está en `uncoveredSpans` (plan `window-pagination-plan.md`): el hueco **posterior a la
última vela persistida** se planifica hasta `wanted.to` — que, con el rango del chart llegando al
presente (el feed en vivo extiende el borde derecho), es **hoy**: el puente `última fecha → hoy`
se descarga entero en páginas encadenadas.

## 2. Decisiones

| #   | Decisión                 | Elección                                                                                                                                                                                                                                                                                                                                                   | Origen                  |
| --- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| D1  | Ventana del auto-fetch   | Si el rango **llega al presente** (`to` dentro de la última página), se acota a **`[ahora − (pageSize−1)×timeframe, ahora]`**: solo se piden las velas de esa ventana que falten (**1 llamada** en el caso reportado). **Si no llega al presente (rango histórico), se pide entero** — el hueco se rellena «al acercarse» (D5 revisado del plan live-feed) | **Usuario, 2026-12-18** |
| D2  | Alcance                  | **Solo el auto-fetch** de `useChartWindow.ensureData`; el **botón «Descargar»** (`onFetch` con fechas) sigue pidiendo el rango exacto que el usuario pidió — sin cambios ni tests rotos                                                                                                                                                                    | **Usuario, 2026-12-18** |
| D3  | Rangos antiguos intactos | Cualquier rango cuyo `to` esté fuera de la última página (p. ej. los tests con datos de2023, un par persistido de la sesión anterior, zoom a una región vieja) **no se toca**: se sigue planificando entero                                                                                                                                                | Plan                    |

## 3. Diseño

### 3.1 Flujo

```mermaid
flowchart TB
    R["rango del chart<br/>(emitido / persistido / gesto)"] --> C["clampRangeWidth (D2 ventana, ≤5000)"]
    C --> F["freshRange (anti-futuro)"]
    F --> N{"¿to llega al presente?<br/>(to ≥ ahora − (pageSize−1)×tf) (D1)"}
    N -->|"no — histórico"| W["wanted intacto"]
    N -->|"sí — llega a hoy"| W2["wanted ∩ [ahora − (pageSize−1)×tf, ahora]<br/>solo la última página"]
    W --> P["planWindowRequests (sin cambios)"]
    W2 --> P
    P --> Q["páginas ≤ pageSize en paralelo"]
    Q --> S["repository.save + reload"]
```

### 3.2 Cambio

- **`src/api/windowFetch.ts`**: nueva función pura `clampToRecentWindow(range, timeframe, pageSize,
now = Date.now())` — hermana de `clampRangeWidth`: si `to` está dentro de la última página,
  devuelve la intersección con `[now − (pageSize−1)×tf, now]`; si no (o si falta algún límite),
  devuelve el rango intacto.
- **`useChartWindow.ensureData`**: tras `freshRange`, acota `wanted` con esa función y pasa el
  resultado a `fetchMissing`. `state.range` (lo que el chart muestra) **no cambia**: solo se
  limita lo que se pide a la red.
- **`onFetch` (botón)**: sin cambios (D2).

## 4. Interfaces

```ts
// src/api/windowFetch.ts (nueva)
export function clampToRecentWindow(
  range: TimeRange,
  timeframe: Timeframe,
  pageSize: number,
  now?: number,
): TimeRange
```

## 5. Mapa de cambios por fichero

| Fichero                                  | Cambio                                                                      |
| ---------------------------------------- | --------------------------------------------------------------------------- |
| `src/api/windowFetch.ts`                 | `clampToRecentWindow` (D1) + doc de la regla                                |
| `src/components/hooks/useChartWindow.ts` | `ensureData` acota antes de `fetchMissing`                                  |
| `test/api/windowFetch.test.ts`           | unidad de `clampToRecentWindow` (T2)                                        |
| `test/components/pages/App.test.tsx`     | E2E del reporte: datos de hace2 días + rango hasta hoy ⇒ **1 llamada** (T1) |
| `docs/proyectstate.md`                   | cabecera + sección                                                          |

## 6. Rondas TDD

- **T1 — E2E del reporte** (`App.test.tsx`).
  _Rojo:_ seed de1000 velas de **1m** terminando **hace2 días**; el chart emite el rango
  `[primera, hoy]` (como hace el real al extenderse el borde con el feed en vivo): hoy se
  observan **3 llamadas** que caminan desde la última vela hasta hoy — el test exige **1 sola
  llamada** cuyo `startTime` ≥ `ahora − 999×1m` (anclado a hoy, no a la última fecha).
- **T2 — unidad** (`windowFetch.test.ts`).
  _Rojo:_ rango que llega al presente ⇒ acotado a la última página; rango histórico ⇒ intacto;
  `to` justo fuera de la última página ⇒ intacto; límites sin decidir ⇒ intacto.
- **T3 — regresión**: los tests existentes de auto-fetch con rangos de2023 («sobre un hueco…»,
  «rango ancho…5 páginas», «acumula con cada gesto») **se mantienen en verde** — prueban D3.
- **T4 — documentación**: este plan, `proyectstate.md`; `pnpm docs:check`.

## 7. Invariantes

- **El auto-fetch nunca puentea desde la última vela hasta hoy**: con el rango llegando al
  presente, solo se pide la última `pageSize` velas (D1); el resto se rellena al acercarse.
- **Rangos históricos intactos** (D3): lo que no llega al presente se planifica entero, como
  hasta ahora — p. ej. zoom sobre un hueco viejo.
- **El botón «Descargar» no cambia** (D2): pide exactamente el rango fechado del usuario.
- `state.range` (lo visible) no se altera: el acote es solo de red.
- Sin tocar `domain/`, `storage/` ni el planificador `planWindowRequests`.

## 8. Riesgos y trampas

- **Huecos visibles al hacer zoom out** con el rango llegando a hoy: la parte antigua del
  hueco no se rellena hasta que el usuario se acerca a ella (sub-rango que no toca el presente)
  — es el comportamiento pedido (D1); el usuario puede forzarlo con el botón «Descargar».
- **`now` en tests**: los tests existentes usan fechas de2023 ⇒ su `to` nunca llega al presente
  y no se ven afectados (T3); los nuevos usan `Date.now()` real con datos relativos.
- **Umbral**: `to ≥ ahora − (pageSize−1)×tf` define «llega al presente»; un rango que termina
  justo más antiguo que esa ventana se pide entero (acotado además por `clampRangeWidth` ≤5000).

## 9. Fuera de alcance

- El botón «Descargar» con fechas (D2) y su paginación.
- Cambiar `planWindowRequests`/`uncoveredSpans` o el ancho `MAX_WINDOW_CANDLES`.
- Relleno progresivo automático de los huecos antiguos (se deja al «acercarse» o al botón).

## 10. Gates de cierre

```bash
pnpm test && pnpm typecheck && pnpm format:check && pnpm imports:check   # los cuatro en verde
pnpm docs:check                                                            # Mermaid
pnpm build
```

Y `docs/proyectstate.md` reflejando el estado real.

## 11. Mensajes de commit sugeridos (AGENTS.md §Git: solo si el usuario lo pide)

```
fix: bound auto-fetch to the recent page instead of bridging to present
```
