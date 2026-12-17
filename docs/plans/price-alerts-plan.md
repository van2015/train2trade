# Plan: alertas de precio (clic derecho → menú contextual → añadir al precio del cursor)

> **Estado: implementado (2026-12-17).** — T1…T7 completados con TDD (ver «Notas de
> implementación» al final).
> **Objetivo:** que el usuario pueda **añadir una alerta de precio con clic derecho sobre el
> chart** (menú contextual → «Añadir alerta al precio del cursor») y que, cuando el precio la
> cruce, la alerta **se dispare**: notificación del navegador + estado visible en la UI.
> **Fuentes:** exploración del código (`chartPointer.ts`, `chartSetup.ts`, `lastPriceLine.ts`,
> `useLiveFeed.ts`, plan `pair-chart-state-plan.md`), `docs/architecture.md` (§2, §12),
> decisiones del usuario (2026-12-17): **notificación + estado en UI** al dispararse, alertas
> **por `par:proveedor`**, evaluación **con cada precio nuevo** (no al abrir la app).
> **Alcance de ficheros:** `src/domain/alerts/` (nuevo), `src/components/utils/alertState.ts`,
> `usePriceAlerts.ts` (hook nuevo), `useMarketData.ts`, `chartPointer.ts`, `CandleChart.tsx`,
> `App.tsx`, `AppSidebar.tsx`, `MainArea/ChartView` (cableado) y tests. **Toca `src/domain/**`**
> → `docs/domain-diagram.md` **obligatorio**; `proyectstate.md` también.

## 1. Contexto — qué hay hoy y qué corta

| Hoy                                                                                                                                                                  | Problema / ausencia                                                                        |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| **No hay ningún `contextmenu` ni uso del botón derecho** en `src/` (grep → 0); el puntero vive en listeners nativos (`pointerdown/move/leave/click`)                 | Hay que añadir el listener y su `preventDefault` (el menú nativo del navegador) desde cero |
| El puntero ya calcula tiempo + px (`pointAt`) y la escala ya convierte y→precio (`GapScale.yToPrice`)                                                                | **El precio bajo el cursor ya está resuelto**: el menú solo tiene que pedirlo              |
| 3 fuentes de precio nuevo: ticks del feed (`useLiveFeed` → `save+reload`), descargas (`fetchMissing`) e importación CSV — todas convergen en `useMarketData.candles` | Un único punto de evaluación posible: el efecto sobre la serie expuesta                    |
| Patrón de persistencia por par ya existente (`ui:pair-state:…`, plan `pair-chart-state`)                                                                             | Las alertas pueden seguir el mismo molde con una clave propia                              |
| `syncLastPriceLine` (línea punteada del último cierre) como precedente de línea de precio en la serie                                                                | Pintar una línea por alerta activa es el mismo patrón                                      |
| Sin sistema de notificaciones (grep `Notification` → 0)                                                                                                              | Hay que pedir permiso y degradar cuando no exista                                          |
| Alertas no existen: nada de entidad, ni estado, ni evaluación                                                                                                        | Entidad nueva + hook + UI                                                                  |

Aclaración: «precio del cursor» es el precio en la **y** del clic derecho (misma conversión que
usa el dibujo). Las sesiones (replay/test-forward/backtest) no se tocan: las alertas **leen**
precios, nunca operan.

## 2. Decisiones

| #   | Decisión              | Elección                                                                                                                                                                                                                                                                                                                        | Origen                       |
| --- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| D1  | Entidad               | **Dominio puro** en `src/domain/alerts/`: `PriceAlert` (id, precio, `status: active \| triggered`, `createdAt`/`triggeredAt`) validado por `PriceAlert.of` → `InvalidPriceAlertError`, y `crossesAlert(prev, next, price)` como función pura. Se testea sin React y entra en el diagrama                                        | Plan                         |
| D2  | Semántica del disparo | **Cruce en cualquier dirección**: dispara si `prev` y `next` están en lados distintos del objetivo o `next` toca el precio exacto (un salto de 100→120 sobre 110 también cuenta). **Una sola vez**: `active → triggered`; una disparada ya no se evalúa. Sin direcciones «solo suba/baja» en v1 — se puede añadir campo después | Plan (marcado para revisión) |
| D3  | Persistencia          | Clave propia **`ui:alert-state:{par}:{proveedor}`** (ej. `ui:alert-state:BTC/USDT:binance`), con `v: 1` y tolerancia (patrón `chartUiStorage`). **No** entra en `PairChartUi`: entidad y ciclo de vida distintos. Al cambiar de par/proveedor se leen las del destino (mismo flujo que el contenido del chart)                  | **Usuario, 2026-12-17**      |
| D4  | Evaluación            | **Con cada precio nuevo**: efecto sobre el **último cierre** de la serie expuesta (cambia con el tick del feed, la descarga o la importación — las 3 fuentes convergen en `useMarketData`). **No se evalúa al montar** ni al cambiar de par: la primera pasada solo fija el precio base (`prev`)                                | **Usuario, 2026-12-17**      |
| D5  | Al dispararse         | **Notificación del navegador** (`Notification`) + **estado en la UI**: la alerta queda `triggered` en su lista (con timestamp) y se marca ahí. Sin permiso o sin API ⇒ **solo UI** (degradación silenciosa, nunca rompe)                                                                                                        | **Usuario, 2026-12-17**      |
| D6  | Menú contextual       | **Solo «Añadir alerta al precio X»** (lo pedido): `contextmenu` sobre el contenedor del chart con `preventDefault`, precio vía `scale.yToPrice(y)`. La gestión (borrar, rearmar, ver disparadas) vive en la **lista del sidebar**, no en el menú                                                                                | **Usuario, 2026-12-17**      |
| D7  | Dónde vive el estado  | Hook **`usePriceAlerts`** llamado desde `useMarketData` (recibe `storage` como opción nueva): alertas y callbacks entran por la **rebanada `MarketDataSlice`** —mismo canal que `drawings`— hasta `CandleChart` y hasta el sidebar. `useMarketData` crece, pero no hay que cablear props paralelas por MainArea/ChartView       | Plan                         |
| D8  | Línea en el chart     | **Una línea de precio por alerta activa** (patrón `syncLastPriceLine`, con su color); las disparadas **no** pintan línea — quedan en la lista. Se retiran al cambiar de par o al borrar                                                                                                                                         | Plan                         |
| D9  | Permiso               | Se pide **en el primer «Añadir alerta»** (no al montar): `Notification.requestPermission()` fire-and-forget. `typeof Notification === 'undefined'` (contexto no seguro, `file://`) ⇒ silencio y solo UI                                                                                                                         | Plan                         |
| D10 | Estado en el sidebar  | **Cuarta sección «Alertas»** del sidebar (`SidebarSectionId` gana `'alerts'`): lista con precio formateado, estado (activa/disparada + hora), **Borrar** y **Rearmar** (vuelve a `active` y re-baselinea)                                                                                                                       | Plan                         |
| D11 | Sesiones/backtest     | **Sin cambios**: las alertas solo leen la serie expuesta; replay/test-forward/backtest no las ven ni las disparan (no hay look-ahead ni operaciones)                                                                                                                                                                            | Plan                         |

## 3. Diseño

### 3.1 Entidad y disparo (D1/D2) — `src/domain/alerts/priceAlert.ts`

```ts
export type AlertStatus = 'active' | 'triggered'

export class PriceAlert {
  readonly id: string            // id estable (secuencia, patrón box/profile)
  readonly price: number         // objetivo; validado: finito > 0
  readonly status: AlertStatus
  readonly createdAt: number     // Unix ms
  readonly triggeredAt: number | null

  static of(price: unknown): PriceAlert            // lanza InvalidPriceAlertError
  triggered(at: number): PriceAlert                // copia disparada (inmutable)
  rearmed(): PriceAlert                            // copia activa de nuevo
  toJSON(): { … } / static from(value: unknown): PriceAlert | null   // tolerante
}

/** true si el precio cruzó el objetivo entre dos valores consecutivos (D2). */
export function crossesAlert(previous: number, next: number, price: number): boolean {
  return (previous - price) * (next - price) <= 0   // lados distintos o toque exacto
}
```

`InvalidPriceAlertError extends DomainError` (`this.name`, patrón del repo).

### 3.2 Persistencia (D3) — `src/components/utils/alertState.ts`

```ts
const PREFIX = 'ui:alert-state:' // ui:alert-state:BTC/USDT:binance
export function alertStateKey(instrument: Instrument, provider: ProviderId): string
export function buildAlertState(alerts: readonly PriceAlert[]): StoredAlertState // { v: 1, alerts }
export function loadAlertState(storage, instrument, provider): StoredAlertState | null
export function saveAlertState(storage, key, state): void
```

Mismo molde de tolerancia que `chartUiStorage` (JSON roto / `v` desconocido ⇒ `null`; una alerta
mala se descarta sin tirar la lista). El guardado es directo (sin debounce): las alertas cambian
muy poco (añadir/borrar/disparar) y el objeto es diminuto.

### 3.3 Hook `usePriceAlerts` (D4/D7) — el corazón

```ts
export interface UsePriceAlertsOptions {
  storage?: Storage | null // ausente ⇒ solo memoria (tests)
  instrument: Instrument
  providerId: ProviderId
  candles: readonly Candle[] // serie expuesta (las 3 fuentes de precio)
  onTriggered: (alert: PriceAlert) => void // → notificación (D5)
}

export function usePriceAlerts(opts): {
  alerts: readonly PriceAlert[]
  addAlert(price: number): void // valida → PriceAlert.of → persiste (pide permiso D9)
  removeAlert(id: string): void
  rearmAlert(id: string): void // vuelve a active + re-baselinea
}
```

```mermaid
flowchart TB
    RC["contextmenu en el contenedor<br/>preventDefault + pointAt(event)"] --> P["scale.yToPrice(y)<br/>precio bajo el cursor"]
    P --> M["Menú: «Añadir alerta al precio X»"]
    M --> A["addAlert(X)<br/>PriceAlert.of valida + permiso (D9)"]
    A --> S["saveAlertState(ui:alert-state:PAR:PROVEEDOR)"]
    S --> L["La lista (sidebar) la muestra como activa"]

    subgraph Evaluación["Efecto sobre el último cierre (D4)"]
        C["candles cambia<br/>(tick feed · descarga · import)"] --> B{"¿primera pasada<br/>o cambio de par?"}
        B -->|sí| BASE["solo fija prev = cierre<br/>(no evalúa, D4)"]
        B -->|no| E["¿alertas active con<br/>crossesAlert(prev, next, price)?"]
        E --> T["triggered (una sola vez)<br/>saveAlertState"]
        T --> N["Notification (D5)<br/>+ marca en la lista"]
        T --> R["línea desaparece (D8)"]
    end
    C --> Evaluación
```

- **Evaluación**: efecto con deps `[candles]` que lee `prev` de un ref y el cierre actual;
  primera pasada/`providerId` cambiado ⇒ solo actualiza `prev`. Dispara **todas** las que crucen
  en esa pasada (una lista nueva por pase, sin `setState` en bucle: el estado `triggered` deja de
  entrar en el filtro).
- **`addAlert`** valida con `PriceAlert.of` (precio inválido ⇒ no-op con error en status, patrón
  de `DataControls`), añade, persiste y, si `Notification.permission === 'default'`, pide permiso.
- **Cambio de par/proveedor**: efecto sobre `[instrument, providerId]` → `loadAlertState` del
  destino y re-baseline (`prev` = último cierre del nuevo par al llegar). Igual que el resto del
  patrón por par.
- **Desmontar/cambio**: el efecto limpia su `alive` (patrón `fetchMissing`).

### 3.4 Notificación (D5/D9) — `src/components/utils/priceNotification.ts`

```ts
/** Pide permiso la primera vez (fire-and-forget); sin API ⇒ no-op. */
export function requestAlertPermission(): void
/** Lanza la notificación si hay permiso; silencio en cualquier fallo. */
export function notifyPriceAlert(alert: PriceAlert, instrument: Instrument): void
```

`new Notification(\`Alerta ${instrument}\`, { body: \`Precio alcanzado ${formatPrice(alert.price)}\` })`—`formatPrice`ya existe en`chartFormat.ts`. Todo envuelto en guards (`typeof Notification`,
`permission === 'granted'`, try/catch): **nunca** un throw hacia el hook.

### 3.5 Menú contextual y línea (D6/D8)

- **`chartPointer.ts`**: nueva opción `onContextMenu?: (point: ChartPointerPoint) => void` —
  listener `contextmenu` con `preventDefault()` **solo** dentro del contenedor (punto no nulo);
  se desvincula en el cleanup (mismo patrón que `click`). El arrastre previo no interesa: el
  botón derecho no inicia `pointerdown` de arrastre (es `button === 0`), así que `pointAt` basta.
- **`CandleChart`**: `onAlertAdd(price)` por props (recibe el precio ya convertido — la escala
  está dentro); al montar, effect que sincroniza **una línea por alerta activa** en la serie de
  velas (mapa `id → IPriceLine`, como `lastPriceLineRef`, retirando las que desaparecen).
- **Cableado**: `MarketDataSlice` gana `alerts`, `onAlertAdd`, `onAlertRemove`, `onAlertRearm` →
  `MainArea → ChartView → CandleChart` (mismo canal que `drawings`) y `AppSidebar → sección
  «Alertas» (lista).

### 3.6 Lista en el sidebar (D10)

`AppSidebar` gana la sección **«Alertas»** (`SidebarSectionId` + `isSidebarSectionId`): por cada
alerta — precio formateado, estado (`● activa` / `✓ disparada 14:32`) y botones **Borrar** /
**Rearmar** (solo si `triggered`). Vacío → `Hint` «Sin alertas. Clic derecho sobre el chart para
añadir una.»

## 4. Interfaces (resumen)

```ts
// src/domain/alerts/priceAlert.ts (nuevo, dominio puro)
export class PriceAlert { static of(price: unknown): PriceAlert; triggered(at): PriceAlert; rearmed(): PriceAlert; toJSON() }
export function crossesAlert(previous: number, next: number, price: number): boolean
export class InvalidPriceAlertError extends DomainError

// src/components/utils/alertState.ts (nuevo)
export function alertStateKey(instrument: Instrument, provider: ProviderId): string
export function loadAlertState(storage, instrument, provider): StoredAlertState | null
export function saveAlertState(storage, key, state): void

// src/components/hooks/usePriceAlerts.ts (nuevo)
export function usePriceAlerts(options): { alerts; addAlert(price); removeAlert(id); rearmAlert(id) }

// src/components/utils/priceNotification.ts (nuevo)
export function requestAlertPermission(): void
export function notifyPriceAlert(alert, instrument): void

// MarketDataSlice (cambia): + alerts, onAlertAdd, onAlertRemove, onAlertRearm
// UseMarketDataOptions (cambia): + alertStorage?: Storage | null
// ChartPointerHandlers (cambia): + onContextMenu?
```

## 5. Mapa de cambios por fichero

| Fichero                                             | Cambio                                                                                                                         |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `src/domain/alerts/priceAlert.ts`                   | **Nuevo**: entidad + `crossesAlert` + `InvalidPriceAlertError` (D1/D2)                                                         |
| `src/components/utils/alertState.ts`                | **Nuevo**: clave `ui:alert-state:…`, build/load/save tolerantes (D3)                                                           |
| `src/components/utils/priceNotification.ts`         | **Nuevo**: permiso + notificación con degradación total (D5/D9)                                                                |
| `src/components/hooks/usePriceAlerts.ts`            | **Nuevo**: estado, persistencia por par, evaluación con baseline (D4/D7)                                                       |
| `src/components/hooks/useMarketData.ts`             | Opción `alertStorage` + llama al hook; rebanada gana `alerts` y callbacks (D7)                                                 |
| `src/components/utils/chartPointer.ts`              | `onContextMenu` con `preventDefault` (D6)                                                                                      |
| `src/components/organisms/CandleChart.tsx`          | `onAlertAdd` (precio desde la escala) + effect de líneas por alerta (D8)                                                       |
| `src/components/templates/{MainArea,ChartView}.tsx` | Cableado de `onAlertAdd` (el resto de props ya viaja en `data`)                                                                |
| `src/components/templates/AppSidebar.tsx`           | Sección «Alertas» + `SidebarSectionId` gana `'alerts'` (D10)                                                                   |
| `src/components/pages/App.tsx`                      | `alertStorage` (usa el `storage` ya resuelto)                                                                                  |
| `docs/domain-diagram.md`                            | **Obligatorio**: paquete `alerts/`, clase `PriceAlert`, error, `crossesAlert`, aristas `alerts → errors` y `storage` (si toca) |
| `docs/proyectstate.md`                              | Cabecera + sección del plan                                                                                                    |

## 6. Rondas TDD

Convención: rojo → verde → `pnpm test && pnpm typecheck && pnpm format:check && pnpm imports:check`.

- **T1 — dominio** (`test/domain/alerts/priceAlert.test.ts`).
  _Rojo:_ `PriceAlert.of` valida (precio finito > 0; 0/negativo/no-numérico ⇒ `InvalidPriceAlertError`
  con `name` correcto); `triggered/rearmed` devuelven copias (inmutabilidad, `status`/`triggeredAt`);
  `crossesAlert`: cruce normal (100→120 sobre 110 ✓), toque exacto (✓), mismo lado (✗), salto
  inverso (120→100 ✓), `prev === next === price` (✓).
- **T2 — persistencia** (`test/components/utils/alertState.test.ts`).
  _Rojo:_ clave `ui:alert-state:BTC/USDT:binance`; roundtrip con2 alertas (activa + disparada);
  JSON roto / `v: 2` / forma ajena ⇒ `null`; una alerta inválida en la lista se descarta sin
  tirar el resto; storage roto ⇒ `null`/no-op.
- **T3 — hook** (`test/components/hooks/usePriceAlerts.test.tsx`).
  _Rojo:_ (a) primera pasada con alertas preexistentes ⇒ **no dispara** (solo baseline, D4);
  (b) segundo precio que cruza ⇒ `triggered` + `onTriggered` + persistencia; (c) una disparada no
  re-dispara en pasadas siguientes; (d) `addAlert` persiste en la clave del par y `removeAlert` la
  borra; (e) cambiar de par ⇒ se leen las del destino y re-baselinea; (f) sin `alertStorage` ⇒
  todo en memoria, sin lanzar; (g) `rearmAlert` vuelve a `active` y dispara de nuevo con el
  siguiente cruce.
- **T4 — notificación** (`test/components/utils/priceNotification.test.ts`).
  _Rojo:* sin `Notification` global ⇒ no-op sin lanzar; `permission: 'default'` ⇒ pide;
  `granted` ⇒ `Notification` constructor llamado con título y cuerpo; `denied` ⇒ no-op; constructor
  que lanza ⇒ no se propaga.
- **T5 — menú y líneas** (`test/components/organisms/CandleChart.test.tsx`, ampliado).
  _Rojo:* `contextmenu` dentro del contenedor ⇒ `preventDefault` + `onAlertAdd` con el precio de
  la escala (mock de `yToPrice`); fuera del contenedor o con `onAlertAdd` ausente ⇒ nada; con dos
  alertas activas ⇒ dos `createPriceLine` y, al quitar una, su `removePriceLine`; una disparada
  no pinta línea.
- **T6 — E2E** (`test/components/pages/App.test.tsx`).
  _Rojo:* clic derecho en el chart → el menú ofrece «Añadir alerta al precio N» → aparece en la
  sección «Alertas» y **sobrevive a recargar** (persistencia por par); simular un precio nuevo
  que cruce (cargar velas vía el provider fake) ⇒ la alerta queda **disparada** con `Notification`
  llamada; cambiar de par ⇒ la lista muestra las del destino; **Rearmar** y **Borrar** funcionan.
- **T7 — documentación**: `domain-diagram.md` (paquete/clases/error/aristas), `proyectstate.md`,
  notas de este plan. `pnpm docs:check`.

## 7. Invariantes

- **Las alertas solo leen**: nada de operaciones ni de tocar sesiones/backtest (D11); sin
  look-ahead — se evalúan solo con precios ya recibidos.
- **Una alerta dispara una sola vez** (`active → triggered`); rearmar es explícito del usuario.
- **Nada de la alerta puede lanzar hacia la UI**: notificación, permiso y persistencia degradan
  en silencio (D5/D9, patrón «ninguna lectura ni escritura lanza» del plan de persistencia).
- **Alertas por `par:proveedor`**: al cambiar, la lista es la del destino; nunca se evalúa el
  par anterior con los precios del nuevo (mismo invariante anti-mezcla).
- **El baseline no evalúa**: primera pasada y cambio de par solo fijan `prev` (D4).
- Sin API keys, sin backend, sin dependencias nuevas.

## 8. Riesgos y trampas

- **`contextmenu` y lightweight-charts**: la librería no usa el botón derecho (no hay su propio
  handler), pero el `preventDefault` debe ir en el listener del contenedor **antes** de que el
  menú nativo aparezca; en táctil no hay clic derecho (el menú queda inalcanzable en móvil —
  fuera de alcance, la app es de escritorio).
- **Re-disparo / bucles**: el filtro por `status === 'active'` más las deps del efecto (último
  cierre) lo cubren; T3(f) lo fija. Cuidado con setear estado en el mismo efecto que depende de
  él (patrón ya conocido: el estado `triggered` sale del filtro).
- **Precio del cursor fuera de datos**: `yToPrice` devuelve `null` fuera del rango de precios
  (GapScale) ⇒ el menú no se ofrece (no hay precio) — comportamiento a decidir en T5: sin precio,
  no hay menú.
- **Notificación bloqueada por el navegador** (permiso denegado de origen): degradación a solo UI
  (D5); el estado en la lista es la fuente primaria, la notificación es complemento.
- **Vela en curso vs cierre**: se evalúa el último valor de la serie (incluida la barra viva del
  feed) — es «el precio más reciente», coherente con «con cada precio nuevo»; anotado para que no
  se confunda con «cierre de vela cerrada».
- **`localStorage` cuota**: las alertas son pocas y diminutas; misma nota de residuo que en
  planes anteriores (sin poda).

## 9. Fuera de alcance

- **Dirección de la alerta** («solo cuando suba»/«solo cuando baje»): v1 es cruce libre (D2); el
  campo es un añadido futuro.
- **Sonido, email, push, alertas en segundo plano con la app cerrada** (sin backend no hay
  disparador externo), alertas globales (no por par), alertas por timeframe.
- **Alertas dentro de replay/test-forward/backtest** y cualquier acción automática (D11).
- **Alertas al abrir la app** (decisión del usuario: D4 la excluye) y **menú contextual con más
  opciones** (borrar desde el menú — la gestión es de la lista, D6).
- Táctil/móvil y `file://` sin `Notification` (solo degradación D9).

## 10. Gates de cierre

```bash
pnpm test && pnpm typecheck && pnpm format:check && pnpm imports:check   # los cuatro en verde
pnpm docs:check                                                            # Mermaid
pnpm build
```

Y `docs/domain-diagram.md` + `docs/proyectstate.md` reflejando el estado real (§5).

## 11. Mensajes de commit sugeridos (AGENTS.md §Git: solo si el usuario lo pide)

```
feat: add price alert entity with crossing logic
feat: add price alerts hook with per-pair persistence
feat: add context menu to add price alerts from the chart
feat: notify and list price alerts in the sidebar
docs: record price alerts plan
```

## Notas de implementación (2026-12-17)

T1–T7 completados. Tests: **+42 netos** (1795 total): dominio (12), `alertState` (7),
`priceNotification` (7), `usePriceAlerts` (7), `CandleChart` (+5) y `App` (+4 E2E). Diferencias
respecto a los contratos propuestos:

- **`PriceAlert.from` endurecido**: una `triggered` sin `triggeredAt` (estado inconsistente) se
  **descarta**; una `active` que traiga `triggeredAt` se **normaliza** a `null` sin tirar la
  alerta. El plan hablaba solo de «forma ajena ⇒ null».
- **Guard de «precio nuevo» en el hook**: además del baseline (`prev === null`), **no se evalúa
  si `prev === last.close`** — descubierto en T3: sin él, el re-run del effect tras cargar las
  alertas (mismo cierre, sin movimiento) habría disparado una alerta situada exactamente en el
  precio actual. `crossesAlert` sigue tratando `prev === next === price` como cruce (es su
  semántica pura); el guard vive en el hook.
- **`rearmAlert` NO re-baselinea** (D10 lo preveía): el baseline continuo ya da la semántica
  correcta — si el precio volvió a cruzar mientras la alerta estaba `triggered`, al rearmar el
  siguiente evento evaluable es el siguiente movimiento real; poner `prev = null` solo perdería
  un tick de evaluación.
- **`onContextMenu` se registra condicionalmente en el montaje** de `CandleChart` (si
  `onAlertAdd` no está cableado, no se toca el `preventDefault` y se conserva el menú nativo):
  el cableado de App es fijo, así que una condición en el effect de montaje basta — sin check
  por render.
- **`alertStorage` es una opción más de `useMarketData`** (D7): el hook se llama ahí mismo y la
  rebanada expone `alerts` + callbacks; `App` solo pasa el `storage` ya resuelto.
- **`CHART_COLORS.alert`** (`#ffeb3b`) añadido a la paleta única del chart para la línea.
- **Detalle de test**: el `contextmenu` hay que dispararlo con `fireEvent` (no `dispatchEvent`
  crudo) — fuera de `act`, React no pinta el menú y la aserción del DOM falla aunque el handler
  haya corrido.
- **`sidebarState`/`SIDEBAR_SECTION_IDS`** gana `'alerts'`: una sección guardada con otro id de
  versión futura cae al default (`datos`), como ya hacía `isSidebarSectionId`.
