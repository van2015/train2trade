# Plan: proveedor SimpleFX

> **Estado: implementado (2026-12-23)** — T1…T4 completados con TDD (ver «Notas de
> implementación» al final).
>
> **Objetivo:** añadir **`simplefx`** como cuarto `MarketDataProvider` (velas REST + catálogo de
> instrumentos), sin API key y **sin feed en vivo**.
>
> **Fuentes (verificadas en vivo el 2026-12-23 con `curl`, además de la spec oficial):**
>
> - Spec: [`simplefx.com/docs/api/oas3-3.1.json`](https://simplefx.com/docs/api/oas3-3.1.json) +
>   [Swagger](https://simplefx.com/docs/api/swagger) (OAS 3.1, `servers: https://rest.simplefx.com`).
> - **Desviación detectada**: en `rest.simplefx.com/api/v3/candles` responde **404**; las velas
>   viven en **`https://candles-core.simplefx.com`** y el catálogo en
>   **`https://simplefx.com/utils/instruments.json`** (ambos responden 200 y con CORS).
> - README de [`SimpleFXcom/simplefx-api`](https://github.com/SimpleFXcom/simplefx-api) (WS de quotes).
>
> **Rama:** `simplefx-provider` (creada desde `main`).
>
> **Alcance de ficheros:** `src/api/simplefx/simplefxProvider.ts` (nuevo),
> `src/domain/providers/providerId.ts` (id + lista), `src/api/providerRegistry.ts` (entrada +
> `createProviders`) y sus tests + `docs/proyectstate.md`. **No** toca `storage/` ni el resto de
> `domain/` ⇒ `docs/domain-diagram.md` **no** cambia (no se añade ni retira ningún símbolo de §5;
> solo se amplía el valor de `PROVIDER_IDS`).

## 1. Contexto

Hay tres proveedores (`binance`, `bybit`, `bitget`) con el mismo patrón: clase que implementa
`MarketDataProvider`, mapeo de TF, `getJson` con detalle de error, `normalizeCandles` y entrada en
`PROVIDER_REGISTRY`. SimpleFX aporta **forex/CFD/crypto** (113 instrumentos representables) con la
particularidad de que **no necesita API key** para datos y **no tiene stream de velas**.

## 2. Decisiones

| #   | Decisión           | Elección                                                                                                                                                                                                                                                                                                                                                                                                       | Origen    |
| --- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| D1  | Alcance            | Solo **datos**: velas (`getCandles`) y catálogo (`listInstruments`). Cuentas/órdenes/auth, **fuera de alcance**                                                                                                                                                                                                                                                                                                | Plan      |
| D2  | API key            | **No hace falta**: la spec marca `security: []` en velas/countLimit/instrumentos y se verificó en vivo (200 sin auth). → `requiresApiKey: false` y `apiKey` aceptada **y no usada** (patrón Bitget)                                                                                                                                                                                                            | Spec+vivo |
| D3  | Hosts              | Velas: `https://candles-core.simplefx.com`; catálogo: `https://simplefx.com/utils/instruments.json` (inyectables como `baseUrl`/`instrumentsUrl`). La spec cita `rest.simplefx.com`, que da 404 en velas                                                                                                                                                                                                       | Vivo      |
| D4  | Timeframes         | `cPeriod` en **segundos**: `60, 300, 900, 1800, 3600, 14400, 86400, …` ⇒ `Record<TimeframeCode, number>` cubre **los 6 códigos nuestros** (`1m, 5m, 15m, 1h, 4h, 1d`)                                                                                                                                                                                                                                          | Spec+vivo |
| D5  | Respuesta de velas | Envoltorio `{ data, code, message, webRequestId }`; fila `{ time, open, high, low, close, size }` con **`time` en segundos** (×1000) y volumen en **`size`**                                                                                                                                                                                                                                                   | Vivo      |
| D6  | Tope por petición  | `GET /api/v3/candles/countLimit` → **10000** ⇒ `pageSize = 10000` (una petición cubre la ventana de 5000)                                                                                                                                                                                                                                                                                                      | Vivo      |
| D7  | Rango y errores    | `timeFrom`/`timeTo` en **segundos** (opcionales; sin ellos → las últimas `pageSize` velas, que es el contrato «sin range ⇒ recientes»). La API devuelve las velas que **contienen** el rango —con las peticiones ya alineadas a la rejilla por `windowFetch` el resultado es exacto—; un símbolo inexistente responde **200 con `data: []`** (no es error); `code !== 200` o fila inválida → `MarketDataError` | Vivo      |
| D8  | Catálogo           | `instruments.json` (1,7 MB, 1042 entradas, mapa `id → {symbol, priceCurrency, …}`): se derivan `base/quote` solo cuando `symbol` termina en `priceCurrency` (**113**: FX, crypto, metales) y el resto se descarta (mismo criterio que Binance con símbolos no representables). `Instrument.exchangeSymbol = base + quote` ⇒ `BTC/USD → BTCUSD`, ida y vuelta                                                   | Vivo      |
| D9  | Feed en vivo       | **Sin `streamCandles`**: el WS público (`wss://web-quotes-core.simplefx.com/websocket/quotes`) emite **quotes bid/ask**, no velas ⇒ el feed queda inactivo en silencio (comportamiento ya soportado por `useLiveFeed`)                                                                                                                                                                                         | Spec      |

## 3. Diseño

### 3.1 La clase

```ts
// src/api/simplefx/simplefxProvider.ts
const CANDLES_BASE_URL = 'https://candles-core.simplefx.com'
const INSTRUMENTS_URL = 'https://simplefx.com/utils/instruments.json'
const PAGE_SIZE = 10000                     // countLimit verificado en vivo

/** Códigos `Timeframe` → `cPeriod` en segundos (spec: enum CandlePeriods). */
const CANDLE_PERIODS: Record<TimeframeCode, number> = {
  '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400,
}

export interface SimpleFXProviderOptions {
  baseUrl?: string          // velas (candles-core)
  instrumentsUrl?: string   // catálogo (simplefx.com)
  fetch?: FetchLike
  /** Aceptada y no usada: los datos no requieren key (D2). */
  apiKey?: string
}

export class SimpleFXProvider implements MarketDataProvider { … }
```

- `getCandles`: `GET {baseUrl}/api/v3/candles?symbol={exchangeSymbol}&cPeriod={seg}[&timeFrom&timeTo]`
  (los tiempos en **segundos**), valida el envoltorio, mapea `time * 1000` y `size → volume` y
  pasa por `normalizeCandles` (patrón Bitget/Binance: fila no válida → se descarta; hay filas y
  ninguna válida → `MarketDataError`).
- `listInstruments`: `GET {instrumentsUrl}` → por cada entrada, `symbol` + `priceCurrency` →
  `Instrument.of(base, quote)` dentro de `try` (descarte silencioso si no encaja).
- **Sin** `streamCandles` y sin `webSocket` en las opciones.

### 3.2 Errores

- `getJson` ya traduce red/HTTP/no-JSON a `MarketDataError`; `describeErrorBody` lee
  `{code, message}` de la API (`message` es el texto legible).
- Respuesta 200 con `data` que no es array → `MarketDataError('Se esperaba un array de velas')`.

### 3.3 Registro y UI

```ts
// providerId.ts
export type ProviderId = 'binance' | 'bybit' | 'bitget' | 'simplefx'
export const PROVIDER_IDS = ['binance', 'bybit', 'bitget', 'simplefx']

// providerRegistry.ts
simplefx: { label: 'SimpleFX', requiresApiKey: false, create: (o = {}) => new SimpleFXProvider({ apiKey: o.apiKey }) }
// createProviders: simplefx: PROVIDER_REGISTRY.simplefx.create({ apiKey: keys.simplefx })
```

- El selector de proveedor itera `PROVIDER_IDS` ⇒ la UI lo ofrece sin más cambios; la pista de
  clave dirá «funciona sin clave» (`requiresApiKey: false`).
- `ProviderKeys`, `providerChoice` y `providerKeys` son genéricos sobre `ProviderId` ⇒ sin cambios.

### 3.4 Churn conocido en tests (valores, no lógica)

| Fichero                                               | Cambio                                                                                                 |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `test/domain/providers/providerId.test.ts`            | `['binance','bitget','bybit']` → + `'simplefx'` (dos aserciones)                                       |
| `test/components/molecules/DataControls.test.tsx:248` | `['Binance','Bybit','Bitget']` → + `'SimpleFX'`                                                        |
| `test/api/providerRegistry.test.ts`                   | Genérico (itera `PROVIDER_IDS`): **cubre solo** — y fallaría si `createProviders` no lo añade          |
| `test/components/pages/App.test.tsx`                  | `createProviders` de test inyecta 3 ids; ningún test selecciona SimpleFX ⇒ sin cambios (revisar en T3) |

## 4. Alternativas descartadas

| Alternativa                                     | Por qué se descarta                                                                                          |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Usar `rest.simplefx.com` (el de la spec)        | **404** en `/api/v3/candles` en vivo (2026-12-23)                                                            |
| Exigir API key                                  | Los endpoints de datos son públicos (`security: []` + verificado); exigirla añadiría fricción sin aportar    |
| Implementar `streamCandles` con el WS de quotes | Emite bid/ask, no velas: no encaja con el contrato (y aggregar velas desde quotes es otro plan)              |
| Mapear stocks `BAC.US` → `BAC/USD`              | Requeriría cambiar el modelo `Instrument` (puntos, mercados) — alcance mucho mayor que «un proveedor simple» |
| `pageSize = 1000` (como los demás)              | El tope real es 10000: más páginas sin necesidad (`countLimit` verificado)                                   |
| `countLimit` consultado en cada arranque        | Coste extra y el valor es estable; se hardcodea con la referencia del plan (patrón de los otros proveedores) |

## 5. Rondas TDD

Convención: rojo → verde → `pnpm test && pnpm typecheck && pnpm format:check && pnpm imports:check`.

- **T1 — Proveedor** (`test/api/simplefx/simplefxProvider.test.ts`, espejo de `bitgetProvider.test.ts`):
  - `getCandles` construye la URL (`symbol`, `cPeriod` en segundos, `timeFrom`/`timeTo` en segundos,
    `limit` = `candleLimitForRange` con `pageSize = 10000`);
  - sin `range` → se omiten `timeFrom`/`timeTo` (la API devuelve las recientes);
  - mapeo: `time` segundos → ms, `size` → `volume`; filas no válidas se descartan; todas
    inválidas → `MarketDataError`; `data` no array → `MarketDataError`; `code !== 200` → error con
    `message`; `data: []` (símbolo inexistente) → `[]` sin lanzar;
  - errores de red/HTTP → `MarketDataError` (vía `getJson`, con `describeErrorBody` leyendo `message`);
  - `listInstruments`: `BTCUSD` + `priceCurrency USD` → `BTC/USD`; `BAC.US` → descartado; JSON
    malformado → `MarketDataError`.
- **T2 — Identidad/registro**: `providerId.test.ts` (+`simplefx` en las dos listas) y
  `providerRegistry.test.ts` (genérico: `Object.keys(PROVIDER_REGISTRY)` = `PROVIDER_IDS`,
  `createProviders` devuelve las cuatro entradas, `requiresApiKey === false` para simplefx).
- **T3 — UI**: `DataControls.test.tsx` (selector con `['Binance','Bybit','Bitget','SimpleFX']`) +
  caso en `App.test`: elegir SimpleFX en el selector ⇒ la descarga pasa por `SimpleFXProvider`
  (URL `candles-core.simplefx.com`) — mismo molde que «elegir Bybit muestra sus activos…».
- **T4 — Documentación** (§9).

## 6. Invariantes

- **Sin API key** para datos; la UI no pide clave (`requiresApiKey: false`).
- El contrato `MarketDataProvider` no cambia (clase nueva que lo implementa; `streamCandles`
  sigue siendo opcional).
- Pasan por `candleLimitForRange` + `normalizeCandles` ⇒ mismos topes y misma depuración de filas
  que el resto (paginación y anti-futuro del plan `window-pagination-plan.md` intactos).
- Sin cambios en `storage/` (claves por proveedor ya genéricas) ni en el resto de `domain/` ⇒
  `domain-diagram.md` sin cambios; `proyectstate.md` sí.
- Tests sin red: respuestas fixtureadas con `fetch` falso (patrón de los otros tres).

## 7. Riesgos conocidos

- **`size` es volumen de broker CFD** (unidades/contratos), no spot del exchange: coherente en sí,
  **no comparable** entre proveedores (documentar en `proyectstate`).
- **Hosts partidos** (velas en `candles-core`, catálogo en `simplefx.com`, spec en `rest`): si
  SimpleFX reorganiza sus endpoints, falla con 404 traducido a `MarketDataError` visible en la UI.
- **Rate limit de velas no documentado**: la spec solo limita `/accounts` (1/5 min); exponen
  `Retry-After`, por si aparece un 429 → hoy `getJson` lo traduce a error legible.
- **Catálogo parcial**: 113 de 1042 instrumentos; el resto (stocks/CFDs con punto) se descarta.
- `instruments.json` pesado (1,7 MB) → ya lo amortiza el caché de catálogo de 24 h
  (`multi-provider-plan.md` D4).
- **Churn de valores en tests** (§3.4): son aserciones de listas, no de lógica.

## 8. Fuera de alcance (v2+)

- Cuentas, órdenes y autenticación (`POST /api/v3/auth/key` + bearer).
- Feed en vivo: emular velas desde el WS de quotes o encontrar un stream de klines.
- Instrumentos con punto (`BAC.US`, `AAPL.US`) ⇒ exige ampliar `Instrument`.
- Consultar `countLimit` dinámicamente; TFs de segundos (no existen en `CandlePeriods`).

## 9. Documentación al terminar

- `docs/proyectstate.md`: sección nueva «Plan: proveedor SimpleFX (completa, AAAA-MM-DD)» con la
  tabla de módulos, la nota sobre el volumen CFD y la ausencia de feed en vivo.
- Este plan: estado _implementado_ + notas (T1…T4 y deltas).
- `pnpm format` (Markdown incluido) y los cuatro comandos de AGENTS.md en verde; `pnpm docs:check`.
- Mensaje de commit sugerido (AGENTS.md §Git: no se hace commit):
  `feat: add SimpleFX as market data provider`

## 10. Notas de implementación

**T1…T4 completados con TDD (2026-12-23)** — `pnpm test && pnpm typecheck && pnpm format:check &&
pnpm imports:check` en verde (**1910 tests**, 134 ficheros; **+18** de este plan).

- **T1 — Proveedor** (`test/api/simplefx/simplefxProvider.test.ts`,17 tests): URL y parámetros,
  los seis `cPeriod`, rango en segundos (y extremo suelto), `time`→ms/`size`→volume, `data: []` sin
  lanzar, envoltorio/`code`, filas inválidas, HTTP y red vía `getJson`, catálogo (derivación y
  descarte) y JSON ilegible.
- **T2 — Identidad/registro**: `providerId.test` (+`simplefx` en las dos listas) y
  `providerRegistry.test` (genérico: cubre solo y fallaría si `createProviders` no lo añade).
- **T3 — UI**: selector con `['Binance','Bybit','Bitget','SimpleFX']` y **E2E** en `App.test`:
  elegir SimpleFX → catálogo derivado de `instruments.json` (`BTCUSD` + `USD` → `BTC/USD`) y
  descarga contra `https://candles-core.simplefx.com/api/v3/candles`, con estado «descargadas».
- **T4 — Documentación**: `proyectstate.md` y este plan.

Dos deltas respecto al borrador:

1. **No se envía `limit`**: el borrador (T1) preveía `candleLimitForRange(...)`, pero la API solo
   admite `symbol`, `cPeriod`, `timeFrom` y `timeTo` ⇒ el tope lo impone ella (`countLimit` = 10000) y el troceado sigue siendo de `windowFetch` con `pageSize`. Comentario en el código.
2. **Churn de `createProviders` mayor del previsto**: los dobles de test tipados como
   `Record<ProviderId, MarketDataProvider>` exigían el cuarto id en **cuatro** sitios
   (`App.test.tsx` ×3 y `providerCalls.test.tsx`), no solo en los que preveía §3.4.
