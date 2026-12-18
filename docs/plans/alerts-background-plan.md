# Plan: alertas en segundo plano — el feed no depende de la visibilidad

> **Estado: implementado (2026-12-18).** — T1…T5 completados con TDD (ver «Notas de
> implementación» al final).
> **Objetivo:** que, **con alertas activas**, los precios sigan llegando y las alertas se
> evalúen **aunque la pestaña esté oculta o el foco esté en otra aplicación**, notificando cuando
> el precio toque el nivel — y que, al volver a la app, la serie quede sincronizada.
> **Problema reportado (2026-12-18):** «una vez activadas las alertas y cambio de pestaña en el
> navegador o el foco está en otra aplicación, el precio no se actualiza y las alertas no se
> ejecutan hasta que vuelvo».
> **Fuentes:** [`plans/price-alerts-plan.md`](./price-alerts-plan.md) (D4 evaluación, D5
> notificación), [`plans/live-feed-plan.md`](./live-feed-plan.md) (D5 «solo pestaña Gráfico
> visible» — la causa), exploración del código.
> **Decisiones del usuario (2026-12-18):** el feed en2º plano **solo mientras haya alertas
> activas**; **re-sincronizar la ventana al volver** de estar oculto.
> **Alcance de ficheros:** `src/components/hooks/{useLiveFeed,usePriceAlerts,useMarketData}.ts`,
> `src/components/pages/App.tsx` y sus tests. **No** toca `src/domain/**` ni `src/storage/**` →
> `docs/domain-diagram.md` **no** cambia; `proyectstate.md` sí.

## 1. Contexto — las dos causas raíz

| Hoy                                                                                                                                                                                    | Qué corta                                                                                                                                               |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`App.tsx:131`** — `liveEnabled = nav.view === 'chart' && pageVisible`: al ocultar la pestaña, `pageVisible=false` y `useLiveFeed` **cancela la suscripción** (D5 del plan live-feed) | Sin socket ⇒ **no llegan precios** en2º plano: es la causa directa del síntoma reportado                                                                |
| Las alertas se evalúan en un **effect sobre `candles`** (llegan vía `save + reload` del coalescer `setTimeout(1000)`)                                                                  | En2º plano Chrome **throtlea los timers** (1/min tras ~5 min) y puede **congelar** la pestaña (timers descartados) ⇒ evaluaciones tardías o **paradas** |
| Los **eventos de red (mensajes WS) no se throttlean**: el handler corre aunque la pestaña esté oculta                                                                                  | Hay un camino de evaluación fiable que hoy no se usa: **el mensaje mismo**, antes del coalescer                                                         |
| `usePriceAlerts` ya tiene `prevPriceRef` + la lógica de disparo **dentro del effect**                                                                                                  | La lógica es reutilizable si se extrae a una función imperativa (`onPrice`) compartida por ambas vías                                                   |
| Al volver de oculto, **nada re-sincroniza la ventana** (el auto-fetch solo dispara con cambio de pestaña/rango)                                                                        | Si el navegador congeló el WS, la serie queda con un **hueco** hasta el próximo pan/zoom manual                                                         |

Aclaración: congelación aparte, los mensajes WS **sí** llegan en pestañas ocultas (los eventos de
red ejecutan su handler; solo los timers se retrasan) — por eso el arreglo es puerta + camino de
evaluación, no un backend ni un service worker.

## 2. Decisiones

| #   | Decisión                 | Elección                                                                                                                                                                                                                                                                    | Origen                  |
| --- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| D1  | Cuándo vive el socket    | `enabled = liveEnabled **\|\| hay alertas activas**`: con alertas, el feed corre **en cualquier pestaña y con la app oculta** (lo pide el usuario); **sin alertas el comportamiento es idéntico al actual** (solo pestaña Gráfico + visible, D5 del plan live-feed intacto) | **Usuario, 2026-12-18** |
| D2  | Dónde se evalúa el cruce | **En el mensaje del stream**, antes del coalescer: `useLiveFeed` gana un seam `onTick` → `usePriceAlerts.onPrice`, que comparte `prevPriceRef` y la lógica de disparo con el effect de la serie. Los eventos de red no se throttlean ⇒ latencia ~1 s (cadencia del kline)   | Plan                    |
| D3  | Volver a la app          | Al pasar **oculto → visible** con el feed activo: `reload()` de la ventana activa (reescribe + rellena huecos con el planificador existente — **0 llamadas de red si no falta nada**)                                                                                       | **Usuario, 2026-12-18** |
| D4  | Coste en2º plano         | El coalescer se **estira a 10 s mientras `document.hidden`** (1 s a la vista): menos escrituras de la serie en background — **las alertas no dependen del timer** (D2), solo el gráfico se retrasa ≤10 s mientras está oculto                                               | Plan                    |
| D5  | Semántica de alertas     | **Sin cambios**: baseline en la primera pasada y al cambiar de par, cruce por cierres, una sola vez (`active → triggered`), rearm explícito, degradación silenciosa — todo del plan `price-alerts-plan.md`                                                                  | Plan                    |
| D6  | Múltiples pestañas       | Fuera de alcance: cada pestaña con sus alertas abriría su propio socket y notificaría dos veces (follow-up: `BroadcastChannel` para coordinar). Se anota como riesgo conocido                                                                                               | Plan                    |

## 3. Diseño

### 3.1 Flujo nuevo (D1/D2/D3)

```mermaid
flowchart TB
    subgraph Fuente["Fuente de precios (sin cambios de contrato)"]
        WS["WebSocket kline<br/>1 msg/s"]
    end
    WS --> M{"¿página oculta?<br/>(D4)"}
    M -->|"no"| C["coalescer 1 s"]
    M -->|"sí"| C2["coalescer 10 s"]
    C --> S["repository.save + reload<br/>→ serie → gráfico"]
    C2 --> S
    WS -->|"onTick (siempre, antes del coalescer)"| P["usePriceAlerts.onPrice<br/>prevPriceRef + crossesAlert (D2)"]
    P -->|"¿cruza?"| N["triggered + persistir<br/>+ Notification (D5)"]
    S --> E["effect sobre candles<br/>(imports, descargas, baseline)"]
    E -.->|"misma función evaluate"| P

    V["visibilitychange → visible<br/>con feed activo (D3)"] --> R["windowForView(...).reload()<br/>→ rellena huecos (0 red si no falta)"]
```

### 3.2 `useLiveFeed` (D1/D2/D4)

```ts
export interface LiveFeedOptions {
  // …los actuales (enabled, provider, instrument, timeframe, repository, reload, onError)
  /** Mensaje crudo del stream **antes** del coalescer (D2): evaluación inmediata de alertas. */
  onTick?: (candle: Candle) => void
}
```

- `onTick` vive en un ref (patrón de `onError`): su identidad de render no re-suscribe el socket.
- En `onUpdate`, tras el guard de `alive`: `onTickRef.current?.(candle)` y **después** el
  coalescer (pendiente + timer).
- **Coalescer D4**: el delay del `setTimeout` se calcula al agendar —
  `document.hidden ? HIDDEN_COALESCE_MS (10_000) : COALESCE_MS (1_000)`.

### 3.3 `usePriceAlerts` (D2)

Extraer la lógica del effect a una **función `evaluate(next: number)`** del cuerpo del hook
(lee `alerts`/`instrument`/`providerId` del closure del render actual — correcto en ambos
caminos: el effect la captura del render en que corre y `onPrice` se sirve de un ref con la
última):

```ts
function evaluate(next: number): void {
  const prev = prevPriceRef.current
  prevPriceRef.current = next
  if (prev === null || prev === next) return // baseline / sin precio nuevo (D4/D5)
  const crossed = alerts.filter((a) => a.status === 'active' && crossesAlert(prev, next, a.price))
  if (crossed.length === 0) return
  // … setAlerts(triggered) + persist + onTriggered (ya existente)
}

/** Para el feed: cada mensaje del stream (D2). */
const onPrice = (price: number): void => evaluate(price)
```

- El effect pasa a depender **solo de `[candles]`** (evalúa el último cierre al llegar datos:
  importaciones, descargas y baseline); `onPrice` expuesto en el retorno.
- **Sin doble disparo**: las dos vías comparten `prevPriceRef` — tras un tick, el effect ve
  `prev === next` y no re-evalúa; el filtro `status === 'active'` cubre el resto.

### 3.4 Cableado en `useMarketData` (D1)

Reordenar: `usePriceAlerts` **antes** de `useLiveFeed` (ambos ya van después de `candles`):

```ts
const priceAlerts = usePriceAlerts({ storage: alertStorage, instrument, providerId: provider.id, candles, onTriggered: … })
useLiveFeed({
  enabled: liveEnabled || priceAlerts.alerts.some((a) => a.status === 'active'),  // D1
  …,
  onTick: (candle) => priceAlerts.onPrice(candle.close),                          // D2
})
```

- Añadir alerta ⇒ `enabled` pasa a `true` ⇒ suscripción **aunque la pestaña esté oculta**;
  disparar/última activa ⇒ `false` ⇒ se corta (si no hay otras condiciones).
- Cambios de `enabled` re-suscriben (mecanismo ya existente del effect).

### 3.5 Re-sincronización al volver (D3) — en `App`

```ts
const feedActiveRef = useRef(false)
feedActiveRef.current = liveEnabled || data.alerts.some((a) => a.status === 'active')
const windowsRef = useRef(windows)
windowsRef.current = windows
const viewRef = useRef(nav.view)
viewRef.current = nav.view

// El effect solo corre cuando `pageVisible` CAMBIA: llegar con `true` es una
// transición oculto → visible.
useEffect(() => {
  if (!pageVisible || !feedActiveRef.current) return
  void windowForView(viewRef.current, windowsRef.current).reload()
}, [pageVisible])
```

`reload()` = relee el repositorio + `ensureData` (planificador de huecos): si no falta nada,
**0 llamadas de red** (invariante ya fijado en `providerCalls.test`); si el navegador cortó el
WS durante la congelación, el hueco se rellena.

## 4. Interfaces (resumen)

```ts
// useLiveFeed.ts (cambia): + onTick?: (candle: Candle) => void; delay del coalescer según document.hidden
// usePriceAlerts.ts (cambia): + onPrice(price: number): void  (evaluate compartido con el effect)
// useMarketData.ts (cambia): orden de hooks + enabled combinado + cableado onTick
// App.tsx (cambia): effect de pageVisible → reload() de la ventana activa (refs estables)
```

## 5. Mapa de cambios por fichero

| Fichero                                  | Cambio                                                                                                          |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `src/components/hooks/useLiveFeed.ts`    | Seam `onTick` (ref) invocado antes del coalescer + delay 10 s con `document.hidden` (D2/D4)                     |
| `src/components/hooks/usePriceAlerts.ts` | `evaluate(next)` extraído del effect + `onPrice` expuesto (D2)                                                  |
| `src/components/hooks/useMarketData.ts`  | `usePriceAlerts` antes de `useLiveFeed`; `enabled` con alertas activas; cablea `onTick` (D1/D2)                 |
| `src/components/pages/App.tsx`           | Effect `pageVisible` → `windowForView(...).reload()` con refs estables (D3)                                     |
| Tests de los cuatro ficheros             | Ver §6                                                                                                          |
| `docs/plans/live-feed-plan.md`           | Nota en D5: extendido para alertas por este plan (el socket ya no depende de la visibilidad cuando hay alertas) |
| `docs/proyectstate.md`                   | Cabecera + sección de este plan                                                                                 |

## 6. Rondas TDD

Convención: rojo → verde → `pnpm test && pnpm typecheck && pnpm format:check && pnpm imports:check`.

- **T1 — seam y coalescer** (`test/components/hooks/useLiveFeed.test.tsx`).
  _Rojo:_ (a) `onTick` se invoca con la vela **en el mensaje** (sincrónico, antes de que corra el
  timer del coalescer); (b) no se invoca tras `enabled=false`/desmonte (guard `alive`); (c) con
  `document.hidden` el guardado se agenda a 10 s y a1 s con la página visible (fake timers +
  `defineProperty` de `visibilityState`).
- **T2 — `onPrice` comparte la lógica** (`test/components/hooks/usePriceAlerts.test.tsx`).
  _Rojo:_ (a) `onPrice` con baseline fijo dispara igual que el effect (cruce y persistencia);
  (b) **sin doble disparo**: tras `onPrice(105)`, el effect con el mismo cierre no vuelve a
  notificar (`prev === next`); (c) una `triggered` no re-dispara por ninguna de las dos vías;
  (d) el baseline del effect sigue sin evaluar en el arranque (D4/D5 intactos).
- **T3 — cableado en `useMarketData`** (`useMarketData.test.tsx`).
  _Rojo:* (a) `liveEnabled=false` + una alerta activa ⇒ **1 suscripción** al `streamCandles`
  del provider fake; (b) sin alertas ⇒ 0 (comportamiento actual intacto); (c) todas
  `triggered`/borradas ⇒ se cancela; (d) un mensaje del stream llega a `onPrice` (el fake
  registra el `onTick`).
- **T4 — E2E del síntoma reportado** (`App.test.tsx`).
  _Rojo:* (a) crear alerta → **ocultar el documento** (`defineProperty('visibilityState','hidden')`
  - `dispatchEvent(visibilitychange)`) → el fake del stream emite un precio que cruza ⇒
    **`Notification` llamada + `alert-triggered` en la lista**; (b) sin alertas, oculto ⇒
    **0 suscripciones**; (c) al volver a `visible` con feed activo ⇒ se llama `reload` de la
    ventana (el espía del repository/getCandles cuenta; **0 peticiones** si no falta nada);
    (d) con alertas activas, oculto ⇒ el coalescer guarda con retardo 10 s (fake timers).
- **T5 — documentación**: `live-feed-plan.md` (nota D5), `proyectstate.md`, notas de este plan.
  `pnpm docs:check`.

## 7. Invariantes

- **Con alertas activas, los precios llegan siempre** (cualquier pestaña, app oculta) y la
  evaluación **no depende de timers** — solo del mensaje del stream (D1/D2).
- **Sin alertas, nada cambia**: el feed se comporta exactamente como hoy (D5 del plan live-feed
  sigue válido para ese caso).
- **Sin doble disparo**: las dos vías de evaluación comparten `prevPriceRef` y el filtro
  `status === 'active'`.
- **Al volver: sin huecos y sin red de más** — `reload()` rellena con el planificador; 0
  llamadas si la serie está completa (invariante existente).
- **Toda la semántica del plan `price-alerts` se conserva** (baseline, una sola vez,
  degradación silenciosa, alertas por `par:proveedor`).
- Sin backend, sin service worker, sin dependencias nuevas; `domain/` y `storage/` intactos.

## 8. Riesgos y trampas

- **Congelación total de la pestaña** (Chrome ~5 min): mientras dure, **no corre JS** — ni
  mensajes ni notificaciones; el toque ocurrido durante la congelación se pierde. D3 recupera la
  **serie** al volver, no la notificación (sin backend no hay push — fuera de alcance).
- **Coste con alertas en2º plano**: ~1 msg/s + ≤1 escritura/10 s (D4) + renders de React. El
  gráfico (si está montado) repinta a10 s — irrelevante con la pestaña oculta; aceptado.
- **Throttling residual**: si el navegador retrasa los mensajes (no es su comportamiento
  habitual), la latencia de la alerta crece — la defensa es que la evaluación vive en el
  evento, no en el timer.
- **Múltiples pestañas de la app** (D6): dos sockets y doble notificación del mismo cruce —
  sin coordinación (follow-up `BroadcastChannel`).
- **`document.hidden` en jsdom**: los tests lo mockean con `Object.defineProperty` + evento
  `visibilitychange`; si el efecto leyera el valor en el momento equivocado, el T4 lo pillaría.
- **`reload()` en la ventana activa puede solaparse** con un auto-fetch en vuelo: el dedupe
  `inFlight` de `fetchMissing` ya cubre esa carrera (patrón existente).

## 9. Fuera de alcance

- **Service worker / Web Push / notificaciones con la app cerrada**: exige backend o SW con
  estado — fuera del diseño sin backend (§1).
- **Coordinación entre pestañas** (D6) y **sonidos del SO**.
- **Evaluación con `high`/`low` del kline** para toques que el cierre no refleja: descartado —
  el `high` de una vela en curso incluye movimientos **anteriores al `prev`** y dispararía
  falsos positivos (no distingue «tocó después de mi último precio»).
- **Polling REST como alternativa al WS** (los timers se throttlean igual: peor, no mejor).
- Cualquier cambio de `domain/` o `storage/` (ninguno previsto).

## 10. Gates de cierre

```bash
pnpm test && pnpm typecheck && pnpm format:check && pnpm imports:check   # los cuatro en verde
pnpm docs:check                                                            # Mermaid
pnpm build
```

Y `docs/proyectstate.md` reflejando el estado real (§5).

## 11. Mensajes de commit sugeridos (AGENTS.md §Git: solo si el usuario lo pide)

```
feat: evaluate price alerts on stream ticks
feat: keep market data feed alive while alerts are active
feat: resync chart window when the page becomes visible
docs: record background alerts plan
```

## 12. Notas de implementación (T1…T5, 2026-12-18)

Rondas completadas con TDD; **15 tests nuevos** en verde:

| Ronda | Fichero                   | Tests | Cubre                                                                                                                    |
| ----- | ------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------ |
| T1    | `useLiveFeed.test.tsx`    | +4    | `onTick` sincrónico antes del coalescer, guard `alive`, delay 10 s oculto / 1 s visible                                  |
| T2    | `usePriceAlerts.test.tsx` | +3    | `onPrice` dispara igual que el effect, sin doble disparo, triggered no re-dispara                                        |
| T3    | `useMarketData.test.tsx`  | +4    | suscripción con alerta activa y `liveEnabled=false`, sin alertas ⇒ 0, al borrar ⇒ cancela, mensaje ⇒ `onPrice`           |
| T4    | `App.test.tsx`            | +4    | oculto + alerta ⇒ notificación desde el mensaje; sin alertas ⇒ feed cancelado; volver ⇒ `reload` sin red; coalescer 10 s |

Desviaciones menores respecto al diseño: ninguna de fondo — `evaluate` vive en el cuerpo del hook
(como estaba previsto) y el effect pasó a depender solo de `[candles]`; el test D3 observa el
`reload` con un espía sobre `repository.find` (el método de lectura real) y aserción de 0 `fetch`.
