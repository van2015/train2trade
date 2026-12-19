# Plan: contador de cierre de vela junto a la etiqueta del precio actual

> **Estado: implementado (2026-12-19).** — T1…T4 completados con TDD (ver «Notas de
> implementación» al final).
> **Objetivo:** mostrar el **contador regresivo al cierre de la vela en curso**, como en
> TradingView, **junto a la etiqueta del precio actual** (eje derecho del chart).
> **Fuentes:** comportamiento de TradingView; código actual de la etiqueta
> (`src/components/utils/lastPriceLine.ts`), overlays HTML del chart (`CandleChart.tsx`, leyenda
> y menú contextual) y `createChartScale`/`priceScale('right').width()`.
> **Rama:** `candle-close-countdown` (creada desde `main`).
> **Alcance de ficheros:** `src/components/utils/closeCountdown.ts` (nuevo),
> `src/components/organisms/CandleChart.tsx`, `src/components/templates/{ChartView,App}` (paso
> del `timeframe`), `src/styles.css` y sus tests. **No** toca `src/domain/**` ni `src/storage/**`
> → `docs/domain-diagram.md` **no** cambia; `proyectstate.md` sí.

## 1. Contexto

TradingView muestra en la etiqueta del precio actual (eje derecho) el tiempo restante hasta el
cierre de la vela en curso (p. ej. `04:59` para una vela de1h). Hoy la app solo pinta la línea
punteada del último cierre con su etiqueta de precio (`syncLastPriceLine`, `title: ''`) y no hay
ninguna indicación de cuánto falta para el cierre.

`lightweight-charts` dibuja la etiqueta del eje en **su propio canvas**: no admite contenido
custom, así que el contador será un **overlay HTML** posicionado sobre el propio eje de precios,
contiguo a la etiqueta.

## 2. Decisiones

| #   | Decisión            | Elección                                                                                                                                                                                                                                                                                                                             | Origen |
| --- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------ |
| D1  | Qué se muestra      | Chip HTML (`data-testid="candle-close-countdown"`), **junto a la etiqueta del precio actual** (a la izquierda de la tira del eje derecho, a la misma `y` del último cierre). Mientras haya velas y `timeframe`; si `priceToCoordinate` da `null` (precio fuera de vista), **oculto**                                                 | Plan   |
| D2  | Hacia cuándo cuenta | Al cierre del **periodo actual de reloj** (rejilla UTC del proveedor, `offset = última vela % step`): independiente de lo fresca que esté la serie — como TradingView. En el borde exacto de apertura muestra **el periodo completo**                                                                                                | Plan   |
| D3  | Formato             | `<1h` ⇒ `mm:ss`; `≥1h` ⇒ `H:mm:ss`; `≥24h` ⇒ `Dd H:mm:ss` (velas de1d/1w). Cifras con `tabular-nums` para que no salte el chip                                                                                                                                                                                                       | Plan   |
| D4  | Reposicionado       | Se recalcula en **cada tick de1 s** + con **cada cambio de velas** + con **cada cambio de `win.range`** (gestos de zoom/pan, que actualizan el rango de la ventana) — **sin suscripciones nuevas** al chart (el mock de `subscribeVisibleTimeRangeChange` solo conserva un handler: registrar otro rompería los tests E2E de rangos) | Plan   |
| D5  | Alcance             | **Solo la pestaña Gráfico** (`App → ChartView → CandleChart` con `timeframe` opcional). Replay/test-forward **no** lo pasan: su «ahora» es histórico y un contador de reloj sería engañoso (follow-up si se quiere)                                                                                                                  | Plan   |
| D6  | Estilo              | Fondo = color de la última vela (`up/down`, el mismo que usa la etiqueta de LWC), texto blanco, `pointer-events: none` (no tapa la interacción), `translateY(-50%)` centrado en la `y`, `right = priceScale('right').width()` +4 px                                                                                                  | Plan   |

## 3. Diseño

### 3.1 Ubicación

```mermaid
flowchart LR
    subgraph Chart["contenedor .candle-chart (position: relative)"]
        P["pane (velas)"]
        CH["chip countdown<br/>right = ancho del eje +4px<br/>top = priceToY(último cierre)"]
        AX["eje de precios de LWC<br/>etiqueta «precio actual»"]
    end
    CH -.->|"misma y, contiguo"| AX
```

### 3.2 Utilidad pura (`src/components/utils/closeCountdown.ts`)

```ts
/** ms hasta el cierre del periodo que contiene `now` (rejilla con `offset`). */
export function remainingToClose(now: number, timeframe: Timeframe, offset: number): number
/** `mm:ss` / `H:mm:ss` / `Dd H:mm:ss` (D3). */
export function formatCloseCountdown(remainingMs: number): string
```

`remainingToClose`: `transcurrido = (now - offset) % step`; `resto = step - transcurrido`;
`transcurrido === 0 ⇒ step` (recién abierto ⇒ periodo completo, D2). Negativos no (módulo
positivo con offset normalizado).

### 3.3 `CandleChart`

- Nueva prop opcional `timeframe?: Timeframe` (D5).
- Estado `tick` incrementado por un `setInterval(1000)` mientras haya velas y `timeframe`
  (limpieza en unmount); el render **recalcula** `remaining` (`Date.now()`) y `y`
  (`candleSeriesRef.current.priceToCoordinate(last.close)`), y el ancho del eje
  (`chartRef.current?.priceScale('right').width()`).
- Los effects existentes de `[candles]` y `[win.range]` ya fuerzan re-render en esas ocasiones
  (D4): el chip se recalcula en el mismo render, sin efectos nuevos de posicionado.
- Render (junto a la leyenda):

```tsx
{
  countdown !== null && timeframe !== undefined && (
    <div
      className="candle-chart__countdown"
      data-testid="candle-close-countdown"
      style={{
        top: coordinate,
        right: scaleWidth + 4,
        backgroundColor: last.isBullish ? up : down,
      }}
    >
      {formatCloseCountdown(countdown)}
    </div>
  )
}
```

### 3.4 Cableado del `timeframe`

`MainArea` (desestructura `timeframe` de `data`) → `<ChartView timeframe={…}>` →
`<CandleChart timeframe={…}>`. `App` no cambia. `ReplayView`/`TestForwardView` no lo pasan (D5)
— la prop es opcional, no rompen.

## 4. Interfaces (resumen)

```ts
// src/components/utils/closeCountdown.ts (nuevo)
export function remainingToClose(now: number, timeframe: Timeframe, offset: number): number
export function formatCloseCountdown(remainingMs: number): string
// CandleChartProps + ChartViewProps: timeframe?: Timeframe   (D5)
// styles.css: .candle-chart__countdown (D6)
```

## 5. Mapa de cambios por fichero

| Fichero                                                                         | Cambio                                                                    |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `src/components/utils/closeCountdown.ts`                                        | **Nuevo** — cálculo y formato puros (D2/D3)                               |
| `src/components/organisms/CandleChart.tsx`                                      | Prop `timeframe`, tick de1 s, chip overlay (D1/D4/D6)                     |
| `src/components/templates/ChartView.tsx`                                        | Prop `timeframe` que reenvía a `CandleChart`                              |
| `src/components/templates/MainArea.tsx`                                         | Pasa `timeframe={timeframe}` (sale de `data`) a `ChartView`               |
| `src/styles.css`                                                                | `.candle-chart__countdown` (chip, `pointer-events: none`, `tabular-nums`) |
| Tests: `closeCountdown.test.ts` (nuevo), `CandleChart.test.tsx`, `App.test.tsx` | Ver §6                                                                    |
| `docs/proyectstate.md`                                                          | Cabecera + sección                                                        |

## 6. Rondas TDD

Convención: rojo → verde → `pnpm test && pnpm typecheck && pnpm format:check && pnpm imports:check`.

- **T1 — utilidad** (`test/components/utils/closeCountdown.test.ts`).
  _Rojo:_ (a) a mitad de periodo ⇒ `step − transcurrido`; (b) justo en el borde de apertura ⇒
  `step` completo (D2); (c) con `offset` distinto de0 (rejilla desplazada) el cierre cae en la
  rejilla; (d) formato `04:59`, `1:02:03`, `2d 3:00:00`, `59:59`→`1:00:00` (D3).
- **T2 — componente** (`test/components/organisms/CandleChart.test.tsx`).
  _Rojo:_ (a) con velas + `timeframe` + `priceToCoordinate(75)` ⇒ chip visible con formato
  `mm:ss` y `style.top =75`, `style.right =74` (eje70 +4 del mock); (b) fake timers: +1 s ⇒ el
  texto **decrece un segundo**; (c) sin `timeframe` ⇒ ausente; (d) sin velas ⇒ ausente;
  (e) `priceToCoordinate ⇒ null` ⇒ ausente; (f) rerender con `win.range` nuevo ⇒ se vuelve a
  consultar la coordenada (D4).
- **T3 — E2E** (`test/components/pages/App.test.tsx`).
  _Rojo:* en la pestaña Gráfico con datos, `getByTestId('candle-close-countdown')` existe y su
  texto casa con `/^\d+:\d{2}$/` (timeframe por defecto1h ⇒ `mm:ss`); en Replay **no** está (D5).
- **T4 — documentación**: este plan, `proyectstate.md`; `pnpm docs:check`.

## 7. Invariantes

- El contador **nunca toca `domain/` ni `storage/`**; es puro cálculo sobre `Timeframe.ms`.
- **Sin suscripciones nuevas** al chart (D4): reutiliza los re-render existentes — el mock de
  rangos sigue exponiendo **un** handler.
- **Sin timers fuera del chip**: el único `setInterval` se limpia al desmontar y solo corre con
  velas y `timeframe`.
- Replay/test-forward **sin contador** (D5): nunca muestra reloj de pared sobre datos históricos.
- El chip es **`pointer-events: none`**: no interfiere con dibujo, menú contextual ni zoom.

## 8. Riesgos y trampas

- **Re-render cada1 s** del `CandleChart`: barato (leyenda + overlays; los effects con deps
  estables no re-corren), pero es un render extra continuo — si pesara, mover el texto del chip
  a un ref del DOM (fuera de alcance salvo que se note).
- **Timer throttled en2º plano**: el chip se congela con la pestaña oculta (invisible igual);
  al volver, el siguiente tick lo refresca. No hay forma fiable de avisar sin rAF (también
  pausado) — aceptado (es cosmético).
- **Serie descontada** (sin feed): el contador va al cierre del periodo de **reloj** (D2, como
  TradingView) aunque la última vela mostrada sea vieja — coherencia con el eje de tiempo, no
  con los datos.
- **`priceToCoordinate` fuera de rango** ⇒ `null` ⇒ chip oculto hasta que el precio vuelva a
  verse (D1); sin este guard el chip se colgaría en una `y` inválida.
- **Crypto24/7**: sin sesiones ni fines de semana que congelar el contador (si en el futuro
  hubiera mercados con cierre, D2 contaría igual — fuera de alcance).
- **Ancho del eje** en el mock es70 (fijo): los tests de posición son deterministas; en el
  real varía con el contenido del eje — se lee en cada render (D4).

## 9. Fuera de alcance

- **Replay/test-forward** (D5) y test-forward con cursor de sesión.
- Contador en la **leyenda OHLC** o en el eje de tiempo (si se prefiere otra ubicación).
- Pausa/ocultación del chip según interacción del usuario, sonido de cierre, alerta al cerrar.
- Cambios en `lastPriceLine.ts` (la línea y su etiqueta siguen igual; el chip es adyacente).

## 10. Gates de cierre

```bash
pnpm test && pnpm typecheck && pnpm format:check && pnpm imports:check   # los cuatro en verde
pnpm docs:check                                                            # Mermaid
pnpm build
```

Y `docs/proyectstate.md` reflejando el estado real.

## 11. Mensajes de commit sugeridos (AGENTS.md §Git: solo si el usuario lo pide)

```
feat: show candle close countdown next to the current price label
```

## 12. Notas de implementación (T1…T4, 2026-12-19)

Rondas completadas con TDD; **16 tests nuevos** en verde (1833 en total, 130 ficheros):

| Ronda | Ficheros                          | Tests | Cubre                                                                                                                                              |
| ----- | --------------------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1    | `components/utils/closeCountdown` | +8    | `remainingToClose` (mitad, frontera ⇒ periodo completo, offset de rejilla, normalización) y `formatCloseCountdown` (los tres formatos + negativos) |
| T2    | `organisms/CandleChart.test`      | +6    | Chip visible con posición/color/formato, decrece por tick, ausentes sin timeframe/velas/coordenada, recálculo con `win.range`                      |
| T3    | `pages/App.test`                  | +2    | E2E: la pestaña Gráfico muestra el contador con formato de reloj; Replay no (D5)                                                                   |
| T4    | docs                              | —     | Este plan (estado + notas) y `proyectstate.md`                                                                                                     |

Desviación de diseño: el cableado del `timeframe` pasa por **`MainArea`** (que ya desestructura
`data.timeframe`), no por `App` — un nivel menos de props; §3.4/§5 corregidos. Detalle de T2: el
render inicial no conoce la coordenada (`priceToCoordinate` se mockea tras montar) — el chip
aparece con el **primer tick**, lo cual ejercita a la vez D4.
