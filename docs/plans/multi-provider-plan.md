# Plan: multi-proveedor de datos (catálogo de activos + selección de proveedor)

> **Estado: implementado (2026-12-02).** — T1…T9 completados con TDD (ver «Notas de
> implementación» al final).
> **Objetivo:** que el usuario elija el **proveedor de datos** de un listado y, dentro de él, los
> **activos disponibles** de ese proveedor para leer sus precios; tanto el catálogo de activos como
> los precios se **guardan en la persistencia si no están** y se **leen primero de ahí**, solo se
> consulta la API cuando falta (o está caducado, en el caso del catálogo).
> **Fuentes:** [`docs/providers.md`](../providers.md) (estudio comparativo de APIs —§2 comparativa,
> §3 cobertura, §4 granularidad, §5 licencias), `docs/architecture.md` (§2 Market Data, con `Exchange`
> como modelo previsto), `docs/proyectstate.md` («Capa de datos más allá de Binance» en Pendiente →
> Inmediato), exploración del código.
> **Alcance de esta fase:** infraestructura multi-proveedor + **Binance y Bybit** (crudo, sin API
> key). **No** se implementan el resto de proveedores del estudio — quedan planificados en §9.
> **Alcance de ficheros:** `src/domain/**` (tipo `ProviderId`), `src/storage/**` (clave de velas por
> proveedor **sin migración de datos legados**, repositorio de catálogo), `src/api/**` (contrato
> ampliado, Bybit), UI (`main.tsx`, `App`, `DataControls`, hooks) y documentación
> (`domain-diagram.md` **obligatorio**, `proyectstate.md`).

## 1. Contexto — qué hay hoy y qué corta

| Hoy                                                                                                  | Problema / ausencia                                                                                                                             |
| ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Un único proveedor cableado en `main.tsx` (`new BinanceProvider()`)                                  | Sin registro de proveedores ni forma de elegir otro; añadir Bybit exige tocar el arranque y la UI en cada cambio                                |
| `Instrument` se teclea a mano con 5 sugerencias fijas (`DataControls`)                               | El usuario no sabe qué activos ofrece cada proveedor; pide símbolos que la API rechaza                                                          |
| No existe catálogo de activos (ni `exchangeInfo` de Binance ni `instruments-info` de Bybit)          | Nada que persistir ni que sugerir; cada idea de activo es una prueba y error contra la API                                                      |
| Velas persistidas por `instrumento + timeframe` (clave `candles:{instrument}:{tf}` / keyPath IDB v1) | Los datos de un exchange conviven con los de otro: cambiar de proveedor **mezcla series** de mercados distintos (precios ligeramente distintos) |
| Los precios **ya se leen primero del repositorio** (`fetchMissing`: repo → huecos → API)             | Invariante correcto que **se conserva**; con clave por proveedor pasa a ser «primero de _ese_ proveedor»                                        |
| Elección de UI persistida con patrón propio (`candleStoreChoice.ts`, clave `ui:candle-store`)        | El selector de proveedor seguirá el mismo patrón (`ui:market-provider`)                                                                         |

Aclaración de alcance: «precios» en esta app son las **velas OHLCV** (único dato de precio que
maneja el subsistema). Ticker en tiempo real, funding, open interest y order book (§4 del estudio)
quedan fuera.

## 2. Decisiones

| #   | Decisión                     | Elección                                                                                                                                                                                                                                                                                                                                                                                              | Origen                  |
| --- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| D1  | Lote inicial                 | **Binance + Bybit**: mismo tipo de naturaleza (exchange cripto spot/derivados, datos públicos sin API key, granularidad completa §4), máxima valoración en §1 del estudio. El resto, §9                                                                                                                                                                                                               | **Usuario, 2026-12-02** |
| D2  | Clave de velas por proveedor | **Sí, sin migración**: clave `candles:{provider}:{instrument}:{tf}` en localStorage y keyPath `['provider','instrument','timeframe','time']` en IndexedDB (store nuevo). Los datos legados **se abandonan** — no se reescriben ni se leen (decisiones D10)                                                                                                                                            | **Usuario, 2026-12-02** |
| D3  | Persistencia del catálogo    | **IndexedDB** (mismo DB `train2trade`, object store nuevo `instruments`): los catálogos son grandes (cientos de pares; `exchangeInfo` pesa ~1 MB) y ya está la infraestructura (`fake-indexeddb` en tests)                                                                                                                                                                                            | **Usuario, 2026-12-02** |
| D4  | Caducidad del catálogo       | **TTL de 24 h + refresh en segundo plano**: se sirve lo persistido al instante; si `fetchedAt` venció, se muestra igual (stale) y se refresca en background — al llegar, se guarda y se actualiza la UI. Primera lectura sin datos ⇒ fetch → guardar → mostrar                                                                                                                                        | **Usuario, 2026-12-02** |
| D5  | Selección del activo         | **Texto libre + sugerencias del catálogo** (se conserva el input actual con datalist): las opciones pasan a ser `catálogo del proveedor ∪ instrumentos con datos almacenados`; las 5 fijas solo mientras el catálogo esté vacío                                                                                                                                                                       | **Usuario, 2026-12-02** |
| D6  | `ProviderId` vive en dominio | Unión cerrada en `src/domain/providers/providerId.ts` (`'binance' \| 'bybit'` + guard `isProviderId`): la consumen `src/api` (identidad del proveedor) y `src/storage` (claves), evitando una arista storage → api. Es la primera semilla de `Exchange` (§2), **sin** clase `Exchange` todavía                                                                                                        | Plan                    |
| D7  | Contrato ampliado            | `MarketDataProvider` gana `readonly id: ProviderId` y `listInstruments(): Promise<readonly Instrument[]>` **en el mismo contrato** (todo proveedor REST del catálogo §9 puede listar); no hay contrato de capacidad separada                                                                                                                                                                          | Plan                    |
| D8  | Ámbito del repositorio       | `CandleRepository.forProvider(id)` devuelve **una vista acotada** con la misma forma (misma clave subyacente, prefijo/segmente del proveedor). Los llamantes (`fetchMissing`, `useMarketData`, ventanas) **no cambian**; el guard de identidad de `stored.repository` detecta el cambio de proveedor. Alternativa rechazada: parámetro `provider` en cada método (toque masivo de call sites y tests) | Plan                    |
| D9  | Elección persistida          | Clave propia `ui:market-provider` (patrón de `candleStoreChoice.ts`): default `'binance'`, valor desconocido ⇒ default. **No** entra en el blob `ui:chart-state` (es preferencia de datos, no del gráfico)                                                                                                                                                                                            | Plan                    |
| D10 | Datos legados                | **Sin migración** (decisión del usuario, 2026-12-02): lo ya almacenado **se abandona** — no se reescribe ni se lee. En localStorage las claves viejas quedan como residuo (sin tocar); en IndexedDB el store v1 queda **intacto** y el esquema con proveedor vive en un **store nuevo** (v1 → v2 solo añade stores). Limpieza manual si se desea; el esquema de lectura es único y sin fallbacks      | **Usuario, 2026-12-02** |
| D11 | Fallos del catálogo          | **Degrada en silencio** (sugerencias vacías, mismo trato que hoy `listInstruments`): un exchange caído no rompe la UI; el error de descarga de velas sigue visibilizándose en el status                                                                                                                                                                                                               | Plan                    |
| D12 | Importación CSV              | Las velas importadas se guardan en el **proveedor activo** (no hay «proveedor CSV»); se anota como límite conocido — si se quiere pureza después, un pseudo-proveedor `import` es un follow-up                                                                                                                                                                                                        | Plan                    |

## 3. Diseño

### 3.1 Contrato, identidad y registro (D6/D7)

```ts
// src/domain/providers/providerId.ts (nuevo, dominio puro)
export type ProviderId = 'binance' | 'bybit'
export const PROVIDER_IDS: readonly ProviderId[]
export function isProviderId(value: unknown): value is ProviderId

// src/api/marketDataProvider.ts (cambia)
export interface MarketDataProvider {
  readonly id: ProviderId // nuevo
  readonly pageSize: number
  getCandles(instrument, timeframe, range?): Promise<readonly Candle[]>
  listInstruments(): Promise<readonly Instrument[]> // nuevo: activos del proveedor
}

// src/main.tsx (cambia): el registro es la fuente de verdad del listado de la UI
const providers: Record<ProviderId, MarketDataProvider> = {
  binance: new BinanceProvider(),
  bybit: new BybitProvider(),
}
```

`App` deja de recibir `provider: MarketDataProvider` y recibe `providers: Record<ProviderId,
MarketDataProvider>`; la elección activa (`D9`) resuelve `provider = providers[providerId]`.

### 3.2 Catálogo de activos — leer primero, caducar, refrescar (D3/D4)

```mermaid
flowchart TB
    S["Cambio de proveedor / montaje"] --> R["catalogRepository.get(providerId)"]
    R -->|"sin datos"| F["provider.listInstruments()<br/>(exchangeInfo / instruments-info)"]
    R -->|"frescos (<24 h)"| M["mostrar (sin red)"]
    R -->|"caducados"| M2["mostrar lo persistido (stale)"] --> BG["refresh en background"]
    BG --> F
    F -->|"ok"| G["catalogRepository.save(providerId, instruments, fetchedAt)"]
    G --> U["actualizar sugerencias"]
    F -->|"error"| E["D11: conservar lo servido"]
```

- **`InstrumentCatalogRepository`** (`src/storage/instrumentCatalogRepository.ts`): contrato
  `get(providerId): Promise<StoredCatalog | null>` y
  `save(providerId, instruments, fetchedAt): Promise<void>`, donde
  `StoredCatalog = { instruments: readonly string[]; fetchedAt: number }` (timestamps Unix en ms).
  Implementación IndexedDB sobre el **mismo DB** `train2trade` (store `instruments`, keyPath
  `provider`; el `onupgradeneeded` v1 → v2 solo **añade** stores — catálogo y velas con proveedor
  — sin tocar el store v1, D10). Una entrada ilegible → `CorruptedStorageError` (patrón
  existente).
- **`isCatalogFresh(fetchedAt, now)`**: helper puro con `CATALOG_TTL_MS = 24 h` (junto al hook).
- **Flujo en `useMarketData`** (nuevo efecto con disparador `[provider.id, version]`): `get` →
  servir → fetch solo si falta o venció (en segundo plano si había algo). Las sugerencias expuestas
  pasan a `catalog ∪ repository.listInstruments()`; D11 ante error.
- El catálogo **no** depende del selector «Almacenamiento» de velas: siempre IndexedDB (D3).

### 3.3 Velas claveadas por proveedor, sin migración (D2/D8/D10)

- **`CandleRepository`** gana un miembro:
  `forProvider(provider: ProviderId): CandleRepository` (vista acotada; ambos implementos devuelven
  una instancia con el proveedor ya fijado). `main.tsx` sigue cableando
  `Record<CandleStoreId, CandleRepository>`; `App` hace
  `repositories[candleStore].forProvider(providerId)`.
- **localStorage**: clave `candles:{provider}:{instrument}:{tf}`. Las claves legadas
  (`candles:{instrument}:{tf}`) **no se leen ni se reescriben**: quedan como residuo hasta que el
  usuario las limpie (D10). El esquema de lectura es único — sin fallback a claves viejas.
- **IndexedDB**: `onupgradeneeded` v1 → v2 **solo añade** dos stores — `instruments` (§3.2) y
  `candlesByProvider` con keyPath `['provider','instrument','timeframe','time']` — y **no toca**
  el store `candles` v1, que conserva sus datos intactos pero deja de leerse (D10). Se conserva
  `CANDLES_DB_NAME = 'train2trade'`.
- `fetchMissing` y `useMarketData` **no cambian de firma**: reciben ya la vista acotada; su
  invariante «repo → huecos → API» sigue intacto (ahora por proveedor).

### 3.4 Proveedores del lote (D1)

| Proveedor | Velas (`getCandles`)                                                             | Catálogo (`listInstruments`)                                                                                                                                  | Notas de implementación                                                                                                                                                                                                                      |
| --------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Binance   | Ya implementado (`/api/v3/klines`) — solo gana `id`                              | `GET /api/v3/exchangeInfo` → `symbols[]` con `status === 'TRADING'`, mapear `baseAsset`/`quoteAsset` a `Instrument`                                           | Payload grande (~1 MB) — motivó el TTL (D4). Símbolos no parseables a `Instrument` se **descartan** (no romper el catálogo)                                                                                                                  |
| Bybit     | **Nuevo** `src/api/bybit/bybitProvider.ts`: `GET /v5/market/kline?category=spot` | `GET /v5/market/instruments-info?category=spot` → `result.list[]` (`baseCoin`/`quoteCoin`, `status === 'Trading'`), **paginado con `cursor`** (limit + bucle) | `pageSize = 1000`; mapeo de intervalos `1m/5m/15m/1h/4h/1d → 1/5/15/60/240/D`; la API devuelve las velas **más recientes primero** ⇒ invertir antes de `normalizeCandles`; comprobar `retCode === 0` y traducir `retMsg` a `MarketDataError` |

Ambos usan el plumbing común `getJson` (`src/api/http.ts`); el parseo de filas y el detalle de
error de cada exchange son del proveedor (contrato existente).

### 3.5 UI — selector de proveedor y sugerencias (D5/D9)

- **`DataControls`**: nuevo `Field` «Proveedor» (select con `PROVIDER_IDS` y etiquetas
  «Binance»/«Bybit»), análogo al de «Almacenamiento»; el datalist de instrumentos pasa a
  `sugerencias = catálogo ∪ almacenados ∪ (SUGGESTED_INSTRUMENTS solo si los dos vacíos)`.
- **`providerChoice.ts`** (`src/storage/`): `loadProviderChoice`/`saveProviderChoice` con clave
  `ui:market-provider`, espejo de `candleStoreChoice.ts` (default `binance`, fallo ⇒ default).
- **`App`**: estado `providerId` + persistencia; `repository` y `provider` se derivan juntos;
  `useMarketData` recibe además el repositorio de catálogo. Cambiar de proveedor ⇒ serie expuesta
  `[]` (guard existente por identidad) y la ventana auto-carga los huecos **del nuevo proveedor**
  (comportamiento deseado: leer primero lo que haya de ese proveedor y pedir solo lo que falte).
- `chartUiStorage` **no** cambia (el instrumento persistido puede no pertenecer al nuevo catálogo:
  se conserva tecleado; si el proveedor no lo tiene, la API responderá y el error se verá en status).

## 4. Interfaces propuestas (resumen de firmas)

```ts
// src/storage/candleRepository.ts (cambia)
export interface CandleRepository {
  save(instrument, timeframe, candles): Promise<void>
  find(instrument, timeframe, range?): Promise<Candle[]>
  count(instrument, timeframe): Promise<number>
  listInstruments(): Promise<Instrument[]>
  forProvider(provider: ProviderId): CandleRepository // nuevo (D8)
}

// src/storage/instrumentCatalogRepository.ts (nuevo)
export interface StoredCatalog {
  instruments: readonly string[]
  fetchedAt: number
}
export class InstrumentCatalogRepository {
  get(provider: ProviderId): Promise<StoredCatalog | null>
  save(provider: ProviderId, instruments: readonly Instrument[], fetchedAt: number): Promise<void>
}

// src/storage/providerChoice.ts (nuevo)
export const DEFAULT_PROVIDER: ProviderId
export function loadProviderChoice(storage: Storage | null): ProviderId
export function saveProviderChoice(storage: Storage | null, id: ProviderId): void

// src/components/hooks/useMarketData.ts (cambia)
//   + catalog: readonly Instrument[]   (catálogo ∪ almacenados, D5)
//   + opciones: catalogRepository en UseMarketDataOptions
```

## 5. Mapa de cambios por fichero

| Fichero                                      | Cambio                                                                                                                                            |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/domain/providers/providerId.ts`         | **Nuevo**: `ProviderId`, `PROVIDER_IDS`, `isProviderId` (D6)                                                                                      |
| `src/api/marketDataProvider.ts`              | Contrato: `id` + `listInstruments()` (D7)                                                                                                         |
| `src/api/binance/binanceProvider.ts`         | `id = 'binance'`; nuevo `listInstruments()` vía `exchangeInfo`                                                                                    |
| `src/api/bybit/bybitProvider.ts`             | **Nuevo**: `id = 'bybit'`, `getCandles` (kline spot, mapeo de intervalos, orden inverso) + `listInstruments` (instruments-info paginado)          |
| `src/storage/candleRepository.ts`            | `forProvider` en el contrato (D8); `CandleStoreId` intacto                                                                                        |
| `src/storage/storageCandleRepository.ts`     | Prefijo con proveedor (claves legadas no se leen, D10); `forProvider`                                                                             |
| `src/storage/indexedDbCandleRepository.ts`   | v2: store nuevo `candlesByProvider` con keyPath con `provider` (store v1 intacto, D10); `forProvider`                                             |
| `src/storage/instrumentCatalogRepository.ts` | **Nuevo**: store `instruments` sobre el mismo DB (D3)                                                                                             |
| `src/storage/providerChoice.ts`              | **Nuevo**: `ui:market-provider` (D9)                                                                                                              |
| `src/components/hooks/useMarketData.ts`      | Efecto de catálogo (§3.2), `catalog` en la rebanada, opciones con `catalogRepository`                                                             |
| `src/components/molecules/DataControls.tsx`  | Select «Proveedor»; datalist `catálogo ∪ almacenados ∪ defaults` (D5)                                                                             |
| `src/components/templates/AppSidebar.tsx`    | Cablea las props nuevas del selector de proveedor                                                                                                 |
| `src/components/pages/App.tsx`               | `providers` + `providerId` + `providerChoice`; repositorio acotado con `forProvider`                                                              |
| `src/main.tsx`                               | Registro `Record<ProviderId, MarketDataProvider>` (Binance + Bybit)                                                                               |
| `test/support/**`                            | Fake `MarketDataProvider` con `id`/`listInstruments`; seeds de catálogo                                                                           |
| `docs/domain-diagram.md`                     | **Obligatorio** (domain + storage): paquete `domain/providers`, clase/interface nueva y miembros (`forProvider`, `listInstruments`), dependencias |
| `docs/proyectstate.md`                       | «Capa de datos más allá de Binance» → resuelto por fases; sección del plan                                                                        |
| `docs/providers.md`                          | Sin cambios (fuente del estudio)                                                                                                                  |

## 6. Rondas TDD

Convención: rojo → verde → `pnpm test && pnpm typecheck && pnpm format:check && pnpm imports:check`.

- **T1 — `ProviderId` en dominio** (`test/domain/providers/providerId.test.ts`).
  _Rojo:_ `isProviderId` acepta los ids del registro y rechaza desconocidos/`null`; `PROVIDER_IDS`
  coincide con la unión.
- **T2 — claves por proveedor y abandono de lo legado** (tests de `storage/`, reescribiendo los
  existentes de clave con nota — cambio de contrato deliberado, D2).
  _Rojo:_ `forProvider('bybit').save/find` aísla series (una no visible desde la otra);
  `listInstruments` por proveedor; una clave legada `candles:BTC/USDT:1h` **no se lee** (el
  esquema de lectura es solo el nuevo, D10). IndexedDB: al abrir v2 existen `instruments` +
  `candlesByProvider` (keyPath con `provider`) y el store `candles` v1 **sigue intacto** con sus
  datos sin que nada lo lea.
- **T3 — `InstrumentCatalogRepository`** (`test/storage/instrumentCatalogRepository.test.ts`).
  _Rojo:_ `get` devuelve `null` si no hay; `save` + `get` roundtrip por proveedor aislado;
  entrada corrupta → `CorruptedStorageError`; `save` de un proveedor no pisa la de otro.
- **T4 — catálogo de Binance** (`test/api/binance/binanceProvider.test.ts`, ampliado).
  _Rojo:_ `listInstruments` con fixture de `exchangeInfo` ⇒ solo `TRADING`, mapeo
  base/quote → `Instrument`, símbolo no parseable descartado; HTTP de error → `MarketDataError`;
  `id === 'binance'`.
- **T5 — Bybit** (`test/api/bybit/bybitProvider.test.ts` nuevo).
  _Rojo:_ `getCandles` mapea intervalos, **invierte** el orden descendente y recorta a
  `pageSize`; `retCode ≠ 0` → `MarketDataError` con `retMsg`; sin velas válidas no lanza (contrato
  actual); `listInstruments` pagina con `cursor` hasta agotar y filtra `Trading`; `id === 'bybit'`.
- **T6 — flujo de catálogo en el hook** (`useMarketData.test.tsx`).
  _Rojo:_ sin datos ⇒ **1 llamada** a `listInstruments` y guardado; fresco ⇒ **0 llamadas**
  (solo lectura del repo); caducado ⇒ se sirve el persistido **y** se refresca en background
  (guarda al llegar y actualiza `catalog`); error de red ⇒ `catalog` sigue con lo servido (D11);
  sugerencias = catálogo ∪ almacenados; cambio de proveedor ⇒ relee el catálogo del nuevo.
- **T7 — selector de proveedor y persistencia** (`DataControls.test.tsx` + `providerChoice.test.ts`).
  _Rojo:_ cambiar el select dispara `onProviderChange` con el id; la elección se guarda en
  `ui:market-provider` y sobrevive al remontar; valor corrupto ⇒ default `binance`.
- **T8 — E2E de aceptación** (`App.test.tsx`).
  _Rojo:_ elegir Bybit ⇒ las sugerencias son las de Bybit y la descarga pasa por `BybitProvider`
  (fake con recuento); serie de Binance **no** visible al estar en Bybit; **recarga con red
  apagada** ⇒ catálogo servido desde IndexedDB sin una sola llamada (cuenta el fetch fake);
  arranque con datos legados ⇒ las velas viven en el esquema nuevo y lo legado no se lee (D10).
- **T9 — documentación**: `domain-diagram.md` (paquete, clases, miembros, aristas y su tabla;
  `pnpm docs:check`), `proyectstate.md`, notas de este plan.

## 7. Invariantes

- **Leer primero, en los dos frentes**: velas (`fetchMissing`: repo → huecos → API, ya existente)
  y catálogo (repo → API solo si falta o venció). Ninguna consulta «por si acaso».
- **La serie expuesta nunca mezcla proveedores** (guard por identidad + clave por proveedor;
  mismo invariante anti «huecos fantasma» que el de almacén).
- **1 petición = 1 página ≤ `pageSize`** por proveedor; el planificador de huecos no cambia.
- **Sin migración** (D10): un único esquema de lectura (el nuevo), sin fallbacks a claves ni
  stores legados; lo viejo queda intacto y sin leer.
- **Sin API key** en el lote; sin dependencias nuevas.
- La UI funciona con el catálogo vacío o caído (D11): nunca un error de red tumba el sidebar.

## 8. Riesgos y trampas

- **`exchangeInfo` ~1 MB por refresco**: mitigado por el TTL (D4); si duele, follow-up: refresh
  solo manual o con `If-None-Match`/ETag (Binance lo soporta).
- **Residuo legado ocupa cuota**: las claves viejas de localStorage siguen contando contra los
  5 MB y el store `candles` v1 contra el espacio del DB — sin migración no se liberan solas; si la
  cuota aprieta, limpieza manual (fuera de alcance, D10).
- **Upgrade de IndexedDB bloqueado** (otra pestaña con el DB abierto): ya existe el manejo de
  `onblocked` → mensaje claro; probar el camino en T2 (v1 → v2 añade stores sin tocar el v1).
- **Orden y formato de Bybit** (lista invertida, `retCode`, `cursor`): es la fuente nº 1 de tests
  rojos falsos — T5 cubre cada trampa con fixtures propias.
- **Símbolos no representables por `Instrument`** (`[A-Z0-9]`): se descartan del catálogo; anotarlo
  en el doc del proveedor para no creer que faltan.
- **Cambio de proveedor dispara auto-fetch** de la ventana con el nuevo emisor: es el
  comportamiento pedido, pero vigilar el recuento de llamadas (ya hay `providerCalls.test.tsx` como
  red de seguridad).
- **Tests existentes de clave de velas** (storage e integración) se reescriben en T2: cambio de
  contrato deliberado, anotado como en planes anteriores.

## 9. Fuera de alcance — fases futuras (según `docs/providers.md`)

Infraestructura lista: sumar un proveedor = clase en `src/api/{nombre}/`, entrada en el registro,
`ProviderId` y tests (§3.1). Pendiente por naturaleza/licencia:

| Proveedor                                                                    | Qué falta para incorporarlo                                                                                           |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Kraken                                                                       | Nada especial: mismo patrón exchange (§2A.3) — candidato natural al siguiente lote                                    |
| CoinGecko                                                                    | Naturaleza distinta: precios **agregados**, no de ejecución (§4 y aviso de «market vs executable») — modelar como tal |
| CoinMarketCap                                                                | **API key** (plan gratuito con créditos) + registro de claves en la app (hoy no existe)                               |
| Twelve Data                                                                  | **API key** + licencia: el plan Basic **no permite mostrar datos a usuarios** (§5) — requiere revisión legal          |
| Alpha Vantage                                                                | **API key**/cuota de 25 req/día + licencia por revisar (§5)                                                           |
| Alpaca, FMP, Finnhub                                                         | Acciones USA: `Instrument` no admite símbolos con `.`/`-` (p. ej. `BRK.B`) ⇒ ampliar el modelo primero; licencias §5  |
| Stooq                                                                        | Descarga CSV sin API ni SLA (§2B.10); integración como fuente, no como exchange                                       |
| CME Group                                                                    | Licencias comerciales (§2C); sin feed gratuito programático usable                                                    |
| WebSocket / tiempo real, funding, open interest, order book                  | Fuera de alcance (§4 del estudio): este plan es REST de velas + catálogo                                              |
| Detección de huecos/duplicados a nivel de serie, más formatos de importación | Pendientes distintos de `proyectstate.md` (§ Market Data completo)                                                    |

## 10. Gates de cierre

```bash
pnpm test && pnpm typecheck && pnpm format:check && pnpm imports:check   # los cuatro en verde
pnpm docs:check                                                            # Mermaid
```

Y `docs/domain-diagram.md` + `docs/proyectstate.md` reflejando el estado real (§5).

## 11. Mensajes de commit sugeridos (AGENTS.md §Git: el agente no hace commits)

```
feat: add provider id and instrument listing to the market data contract
feat: key candle storage per provider
feat: add instrument catalog repository in IndexedDB
feat: add Bybit provider and Binance instrument catalog
feat: add provider selector with catalog-backed suggestions
docs: record multi-provider plan
```

## Notas de implementación (2026-12-02)

T1–T9 completados. Tests: **+66 netos** (1665 total): `providerId` (4), storage reescritos y
ampliados (`storageCandleRepository` +6 con forProvider/legado, `indexedDbCandleRepository` +3 con
upgrade v2, `instrumentCatalogRepository` +7, `providerChoice` +4), `binanceProvider` (+5),
`bybitProvider` (15), `useMarketData` (+7 de catálogo), `DataControls` (+4) y `App` (+4 E2E).
Diferencias respecto a los contratos propuestos de arriba:

- **El catálogo del hook es solo el del proveedor** (no la unión): `MarketDataSlice.catalog` expone
  el catálogo del proveedor activo y `instruments` sigue siendo lo almacenado; la unión
  `catálogo ∪ almacenados ∪ fijas` la calcula `DataControls` (donde vive el datalist). El §4 del
  diseño proponía la unión en el hook; la separación mantiene cada dato con su fuente.
- **`catalogRepository` es opcional en `UseMarketDataOptions`**: ausente ⇒ sin efecto de catálogo
  (`catalog` queda `[]`). La app siempre lo pasa; los tests que no miden catálogo no lo necesitan.
- **Disparador del efecto = `provider.id`** (no el objeto): en tests el provider es un literal nuevo
  por render y depender del objeto re-ejecutaría el efecto en bucle. El objeto se lee del closure.
- **`DEFAULT_PROVIDER` vive en `domain/providers/providerId.ts`** (no en `providerChoice.ts`): lo
  consumen también los repositorios de velas como valor por defecto del constructor, y domain no
  debe importar de storage. `providerChoice` lo importa de ahí.
- **Store nuevo en vez de recrear el v1**: `openMarketDatabase` abre a la versión 2 y **solo añade**
  `candlesByProvider` + `instruments` — el store legado `candles` queda intacto y sin leer (D10).
  `openCandlesDatabase`/`CANDLES_DB_NAME` desaparecen a favor de `marketDatabase.ts`
  (`MARKET_DB_NAME`), que además comparte `toPromise`/`transactionDone` con el repositorio de
  catálogo.
- **`forProvider` devuelve `this` si el proveedor ya coincide**: con `useMemo` en `App` (por
  `[candleStore, providerId]`) la identidad de la vista es estable, que es lo que exige el guard de
  `stored.repository` en `useMarketData`.
- **T8 (aceptación) en `App.test.tsx`** usa su propio `renderWithCatalog` (fábrica y storage
  propios) para los casos de red; el resto de la suite comparte un catálogo **fresco y vacío**
  sembrado en el `beforeEach` — sin ello, el montaje pediría `exchangeInfo` por el mismo `fetch`
  que cuentan los tests de velas.
- **Bybit `listInstruments` pagina con `cursor`** con techo de `MAX_CATALOG_PAGES` (50): un cursor
  que nunca termina lanza `MarketDataError` en vez de buclar.
- **Sugerencias reescritas** (D5): con catálogo o almacenados, esos; sin ninguno, las 5 fijas. El
  test existente que mezclaba fijas + almacenados se reescribió (cambio de contrato deliberado).
