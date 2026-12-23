# Plan: SimpleFX — catálogo completo y URL de velas configurable (CORS en producción)

> **Estado: implementado (2026-12-23)** — T1…T4 completados con TDD (ver «Notas de
> implementación» al final).
>
> **Objetivo:** dos arreglos sobre el proveedor SimpleFX (2026-12-23):
>
> 1. **Catálogo completo**: hoy solo se recuperan **113 de 1042** instrumentos (forex/crypto/
>    metales); se quiere incluir **acciones, índices, ETF y commodities** (1041).
> 2. **CORS en producción**: las velas fallan fuera de local (lista blanca de orígenes de
>    SimpleFX); la URL de velas pasa a ser **configurable por entorno** para apuntarla a un
>    **proxy same-origin** en el despliegue (decisión del usuario: Dokploy).
>
> **Fuentes (verificadas en vivo 2026-12-23 con `curl`):**
>
> - `candles-core.simplefx.com` devuelve `Access-Control-Allow-Origin` **solo** para
>   `http://localhost:*`, `http://127.0.0.1:*` y `https://app.simplefx.com`; **no** para
>   `https://localhost` ni para el despliegue en sslip.io (ni http ni https) ⇒ el navegador
>   bloquea la respuesta en producción (en local funciona porque solo permiten localhost en http).
>   `candles.simplefx.com` tiene la misma lista blanca.
> - `simplefx.com/utils/instruments.json` devuelve `ACAO: *` ⇒ **el catálogo sí funciona en
>   producción**; solo las velas necesitan proxy.
> - La API **sí sirve velas de acciones/índices**: `BAC.US` → `56.03`, `AAPL.US` → `270.87`,
>   `US30` → `48690.0`, `OIL` → `57.855` (200 con datos).
> - `instruments.json` (1042 entradas, todas `availability.SimplefxCore`): `type` = North America
>   Equities 571 · EMEA 179 · Asia-Pacific 121 · Forex 55 · Crypto 43 · Indices 20 · ETF 19 ·
>   Commodities 15 · DEPOSIT 11 · Metals 8; `ticker` existe en acciones/índices y es `null` en
>   forex/crypto; `priceCurrency` presente en todas.
>
> **Rama:** `simplefx-catalog-cors` (creada desde `main`).
>
> **Alcance de ficheros:** `src/api/simplefx/simplefxProvider.ts`,
> `src/api/providerRegistry.ts` (opcional), `src/vite-env.d.ts` (nuevo), `.env.production`,
> `.gitignore`, `README.md` (sección de despliegue) y sus tests + `docs/proyectstate.md`.
> **No** toca `src/domain/**` ni `src/storage/**` ⇒ `docs/domain-diagram.md` **no** cambia.

## 1. Contexto

### 1.1 CORS (producción)

SimpleFX usa una **lista blanca de orígenes** en los hosts de velas (misma respuesta en
`candles-core` y `candles.simplefx.com`):

| Origen probado                                                            | `Access-Control-Allow-Origin` |
| ------------------------------------------------------------------------- | ----------------------------- |
| `http://localhost:5173`, `http://localhost:3000`, `http://127.0.0.1:5173` | ✓ ecoado                      |
| `https://app.simplefx.com`                                                | ✓ ecoado                      |
| `https://localhost:5173`                                                  | ✗ sin ACAO                    |
| despliegue sslip.io (http y https)                                        | ✗ sin ACAO                    |

No hay forma documentada de registrar un origen (su documentación solo habla de API keys y
whitelist de IP, y las velas no usan key). `simplefx.com/utils/instruments.json` sí devuelve
`ACAO: *` ⇒ **el catálogo no necesita proxy**.

### 1.2 Catálogo

`listInstruments` actual solo deriva `BASE/QUOTE` cuando `symbol` **termina en `priceCurrency`**
⇒ 113 (forex/crypto/metales). Se descartan las **890 con punto** (`BAC.US`, `AAPL.US`) y las
**39** restantes (`US30`, `UK100`, `OIL`…), que son justo las que el usuario echa de menos. La API
sí les sirve velas (§Fuentes), así que el filtro es nuestro.

Codificación propuesta (sin tocar el dominio):

| Entrada                    | `BASE/QUOTE` | Cómo se reconstruye el symbol SimpleFX         |
| -------------------------- | ------------ | ---------------------------------------------- |
| `BTCUSD` + `USD` (regla A) | `BTC/USD`    | `base + quote` = `BTCUSD` ✓                    |
| `EURUSD` + `USD` (regla A) | `EUR/USD`    | `base + quote` ✓                               |
| `BAC.US` + `USD` (regla B) | `BAC/USD`    | **mapa** → `BAC.US` (no derivable: `BACUSD` ✗) |
| `US30` + `USD` (regla B)   | `US30/USD`   | **mapa** → `US30`                              |
| `UK100` + `GBP` (regla B)  | `UK100/GBP`  | **mapa** → `UK100`                             |

- **Regla A**: `symbol` termina en `priceCurrency` ⇒ base = symbol sin la quote (actual).
- **Regla B**: si no ⇒ base = symbol **sin el sufijo `.MERCADO`** (`BAC.US` → `BAC`), quote =
  `priceCurrency`.
- **Colisión**: solo una en todo el catálogo — `A.US` (acción) y `AUSD` (par) codifican ambas a
  `A/USD`. Regla determinista: **gana la forma canónica** (la que cumple la regla A, `AUSD`) y la
  otra se descarta ⇒ **1041 instrumentos**.
- Como `base + quote` **no** reconstruye `BAC.US` ni `US30`, el proveedor lleva un **mapa
  `Instrument → symbol`** poblado por `listInstruments`, con fallback a `base + quote` (correcto
  para forex/crypto aunque el catálogo no haya cargado).

## 2. Decisiones

| #   | Decisión                | Elección                                                                                                                                                                                                                                          | Origen  |
| --- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| D1  | Catálogo                | **Todos** los instrumentos (1041 tras la colisión), incluidos `ShowOnly`/`CloseOnly`/`DEPOSIT`                                                                                                                                                    | Usuario |
| D2  | Codificación            | Regla A (termina en la quote) y regla B (sufijo `.MERCADO` quitado); colisión → gana la forma canónica (`AUSD` sobre `A.US`), documentada                                                                                                         | Plan    |
| D3  | Símbolo en `getCandles` | Mapa `Instrument.toString() → symbol` dentro del proveedor (poblado por `listInstruments`) con **fallback** `base + quote`                                                                                                                        | Plan    |
| D4  | Carrera de arranque     | Si el mapa **nunca** se cargó y la clave no está, `getCandles` carga `instruments.json` **una vez** (promesa compartida) y reintenta; si ya se cargó y falta la clave ⇒ fallback sin volver a cargar                                              | Plan    |
| D5  | URL de velas            | `baseUrl` por defecto = `import.meta.env.VITE_SIMPLEFX_BASE_URL ?? 'https://candles-core.simplefx.com'`. En **producción** `.env.production` la fija a `/sfx` (proxy same-origin); en desarrollo queda vacía ⇒ host directo (localhost permitido) | Usuario |
| D6  | Proxy                   | **Fuera del repo**: se documenta la config (nginx y Traefik) en `README.md`; la app solo pide rutas relativas. Solo las **velas** necesitan proxy (el catálogo es `*`)                                                                            | Usuario |
| D7  | Tipado del env          | `src/vite-env.d.ts` con `ImportMetaEnv` (hoy no existe ningún `import.meta.env` en `src`)                                                                                                                                                         | Plan    |
| D8  | Sin cambios de dominio  | `src/domain/**` y `src/storage/**` intactos ⇒ `domain-diagram.md` sin cambios; `proyectstate.md` sí                                                                                                                                               | Plan    |

## 3. Diseño

### 3.1 Catálogo (`listInstruments`)

```ts
/** symbol + priceCurrency → `[base, quote]`; `null` si no hay forma representable. */
function splitSymbol(symbol: string, quote: string): [string, string] | null {
  if (quote === '' || symbol.length <= quote.length) return null
  if (symbol.endsWith(quote)) return [symbol.slice(0, symbol.length - quote.length), quote]
  // Acciones/índices: `BAC.US` → `BAC`; `US30` → `US30`.
  const dot = symbol.indexOf('.')
  return [dot > 0 ? symbol.slice(0, dot) : symbol, quote]
}
```

- Itera el mapa, construye `Instrument` en `try` (descarte silencioso si no es representable),
  **resuelve colisiones** (misma `BASE/QUOTE` → se queda con la que cumple la regla A; si ambas
  la cumplen, la primera) y **rellena el mapa** de símbolos (`instrument.toString() → symbol`).
- `tradingState`/`type` **no** filtran (D1).

### 3.2 Símbolo en `getCandles`

```ts
private symbols = new Map<string, string>()   // "BAC/USD" → "BAC.US"
private catalogLoaded = false                 // o promesa en vuelo

private async symbolOf(instrument: Instrument): Promise<string> {
  const mapped = this.symbols.get(instrument.toString())
  if (mapped !== undefined) return mapped
  if (!this.catalogLoaded) await this.loadCatalog()   // una sola vez, promesa compartida
  return this.symbols.get(instrument.toString()) ?? instrument.exchangeSymbol
}
```

- `loadCatalog()` es la misma lectura que usa `listInstruments` (compartida, dedupe en vuelo).
- Forex/crypto siguen resolviendo con `base + quote` **sin** catálogo (los tests actuales no
  cambian de significado).

### 3.3 URL por entorno

```ts
// simplefxProvider.ts
const DEFAULT_BASE_URL = 'https://candles-core.simplefx.com'

function envBaseUrl(): string {
  const configured = import.meta.env.VITE_SIMPLEFX_BASE_URL
  return configured === undefined || configured === '' ? DEFAULT_BASE_URL : configured
}
// constructor: this.baseUrl = options.baseUrl ?? envBaseUrl()
```

- `.env.production` (committeado; sin secretos) ⇒ `VITE_SIMPLEFX_BASE_URL=/sfx`.
- `.gitignore` necesita la excepción `!.env.production` (hoy ignora `.env.*`).
- El constructor sigue mandando en tests (`baseUrl` explícito, como ahora).

### 3.4 Proxy en el despliegue (fuera del repo)

`/sfx/*` → `https://candles-core.simplefx.com/*` **quitando el prefijo**. Ejemplos en
`README.md`:

```nginx
# nginx
location /sfx/ {
  proxy_pass https://candles-core.simplefx.com/;   # la barra final quita /sfx
  proxy_set_header Host candles-core.simplefx.com;
}
```

```yaml
# Traefik (Dokploy) — middleware StripPrefix + servicio externo
http:
  middlewares:
    sfx-strip:
      stripPrefix:
        prefixes: ['/sfx']
  services:
    sfx:
      loadBalancer:
        servers:
          - url: 'https://candles-core.simplefx.com'
```

Nota: Vite inyecta `VITE_*` **en tiempo de build** ⇒ la variable debe estar disponible en la fase
de build de Dokploy (o usar el `.env.production` committeado, que es la opción por defecto aquí).

## 4. Alternativas descartadas

| Alternativa                                          | Por qué se descarta                                                                          |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Puntos en la base (`BAC.US/USD`)                     | Requeriría relajar `Instrument` (dominio) y **aun así** no cubriría `US30`/`OIL` (sin punto) |
| Mapa sin fallback / con recarga en cada fallo        | Rompería forex/crypto sin catálogo y repetiría 1,7 MB en cada fallo                          |
| Proxy CORS de terceros (corsproxy, allorigins)       | Dependencia externa, límites y datos pasando por un tercero                                  |
| Servidor + proxy dentro del repo                     | Opción no elegida por el usuario (prefiere el proxy en Dokploy)                              |
| Pedir a SimpleFX el origen                           | Opción no elegida (sin SLA); se puede hacer en paralelo fuera de este plan                   |
| Excluir `ShowOnly`/`CloseOnly`/`DEPOSIT`             | Opción no elegida: el usuario quiere **todo** el catálogo                                    |
| Usar `candles.simplefx.com` en vez de `candles-core` | Misma lista blanca (probado): no arregla nada                                                |

## 5. Rondas TDD

Convención: rojo → verde → `pnpm test && pnpm typecheck && pnpm format:check && pnpm imports:check`.

- **T1 — Catálogo** (`test/api/simplefx/simplefxProvider.test.ts`): regla A (actual), regla B con
  punto (`BAC.US` → `BAC/USD`), regla B sin punto (`US30` → `US30/USD`, `UK100` → `UK100/GBP`),
  colisión `A.US`/`AUSD` → un solo `A/USD` (gana la canónica), símbolo sin `priceCurrency` →
  descartado, y el recuento de los casos.
- **T2 — Símbolo**: `getCandles` usa el mapa (`symbol=BAC.US` en la URL tras cargar el catálogo),
  fallback `base + quote` sin catálogo (`BTC/USD` → `BTCUSD`, tests actuales intactos), carga
  perezosa (una sola petición de `instruments.json` para dos `getCandles` concurrentes) y «ya
  cargado y sin clave» ⇒ fallback **sin** volver a pedir el catálogo.
- **T3 — Env**: con `vi.stubEnv('VITE_SIMPLEFX_BASE_URL', '/sfx')` el proveedor pide
  `/sfx/api/v3/candles`; sin la variable ⇒ el host directo (y el `baseUrl` explícito del
  constructor sigue ganando).
- **T4 — Documentación**: `README.md` (sección «Despliegue» con el proxy y la variable),
  `.env.production` + `.gitignore`, `proyectstate.md` y notas en este plan.

## 6. Invariantes

- `src/domain/**` y `src/storage/**` intactos ⇒ `domain-diagram.md` sin cambios.
- Forex/crypto **siguen funcionando sin catálogo** (fallback `base + quote`); ningún test actual
  cambia de significado.
- La URL por defecto **sin env** es la actual (`candles-core`) ⇒ local y CI sin cambios.
- El E2E «elegir SimpleFX descarga contra candles-core» sigue verde (el env no está en tests).
- Catálogo cacheado 24 h (plan `multi-provider-plan.md` D4): la carga perezosa solo ocurre en el
  primer `getCandles` de un símbolo no resuelto.

## 7. Riesgos conocidos

- **El proxy vive fuera del repo**: hasta que se configure en Dokploy, producción sigue sin velas
  (README documenta los dos ejemplos). Si el despliegue cambia de proxy, hay que repetirlo.
- **Vite inyecta `VITE_*` en build**: si alguien buildea sin `.env.production` (p. ej.
  `vite preview` local con modo producción) las velas irían a `/sfx` y darían 404 ⇒ vaciar la
  variable en local (`VITE_SIMPLEFX_BASE_URL=`) lo restaura; documentado.
- **Tamaño del catálogo**: 1041 opciones en el datalist (ya caché 24 h; el datalist es
  buscable). Un `instruments.json` de 1,7 MB se pide como mucho dos veces por sesión.
- **Colisión `A/USD`**: se descarta `A.US` (acción) en favor de `AUSD` (par) — un instrumento
  menos, determinista y documentado.
- **Carga perezosa**: el primer `getCandles` de una acción en frío añade una petición al catálogo
  (1,7 MB, cacheado por el navegador y por nosotros).

## 8. Fuera de alcance (v2+)

- Servidor/proxy dentro del repo (opción no elegida).
- Petición a SimpleFX para añadir el origen a su lista blanca.
- Filtrado por `type`/`tradingState` (hoy se incluye todo, D1).
- Feed en vivo de SimpleFX (sigue sin `streamCandles`).

## 9. Documentación al terminar

- `README.md`: sección **Despliegue** (variable `VITE_SIMPLEFX_BASE_URL`, ejemplos nginx/Traefik,
  nota de que solo las velas necesitan proxy y de que Vite la inyecta en build).
- `docs/proyectstate.md`: sección nueva con el resumen (catálogo 1041, proxy de velas) y el
  enlace a este plan.
- Este plan: estado _implementado_ + notas (T1…T4 y deltas).
- `pnpm format` (Markdown incluido) y los cuatro comandos de AGENTS.md en verde; `pnpm docs:check`.
- Mensaje de commit sugerido (AGENTS.md §Git: no se hace commit):
  `feat: serve the full SimpleFX catalog and make the candles URL configurable`

## 10. Notas de implementación

**T1…T4 completados con TDD (2026-12-23)** — `pnpm test && pnpm typecheck && pnpm format:check &&
pnpm imports:check` en verde (**1918 tests**, 134 ficheros; **+8** de este plan).

- **T1 — Catálogo**: `splitSymbol` con las dos reglas (canónica y sufijo `.MERCADO`) y colisión
  resuelta en `readCatalog` (gana la canónica); tests de codificación (`BAC.US`, `US30`,
  `UK100`, `AAPL.US`, `OIL`) y de la colisión `A.US`/`AUSD`.
- **T2 — Símbolo**: `getCandles` intenta `base + quote` y, si la respuesta sale vacía, carga el
  catálogo **una vez** (promesa compartida por instancia) y reintenta con el symbol del mapa;
  tests de «pares sin catálogo», «reintento con `BAC.US`», «una sola petición de catálogo» y
  «catálogo fallido ⇒ fallback sin lanzar».
- **T3 — Entorno**: `defaultBaseUrl()` lee `VITE_SIMPLEFX_BASE_URL` (vacía o ausente ⇒ host
  directo) con `src/vite-env.d.ts`; tests con `vi.stubEnv('/sfx')` ⇒ `/sfx/api/v3/candles` y sin
  variable ⇒ `candles-core`.
- **T4 — Documentación**: `README.md` (sección **Despliegue** con nginx y Traefik),
  `.env.production` + excepción en `.gitignore`, `proyectstate.md` y este plan.

Dos desviaciones del borrador (ambas a mejor):

1. **Trigger del reintento**: el D4 decía «si el mapa nunca se cargó y la clave no está»; la
   implementación lo hace sobre la **respuesta vacía** — se intenta primero `base + quote` y solo
   si sale vacío se consulta el catálogo. Así **los pares nunca pagan el catálogo** (una
   petición de 1,7 MB menos por sesión en el caso normal) y el caso de carrera de arranque queda
   cubierto: el reintento ocurre dentro de la misma llamada.
2. **Descartes**: `splitSymbol` solo rechaza bases vacías (no `symbol.length <= quote.length`),
   que se descartaba `OIL`/`US30` por tener la misma longitud que la quote; el test antiguo de
   «descarta los stocks con punto» se reescribió para el nuevo contrato (ahora se descartan solo
   los symbols **sin `priceCurrency`** o con la quote vacía).

Detalle de tests: los cuatro tests de URL devuelven una vela en la primera respuesta para que se
observe el camino rápido (sin catálogo); el test de «data vacío» sigue devolviendo `[]`.
