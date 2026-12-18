# Plan: API key de usuario y actualización en vivo del chart (WebSocket kline)

> **Estado: implementado (2026-12-17).** — T1…T7 completados con TDD (ver «Notas de
> implementación» al final).
> **Objetivo:** que el usuario pueda **añadir su propia API key** por proveedor y que, al usar un
> proveedor, el chart se **actualice en vivo** — por WebSocket, a la **unidad mínima que ofrece el
> exchange** (canal kline: la vela en curso se actualiza a ~1 Hz — «por ticks» en el sentido de
> _tick del stream_, no por trade; ver D1).
> **Fuentes:** [`docs/traditional-providers.md`](../traditional-providers.md) (§2: Binance/Bybit
> públicos, sin key, con WS), [`docs/providers.md`](../providers.md) (§2A), plan
> [`multi-provider-plan.md`](./multi-provider-plan.md) (infraestructura multi-proveedor ya
> implementada), `docs/architecture.md` (§1 sin backend, §2 Market Data, §2.3 anti-futuro),
> exploración del código.
> **Decisiones cerradas con el usuario (2026-12-17):** **WebSocket kline** como flujo; la key se
> aplica **según lo que el proveedor pida** (Binance/Bybit actualizan sin key — sus datos y su WS
> son públicos); alcance **solo Binance/Bybit** (el resto queda para la siguiente fase, la infra
> es genérica).
> **Alcance de ficheros:** `src/api/**` (contrato + WS común + registry + dos proveedores),
> `src/storage/providerKeys.ts`, UI (`App`, `DataControls`, `AppSidebar`, `useMarketData`, hook
> nuevo) y documentación (`domain-diagram.md` por `storage/`, `proyectstate.md`).

## 1. Contexto — qué hay hoy y qué corta

| Hoy                                                                                                                                                         | Problema / ausencia                                                                                                                                 |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cero tiempo real en `src/` (grep `WebSocket\|setInterval\|ticker` → 0): el chart solo se actualiza al pan/zoom/pestaña/descarga (`fetchMissing` → `reload`) | La última vela es estática hasta la próxima interacción; el «precio actual» (línea punteada) es el cierre de una vela descargada, no un precio vivo |
| Sin gestión de API keys (grep `apiKey\|token` → 0); sin backend (§1)                                                                                        | No hay dónde guardar una key ni por qué pasarla: los proveedores actuales no la usan                                                                |
| Registro de proveedores (`Record<ProviderId, MarketDataProvider>` en `main.tsx`) + `forProvider` + catálogo con TTL                                         | La infraestructura multi-proveedor ya está; falta la **capacidad de streaming** y las **keys**                                                      |
| `MarketDataProvider` = `id` + `pageSize` + `getCandles` + `listInstruments`                                                                                 | Sin punto de entrada para suscripciones; un proveedor sin WS no tiene por qué tenerlo                                                               |
| `CandleChart` repinta con `setData` ante cada cambio de `candles` (`[candles]` effect)                                                                      | Cualquier tick que llegue por el camino normal (repo → reload → window → chart) se pinta solo; hay que decidir **por dónde** entra el tick (D4)     |
| Sesiones (replay/test-forward) cortan la serie por cursor (`exposedCandles`) y `freshRange` recorta `to` al cursor (§2.3)                                   | Guard **ya existente**: la vela en curso (más allá del cursor) no les llega — hay que preservarlo y fijarlo con test (D9)                           |

Aclaración de alcance: «tick» aquí es el **mensaje del stream kline** del timeframe activo (~1 Hz
en Binance y Bybit), no cada trade (`aggTrades`) — este plan no agrega trades (fuera de alcance,
§9).

## 2. Decisiones

| #   | Decisión                | Elección                                                                                                                                                                                                                                                                                                                                                             | Origen                  |
| --- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| D1  | Flujo en vivo           | **WebSocket kline del timeframe activo**: actualiza la vela en curso (OHLCV + volumen) a ~1 Hz, sin consumir cuota REST; al cambiar de par/timeframe/pestaña se **re-suscribe**. `aggTrades` (ticks por trade) queda fuera — ver §9                                                                                                                                  | **Usuario, 2026-12-17** |
| D2  | Cuándo se activa        | **Según lo que el proveedor pida**: Binance/Bybit emiten en vivo **sin key** (datos y WS públicos); la key solo es obligatoria si el proveedor la requiere (futuro: Twelve Data…). La UI muestra el campo de key siempre, marcado como opcional hoy                                                                                                                  | **Usuario, 2026-12-17** |
| D3  | Alcance de proveedores  | **Solo Binance/Bybit** cableados; el registro pasa a fábricas para inyectar keys y la infra (contrato, UI, hook) es genérica — añadir un proveedor con key es la siguiente fase                                                                                                                                                                                      | **Usuario, 2026-12-17** |
| D4  | Por dónde entra el tick | **El camino uniforme existente**: `repository.save` (upsert de la vela en curso) + `reload()` → serie global → ventana → chart. **Sin overlay en memoria**: una sola fuente de verdad y se reutilizan todos los guards (anti-futuro, cropLines, repintado)                                                                                                           | Plan                    |
| D5  | Cuándo emite el feed    | Solo con la **pestaña Gráfico activa** y la **página visible** (Page Visibility API); al ocultar se cancela la suscripción. Una pestaña replay/test-forward nunca suscribe (D9). **Ampliado (2026-12-18)** por [`alerts-background-plan.md`](./alerts-background-plan.md) (D1): con **alertas activas** el feed corre también con la página oculta o en otra pestaña | Plan / usuario          |
| D6  | Contrato                | `streamCandles?` **opcional** en `MarketDataProvider` (devuelve la función de cancelación) + `onError?`. Los fakes y proveedores sin WS **no cambian**; ausente ⇒ sin en vivo, en silencio                                                                                                                                                                           | Plan                    |
| D7  | Registro con fábricas   | `src/api/providerRegistry.ts`: `PROVIDER_REGISTRY: Record<ProviderId, ProviderEntry>` con `label`, `requiresApiKey` y `create({ apiKey? })`. `App` recibe `createProviders(keys)` y construye las instancias con `useMemo` — cambiar la key reconstruye                                                                                                              | Plan                    |
| D8  | Persistencia de keys    | Blob JSON en `ui:provider-keys` (patrón `providerChoice`): `{ binance: "…" }`. Campo **enmascarado** (`type="password"`) en Datos junto al selector de proveedor; guardar/clear notifica al padre. Sin conexión con la red salvo que el proveedor la use                                                                                                             | Plan                    |
| D9  | Sesiones y backtest     | Replay/test-forward **no se suscriben**; su guard existente (corte por cursor en `exposedCandles` + `freshRange`) mantiene la vela en curso fuera de las sesiones. Backtest trabaja sobre el snapshot del array — inmutable durante la ejecución                                                                                                                     | Plan                    |
| D10 | Flojo de mensajes       | **Coalescer a ≤ 1 actualización/s** (trailing): cada lote se convierte en **un** `save + reload`. Protege localStorage (reescribe la serie entera por save) independientemente de lo que emita el exchange                                                                                                                                                           | Plan                    |
| D11 | Reconexión              | **Backoff exponencial propio del adapter** (1 s → tope 30 s), cancelable por `unsubscribe`; sin canal de errores al usuario salvo `onError` (opcional) para fallos que corten la suscripción                                                                                                                                                                         | Plan                    |
| D12 | Seguridad de las keys   | En `localStorage` (sin backend por diseño, §1): cualquier XSS las lee. Se documenta como límite conocido — mismo riesgo que el resto del estado; **no** se envían a ningún sitio salvo al proveedor que las requiera                                                                                                                                                 | Plan                    |

## 3. Diseño

### 3.1 Contrato y transporte (D6/D7)

```ts
// src/api/webSocket.ts (nuevo) — análogo a `FetchLike` en http.ts
export interface WebSocketLike {
  onmessage: ((event: { data: string }) => void) | null
  onerror: ((event: unknown) => void) | null
  onclose: (() => void) | null
  close(): void
}
export type WebSocketFactory = (url: string) => WebSocketLike

// src/api/marketDataProvider.ts (cambia) — dos miembros opcionales
export interface MarketDataProvider {
  readonly id: ProviderId
  readonly pageSize: number
  getCandles(instrument, timeframe, range?): Promise<readonly Candle[]>
  listInstruments(): Promise<readonly Instrument[]>
  /** Suscripción en vivo de la vela en curso; devuelve la cancelación. */
  streamCandles?(
    instrument: Instrument,
    timeframe: Timeframe,
    onUpdate: (candle: Candle) => void,
    onError?: (error: MarketDataError) => void,
  ): () => void
}

// src/api/providerRegistry.ts (nuevo) — probable sin tocar React
export interface ProviderEntry {
  label: string
  /** true ⇒ la UI exige key para usarlo (hoy: false en ambos). */
  requiresApiKey: boolean
  create(options?: { apiKey?: string }): MarketDataProvider
}
export const PROVIDER_REGISTRY: Record<ProviderId, ProviderEntry>
```

`main.tsx` pasa `createProviders={createProviders}` (la función del registry) a `App`; `App`
guarda las keys (`loadProviderKeys`/`saveProviderKeys`) y memoiza
`providers = useMemo(() => createProviders(keys), [keys])`. Cambiar una key ⇒ instancias nuevas
⇒ el feed se re-suscribe solo (su efecto depende de `provider`).

### 3.2 El feed en vivo (D4/D5/D10/D11)

```mermaid
flowchart TB
    E["Evento: montaje, cambio de par/timeframe/pestaña, key, almacén"] --> G{"¿Pestaña Gráfico activa<br/>y página visible? (D5)"}
    G -->|no| U["unsubscribe (si había)"]
    G -->|sí| S{"¿provider.streamCandles existe?"}
    S -->|no| N["sin feed (silencioso)"]
    S -->|sí| W["streamCandles(par, timeframe)<br/>WS kline ~1 Hz (D1)"]
    W --> CO["coalescer ≤ 1 msg/s (D10)"]
    CO --> R["repository.save (upsert vela en curso)<br/>+ reload() — camino actual (D4)"]
    R --> CH["serie global → ventana → chart<br/>setData + lastPriceLine"]
    W -.->|"corte / red"| B["backoff 1 s → 30 s y re-suscribe (D11)"]
    W -.->|"onError"| ST["status de error en el sidebar"]
```

- **`src/components/hooks/useLiveFeed.ts` (nuevo)**: recibe
  `{ enabled, provider, instrument, timeframe, repository, reload, onStatus }`. Efecto con
  disparador `[enabled, provider, instrument, timeframe, repository]` → si `enabled` y
  `streamCandles` existe, suscribe; `onUpdate` entra en el coalescer (1 s trailing) y ejecuta
  `repository.save(instrument, timeframe, [candle])` + `reload()`. Limpieza: cancela
  suscripción y el temporizador. Los WS son de **un solo canal por suscripción** (Binance: URL
  `…/ws/{symbol}@kline_{interval}`; Bybit: `connect` + `{"op":"subscribe","args":["kline.{interval}.{symbol}"]}`).
- **`enabled`** lo calcula `App`: `nav.view === 'chart' && document.visibilityState === 'visible'`
  (con listener de `visibilitychange`). Las sesiones no lo activan (D9).
- **`useMarketData`** gana la opción `liveEnabled` y llama a `useLiveFeed` con su `repository`,
  `provider`, `instrument`, `timeframe` y `reload` — el mismo sitio donde ya vive el resto del
  pipeline de datos.

### 3.3 Adaptadores de stream (D11)

| Proveedor | Conexión                                                                                                      | Mensaje → `Candle`                                                                                                                 |
| --------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Binance   | `wss://stream.binance.com:9443/ws/{symbol}@kline_{interval}` (intervalos = códigos `Timeframe`, ya coinciden) | `{"e":"kline","k":{t,o,h,l,c,v,…}}` → `Candle.from`; un `kline` por mensaje (la vela en curso)                                     |
| Bybit     | `wss://stream.bybit.com/v5/public/spot`; tras abrir, subscribe/unsubscribe JSON (`kline.{interval}.{symbol}`) | `{"topic":"kline.…","data":[{start,open,high,low,close,volume,confirm}]}` → `Candle`; `confirm=true` = vela cerrada (misma upsert) |

Ambos: **reconexión con backoff** (D11) dentro del adapter (el hook solo ve `onUpdate`/`onError`);
`normalizeCandles` ya garantiza el upsert ordenado en el repositorio. `WebSocketFactory` se
inyecta por opciones del constructor (como `fetch: FetchLike`) — en tests, un fake en
`test/support/`.

### 3.4 Key de usuario (D8/D12)

- **`src/storage/providerKeys.ts` (nuevo)**: `type ProviderKeys = Partial<Record<ProviderId,
string>>`, `loadProviderKeys(storage)` (corrupto ⇒ `{}`), `saveProviderKeys(storage, keys)`
  (fallo ⇒ solo memoria) — mismo molde que `providerChoice.ts`.
- **`DataControls`**: campo «Clave API» (`type="password"`, autocompletado desactivado) bajo el
  selector de Proveedor, con botón Guardar y nota «opcional en Binance/Bybit»; si
  `PROVIDER_REGISTRY[id].requiresApiKey` llega a ser `true`, el campo pasa a obligatorio para
  habilitar ese proveedor (mecanismo listo, hoy sin consumidores).
- La key viaja `App → createProviders(keys) → ProviderEntry.create({ apiKey })`. Binance/Bybit
  la **aceptan y no la usan** (documentado en sus constructores): el cableado existe para la
  fase siguiente (D3).

## 4. Mapa de cambios por fichero

| Fichero                                     | Cambio                                                                                                                               |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `src/api/webSocket.ts`                      | **Nuevo**: `WebSocketLike`, `WebSocketFactory`                                                                                       |
| `src/api/marketDataProvider.ts`             | Contrato: `streamCandles?` + `onError?` (D6)                                                                                         |
| `src/api/providerRegistry.ts`               | **Nuevo**: `ProviderEntry`, `PROVIDER_REGISTRY` (labels, `requiresApiKey`, fábricas) (D7)                                            |
| `src/api/binance/binanceProvider.ts`        | `streamCandles` (URL kline, parseo, backoff) + acepta `apiKey` sin usarla                                                            |
| `src/api/bybit/bybitProvider.ts`            | `streamCandles` (handshake subscribe/unsubscribe, parseo de `topic`) + acepta `apiKey` sin usarla                                    |
| `src/storage/providerKeys.ts`               | **Nuevo**: load/save de `ui:provider-keys` (D8)                                                                                      |
| `src/main.tsx`                              | Pasa `createProviders` en lugar de instancias concretas                                                                              |
| `src/components/pages/App.tsx`              | Estado `keys` + `handleKeyChange`; `providers` memoizado; `liveEnabled` (pestaña + visibilidad); cablea `useMarketData`              |
| `src/components/hooks/useLiveFeed.ts`       | **Nuevo**: suscripción/coalescer/reconexión-expuesta (§3.2)                                                                          |
| `src/components/hooks/useMarketData.ts`     | Opción `liveEnabled` + llama a `useLiveFeed`                                                                                         |
| `src/components/molecules/DataControls.tsx` | Campo «Clave API» (D8) + indicador «En vivo» cuando hay suscripción                                                                  |
| `src/components/templates/AppSidebar.tsx`   | Cablea las props nuevas                                                                                                              |
| `test/support/webSocket.ts`                 | **Nuevo**: fake de `WebSocketFactory` (cola de mensajes, `sent[]`, `closed`)                                                         |
| `docs/domain-diagram.md`                    | **Obligatorio**: `providerKeys.ts` en `storage/` (subgrafo + sección 5) — el resto (`src/api`, `components`) está fuera de cobertura |
| `docs/proyectstate.md`                      | Sección del plan + pendientes actualizados                                                                                           |

## 5. Rondas TDD

Convención: rojo → verde → `pnpm test && pnpm typecheck && pnpm format:check && pnpm imports:check`.

- **T1 — stream de Binance** (`test/api/binance/binanceProvider.test.ts`, ampliado + fake WS).
  _Rojo:_ `streamCandles` abre la URL exacta `…/ws/btcusdt@kline_1h`; un mensaje `kline` →
  `onUpdate` con `Candle` (OHLCV del `k`, timestamp del `k.t`); `unsubscribe()` cierra el
  socket; corte del socket → reconexión con backoff (fake con reloj); `onError` en mensajes de
  error; sin `streamCandles` invocada, ningún socket abierto.
- **T2 — stream de Bybit** (`test/api/bybit/bybitProvider.test.ts`, ampliado).
  _Rojo:_ al abrir envía `{"op":"subscribe","args":["kline.1h.BTCUSDT"]}`; un `topic` →
  `onUpdate` con `Candle` (incluye `confirm`); `unsubscribe()` envía `op:unsubscribe` y cierra;
  `retCode`/error de topic → `onError`; mapeo de intervalos idéntico al REST.
- **T3 — registry y keys** (`test/api/providerRegistry.test.ts` + `test/storage/providerKeys.test.ts`).
  _Rojo:_ el registry cubre exactamente `PROVIDER_IDS` con `label` no vacío y `requiresApiKey`
  `false` hoy; `create()` devuelve proveedor con `id` correcto (con y sin `apiKey`); keys:
  roundtrip, `{}` ante JSON corrupto, `null` de storage, fallo de `setItem` sin lanzar.
- **T4 — `useLiveFeed`** (`test/components/hooks/useLiveFeed.test.tsx`).
  _Rojo:_ `enabled=false` ⇒ **0** suscripciones; sin `streamCandles` ⇒ 0 (silencio); activo ⇒
  1 suscripción con par/timeframe correctos; 3 mensajes seguidos en <1 s ⇒ **un** `save+reload`
  (coalescer, D10) con la última vela; cambio de timeframe ⇒ cancela la anterior y suscribe la
  nueva; `enabled=false` ⇒ cancela; `onError` ⇒ status en el sidebar sin romper.
- **T5 — UI de key + en vivo** (`DataControls.test.tsx`).
  _Rojo:_ el campo «Clave API» notifica `onKeyChange` al guardar y el input es
  `type="password"`; con `live` activo aparece el indicador «En vivo» y sin él no aparece.
- **T6 — E2E** (`App.test.tsx`).
  _Rojo:_ con registry fake y WS fake, un mensaje kline cambia la **última vela pintada**
  (`setData` con el cierre nuevo); cambiar de timeframe ⇒ el viejo socket se cierra y el nuevo
  se suscribe; estar en la pestaña Replay ⇒ **0** suscripciones (D9); guardar una key ⇒
  `create` se invoca con ella.
- **T7 — documentación**: `domain-diagram.md` (`storage/providerKeys.ts`), `proyectstate.md`,
  notas de este plan. `pnpm docs:check`.

## 6. Invariantes

- **Una sola fuente de verdad**: todo tick pasa por `repository.save` + `reload`; no hay serie
  paralela en memoria que pueda divergir (D4).
- **Las sesiones no ven la vela en curso** (D9): replay/test-forward no suscriben y su corte por
  cursor sigue mandando (§2.3 anti-futuro) — fijado con test.
- **Feed solo donde se mira** (D5): pestaña Gráfico activa + página visible; oculto ⇒ 0 sockets
  — salvo con **alertas activas** (ampliación D1 de [`alerts-background-plan.md`](./alerts-background-plan.md),
  donde la evaluación vive en el mensaje del stream y no en el timer).
- **≤ 1 `save+reload` por segundo** (D10) con independencia de lo que emita el exchange.
- **Proveedores sin `streamCandles` no cambian** (D6): contrato retrocompatible, fakes intactos,
  sin en vivo ⇒ silencio (mismo espíritu que D11 del plan multi-proveedor).
- **Las keys no salen del navegador** salvo hacia el proveedor que las requiera (hoy: a ninguno)
  — y el resto de gates de siempre.

## 7. Riesgos y trampas

- **`setData` completo por tick**: `CandleChart` repinta la serie entera en cada cambio de
  `candles` — a 1 Hz es aceptable, pero es el cuello de botella obvio; si se nota con series
  largas, follow-up: `series.update()` incremental para la última vela (lightweight-charts lo
  soporta). Anotar en notas si los tests de tiempo lo confirman.
- **`buildLines` (indicadores) se recalcula en cada `reload`** con la serie completa: RSI/EMA
  sobre miles de velas cada segundo. Mitigación actual: solo con la pestaña Gráfico activa;
  follow-up: memoizar indicadores por hash de la serie o recalcular solo la cola.
- **localStorage reescribe la serie entera por `save`** (patrón existente): con el feed a 1 Hz
  y el almacén Local seleccionado puede notarse — D10 acota a 1/s; el default ya es IndexedDB
  (upsert de una entrada). Riesgo residual documentado.
- **JSdom no tiene WebSocket**: obligatorio el `WebSocketFactory` inyectado y el fake de
  `test/support/` (mismo patrón que `FetchLike`); si se escapa un constructor global, el test
  revienta — buen indicador.
- **Backoff y fugas**: un `setTimeout` de reconexión sin drenar envenena el hook (misma trampa
  ya vista con los promises de `inFlight`): cancelar temporizadores en la limpieza del efecto;
  T4 debe cubrir «cambio rápido de timeframe ⇒ 0 timers vivos».
- **Keys en `localStorage`** (D12): XSS las lee — límite conocido del diseño sin backend, no un
  bug; no añadir logging de keys ni exponerlas en la UI (campo `password`).
- **Proveedores futuros sin WS** (acciones, § de `traditional-providers.md`): `streamCandles`
  ausente ⇒ sin en vivo; si algún día hay polling como alternativa, será otra implementación de
  la misma capacidad opcional.

## 8. Fuera de alcance

- **`aggTrades` / ticks por trade** (agregación propia a OHLCV): D1 eligió kline; si se quiere
  granularidad fina después, es otra capacidad del mismo adapter.
- **Proveedores con key reales** (Twelve Data, Alpha Vantage…): siguiente fase — el registry y
  el campo de key quedan listos (D3/D7/D8), pero no se cablea ninguno.
- **Ordenación/latencia de ejecución, `bookTicker` bid/ask, order book** (§4 de `providers.md`).
- **Server-side key, encriptación del almacén, rotación de keys** — sin backend por diseño (§1).
- **`series.update()` incremental e indicadores incrementales** (follow-ups de §7).
- **Aviso de sesión de mercado abierta/cerrada** (los exchanges cripto son 24/7; para acciones
  ya está anotado en `traditional-providers.md` §4.5).

## 9. Gates de cierre

```bash
pnpm test && pnpm typecheck && pnpm format:check && pnpm imports:check   # los cuatro en verde
pnpm docs:check                                                            # Mermaid
```

Y `docs/domain-diagram.md` + `docs/proyectstate.md` reflejando el estado real (§4).

## 10. Mensajes de commit sugeridos (AGENTS.md §Git: solo si el usuario lo pide)

```
feat: add optional candle streaming to the market data contract
feat: add provider registry with user api keys
feat: stream live kline updates from Binance and Bybit
feat: add live feed hook with coalesced repository updates
feat: add api key field and live indicator to data controls
docs: record live feed plan
```

## Notas de implementación (2026-12-17)

T1–T7 completados. Tests: **+43 netos** (1708 total): `binanceProvider` +6 (stream), `bybitProvider`
+7 (stream), `providerRegistry` +6, `providerKeys` +4, `useLiveFeed` +11, `DataControls` +5 y
`App` +4 (E2E). Diferencias respecto a los contratos propuestos de arriba:

- **Helper de stream compartido** (`src/api/klineStream.ts`, no previsto en el mapa de ficheros):
  la reconexión/backoff (D11) es idéntica en los dos proveedores y vivía duplicada; el helper
  distingue **corte de red** (reconectar en silencio) de **fallo fatal** (`parse` lanzando
  `MarketDataError` → cortar + `onError`), que es la semántica de D11.
- **`ProviderKeys` vive en `domain/providers/providerId.ts`** (no en `storage/providerKeys.ts`):
  lo consumen `storage` (persistencia) y `api/providerRegistry` (inyección) sin crear la arista
  api → storage; es un tipo puro (`Partial<Record<ProviderId, string>>`).
- **`createProviders(keys)` es una función del registry** y `App` la recibe como prop
  (`createProviders` en vez de `providers`): `App` memoiza sobre `[createProviders, keys]`, así
  que guardar una key reconstruye las instancias y el feed se re-suscribe (D7). `main.tsx` solo
  la cablea.
- **`onError` del feed vive en un ref** (`useLiveFeed`): el llamante lo pasa como lambda de
  render y su identidad re-suscribiría el socket en cada repintado — el efecto depende de
  `[enabled, provider, instrument, timeframe, repository, reload]`.
- **`WebSocketLike` envuelve al navegador** con `addEventListener` (en vez de exponer el
  `WebSocket` nativo): los manejadores propios se traducen sin duplicar invocaciones (el
  `onopen` nativo y el listener dispararían dos veces) y el tipo no arrastra el `ev: Event`.
- **Los labels del selector de proveedor salen ahora del `PROVIDER_REGISTRY`** (antes
  `PROVIDER_LABELS` local en `DataControls`): el registry es la fuente única de etiquetas y
  requisitos (D7); `DataControls` solo lo lee.
- **El indicador «En vivo» refleja `liveEnabled && provider.streamCandles !== undefined`**
  (App), no el estado del socket: es determinista sin cablear el estado de suscripción de vuelta
  desde el hook. Una suscripción en reconexión sigue mostrándolo — el feed está activo.
- **T6 (E2E) usa reloj real** con `waitFor({ timeout: 4000 })` para el coalescer de 1 s: los
  fake timers compiten con los `waitFor` de RTL. Los tests unitarios del hook (T4) sí usan
  `vi.useFakeTimers()`.
- **Campo de key con `Button` en el `Field`**: «Guardar clave» notifica recortado y «Quitar»
  (solo si hay valor) notifica `''` → App **borra** la entrada del blob (no guarda string
  vacío).
