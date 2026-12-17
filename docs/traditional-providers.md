# Estudio: proveedores de activos tradicionales (acciones, índices, forex, commodities)

> **Fecha: 2026-12-08.** Complementa [`providers.md`](./providers.md) (estudio general de APIs
> gratuitas) con el filtro real de Train2Trade y una **verificación empírica en vivo** de los
> candidatos sin API key. Fuente de requisitos: [`architecture.md`](./architecture.md) (§2 Market
> Data); infraestructura existente: [`plans/multi-provider-plan.md`](./plans/multi-provider-plan.md)
> (multi-proveedor ya implementado: Binance + Bybit, catálogo por proveedor, lectura primero).
>
> **Restricciones de esta ronda (cerradas con el usuario, 2026-12-08):**
>
> 1. **Sin API keys de usuario** — misma razón por la que se eligió Binance+Bybit.
> 2. **App 100% navegador, sin backend** (§1 de `architecture.md`): todo proveedor debe superar
>    **CORS** — el navegador exige cabecera `Access-Control-Allow-Origin` en la respuesta.
> 3. Mercados: **todos, con orden de ataque recomendado** (§6).
> 4. Entrega: **análisis + hoja de ruta** (este documento); el plan de implementación vendrá
>    cuando se elija fase.

## 1. Restricciones que cortan el campo

Las tres restricciones combinadas son muy más estrechas que cualquiera por separado:

| Restricción                  | Qué elimina                                                                                                                                      |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Sin API key**              | Twelve Data, Alpha Vantage, Finnhub, FMP, Massive, Marketstack, Tiingo, EODHD, CoinMarketCap… (todos con key)                                    |
| **CORS desde navegador**     | Yahoo Finance (el mayor en cobertura), Tiingo, EODHD, el ECB XML directo                                                                         |
| **Funcione hoy, verificado** | Stooq (captcha/`Access denied` a scripts desde ~marzo 2026), IEX Cloud (cerrado en 2024), HistPrice (pese a su marketing «no key», responde 401) |

Y una cuarta restricción de **licencia** que no elimina candidatos pero condiciona el uso:
mostrar datos a usuarios de una aplicación es un derecho separado (§5 de `providers.md`). Los
candidatos sobrevivientes de esta ronda son servicios **no oficiales o de datos de referencia** —
ninguno vende «display rights» porque ninguno vende nada: su licencia real es «terms poco claros».
Eso se asume como riesgo declarado en §7.

## 2. Verificación empírica (2026-12-08)

Llamadas reales con cabecera `Origin: https://example.com` — exactamente lo que haría el navegador
de la app. `ACAO` = cabecera `Access-control-allow-origin` recibida.

### Candidatos sin key

| Endpoint probado                                | Resultado                                                                                   | Veredicto                                                          |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `api.frankfurter.dev/v2/rate/usd/eur`           | **200 · `ACAO: *`** · rate del día                                                          | ✅ **Forex viable** (ECB + 112 fuentes, 228 divisas, sin cuota)    |
| `mcp.luckyman.app/history?symbol=AAPL&range=1y` | **200 · `ACAO: *`** · OHLCV diario de 1 año                                                 | ✅ **Acciones viable con matices** (ver §3)                        |
| `mcp.luckyman.app/history?symbol=^GSPC`         | 200 · `ACAO: *` · índices (fechas con hora `14:30Z`)                                        | ✅ Índices US                                                      |
| `mcp.luckyman.app/quotes?symbols=AAPL,MSFT`     | 200 · `ACAO: *` · cotización puntual                                                        | ✅ Útil como último precio                                         |
| `mcp.luckyman.app/indices`                      | 200 · `ACAO: *` · SPX, NDX, DJI…                                                            | ✅ Catálogo de índices                                             |
| `mcp.luckyman.app/health`                       | 200 · fuentes: `yahoo: ok, cboe: error`                                                     | ⚠️ **Sin SLA; una fuente ya estaba caída**                         |
| `mcp.luckyman.app/history?symbol=BRK.B`         | **500** · `CBOE history HTTP 403 for BRK.B`                                                 | ❌ Símbolos con punto rotos                                        |
| `mcp.luckyman.app/history?…&start=…&end=…`      | 200 pero **ignora `start`/`end`** (devuelve siempre ~1 año)                                 | ⚠️ Hay que filtrar en cliente                                      |
| `mcp.luckyman.app/history?…&interval=1h`        | 200 pero **ignora `interval`** (velas diarias con `H=L`, `volume=0`)                        | ❌ **Solo diario real**                                            |
| `ai.strasmore.com/api/demo`                     | 200 · `ACAO: *` pero queries fijas (no OHLCV por símbolo)                                   | ❌ No es un proveedor de velas                                     |
| `api.tradeti.me/v1/exchanges/nyse/status`       | 200 · `ACAO: *` · horarios de 30 bolsas                                                     | ✅ **Complemento** para el problema de sesiones (§4.5)             |
| `query1.finance.yahoo.com/v8/finance/chart/…`   | 200 pero **sin `ACAO`** (CORS bloqueado en navegador; vía proxy `cors.dev` sí: 600 req/min) | ⚠️ El mejor en cobertura, pero exige proxy de terceros o backend   |
| `stooq.com/q/d/l/?s=aapl.us&i=d`                | 200 pero **página HTML de captcha**, no CSV                                                 | ❌ **Muerto para scripts** (confirmado: ya no sirve CSV a scripts) |
| `api.histprice.com/v1/bars/AAPL`                | **401** · «missing credential» (pese al marketing «no key to start»)                        | ❌ Requiere key                                                    |
| `api.frankfurter.dev/v2/rate/eur/usd` (CORS)    | `ACAO: *` confirmado                                                                        | ✅                                                                 |

### Candidatos con key (fuera de alcance, documentados por si se reconsidera)

Los seis que **sí tienen CORS** (medido por cors.dev, oct-2026) — todos exigen key:

| Proveedor         | Cuota gratis     | Datos                                    | Nota de licencia (§5 de `providers.md`)   |
| ----------------- | ---------------- | ---------------------------------------- | ----------------------------------------- |
| Alpha Vantage     | 25 req/día       | EOD + histórico, sin tiempo real gratis  | Revisar términos                          |
| Twelve Data       | 800 créditos/día | Tiempo real US + forex + crypto          | **Prohibido mostrar a usuarios en Basic** |
| Finnhub           | 60 req/min       | Tiempo real US; **histórico en premium** | Uso personal                              |
| FMP               | 250 req/día      | EOD, 5 años                              | Mostrar requiere acuerdo                  |
| Massive (Polygon) | 5 req/min        | EOD, 2 años                              | Uso individual                            |
| Marketstack       | 100 req/mes      | EOD, 1 año                               | No comercial                              |

## 3. Candidatos que sobreviven — evaluación

### 3.1 Frankfurter (forex) — el más sólido

- **Qué da:** tipos de cambio de referencia (ECB + 112 bancos centrales/oficiales), diarios,
  desde 1948, 228 divisas. `ACAO: *`, sin key, sin cuota publicada, open source (autoalojable).
- **Licencia:** uso comercial permitido en las series _blended_ (las del ECB citando al ECB);
  almacenar/cachear, sin problema.
- **Límites reales:** es **un solo precio por día** (rate de referencia, ~16:00 CET) — no hay
  OHLCV: la vela diaria resultante sería `O=H=L=C`. Servicio de referencia, no de ejecución
  (§4 de `providers.md`: «market price ≠ executable price»). Solo `1d` tiene sentido.
- **Encaje con el modelo:** perfecto — `EUR/USD` ya es el formato `BASE/QUOTE` nativo de
  `Instrument`. **Cero cambios de modelo.**

### 3.2 Luckyman (acciones/índices US) — el único sin key con OHLCV

- **Qué da:** OHLCV **diario** de acciones US e índices (`^GSPC`), cotizaciones puntuales,
  listado de índices. `ACAO: *`, sin key, sin signup.
- **Límites verificados hoy:** solo diario (`interval` ignorado), **ignora rangos de fecha**
  (siempre ~1 año → filtrar en cliente), símbolos con punto fallan (`BRK.B` → 500), una fuente
  (CBOE) ya respondía `error` en `/health`, sin documentación pública de cuotas («fair use»).
- **Naturaleza:** agregador normalizado (Yahoo + CBOE + SEC detrás, según su propia página).
  Datos **retrasados**, no tiempo real.
- **Licencia:** términos no publicados como API — asumir «uso personal, sin redistribución»
  (mismo razonamiento que Yahoo en §5). Riesgo declarado.

### 3.3 Yahoo Finance — el mejor, fuera por CORS

Cobertura insuperable sin key (acciones, ETF, índices, commodities `GC=F`, forex `EURUSD=X`,
futuros, cripto), décadas de histórico, intradía con techos de retención (1m: 7 días; 1h: 730
días). Pero **no envía `ACAO`**: desde la app solo vía **proxy CORS de terceros**
(`proxy.cors.dev`, 600 req/min por IP, sin registro) o un backend propio (rompe §1). Sus ToS
prohíben el acceso automatizado sin permiso — riesgo de bloqueo por IP, ya documentado (429
frecuentes). **Opción «mejor esfuerzo con proxy»**: viable como proveedor de último recurso,
nunca como base.

### 3.4 Descartados con motivo

| Candidato       | Motivo                                                                              |
| --------------- | ----------------------------------------------------------------------------------- |
| Stooq           | Captcha/`Access denied` a scripts desde ~marzo 2026 (verificado hoy: devuelve HTML) |
| HistPrice       | 401 pese a «no key»; además sus barras diarias de muestra tenían `volume=0`         |
| Strasmore       | Queries fijas de analítica, no velas por símbolo                                    |
| IEX Cloud       | Servicio cerrado (ago-2024)                                                         |
| Tiingo, EODHD   | Sin CORS y con key                                                                  |
| ECB XML directo | Sin CORS (Frankfurter ya hace de puente y además añade 100+ fuentes)                |

## 4. Impacto en el código — lo que hay que tocar

La infraestructura multi-proveedor (§ del plan `multi-provider-plan.md`) ya cubre registro,
`ProviderId`, catálogo persistido, lectura primero y selector de UI. **Añadir un proveedor sigue
siendo barato.** Lo que los activos tradicionales sí rompen es lo siguiente:

### 4.1 `Instrument` no representa todos los símbolos

`SYMBOL_PATTERN = /^[A-Z0-9]+$/` (dominio) admite `AAPL/USD`, `EUR/USD`… pero **no**
`BRK.B` (punto), ni `^GSPC` (acrónimo de índice con `^`), ni `GC=F` (futuro de Yahoo). Opciones:

- **(a) Ampliar el patrón** a `[A-Z0-9.^=-]` y decidir qué formas admiten `from()` — toca el
  dominio y su test espejo (cuidado: `exchangeSymbol` concatena base+quote y dejaría de ser
  fiable para cualquier símbolo que no sea «concatenación literal»).
- **(b) Símbolo «crudo» por proveedor**: `Instrument` sigue siendo el par canónico de la app
  (`AAPL/USD`), y **cada proveedor traduce** a su wire symbol (`AAPL`, `BRK.B`, `GC=F`) dentro
  de su clase — mismo patrón que hoy `exchangeSymbol` para Binance. El catálogo ya guarda
  strings canónicos; la traducción vive en el adapter.

**Recomendación: (b).** El modelo de dominio no cambia (cero riesgo para 1600 tests), la
traducción es responsabilidad del proveedor donde ya lo es. El caso «índice» necesita una quote
convencional (`^GSPC/USD`) o una convención documentada.

### 4.2 `exchangeSymbol` deja de ser universal

Los proveedores cripto actuales usan `instrument.exchangeSymbol` (concatenación). Los
tradicionales no: Yahoo/Luckyman usan el ticker tal cual; la traducción es por proveedor
(decisión 4.1b). El contrato `MarketDataProvider` **no cambia**.

### 4.3 Timeframes: la app tiene 4h, los tradicionales no

`Timeframe` expone `1m 5m 15m 1h 4h 1d`. Realidad de los candidatos:

| Proveedor   | Granularidad real                          | 4h                    |
| ----------- | ------------------------------------------ | --------------------- |
| Frankfurter | Solo `1d` (un rate/día)                    | —                     |
| Luckyman    | Solo `1d` (ignora `interval`)              | —                     |
| Yahoo       | `1m 5m 15m 30m 1h 1d` (retención limitada) | No existe `4h` nativo |

Hay que decidir **por proveedor qué timeframes declara** (hoy el contrato no lo pregunta: un
`getCandles(…, 4h)` a Frankfurter devolvería basura o error genérico). Propuesta: añadir al
contrato un `supports(timeframe)` o un `timeframes: readonly TimeframeCode[]` — cambio menor en
el contrato, en el selector de UI (deshabilitar opciones no soportadas) y en `fetchMissing`
(mensaje claro en vez de error).

### 4.4 El planificador de huecos asume mercado 24/7 (el problema serio)

`windowFetch.ts` modela el tiempo como **rejilla continua**: `uncoveredSpans` calcula huecos
`anterior + step … siguiente − step` y vuelve a pedirlos en cada pasada. Con cripto (24/7) eso
es correcto; con acciones:

- **Noches y fines de semana son huecos permanentes**: cada pasada de auto-carga re-pedirá el
  mismo tramo cerrado → el proveedor devolverá `[]` o lo poco que haya → el hueco **nunca se
  cierra** → llamadas repetidas en cada render/pan. No es un bucle infinito (una por pasada),
  pero es ruido, cuota quemada y posibles 429 (Yahoo bloquea por IP).
- **El offset de rejilla cambia con el DST**: `offset = first.time % step` se fija con la primera
  vela; las velas diarias US se sellan a la apertura de sesión (13:30Z en verano, 14:30Z en
  invierno) → tras un cambio de horario el offset real desplaza 1h y el alineamiento produce
  **costuras/falsos huecos** en `alignUp`/`alignDown`.
- **`recentRange`** («últimas pageSize velas hasta ahora») ancla al presente: con acciones,
  el último tercio del rango es fin de semana sin datos — inofensivo pero pide páginas vacías.

**Opciones (a decidir en el plan de fase):**

| Opción                          | Descripción                                                                                                                                                                                     | Coste                                                     |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| **(i) Región «sin datos»**      | El adapter marca el rango devuelto como «cerrado» y el repositorio lo registra; el planificador no re-pide lo marcado                                                                           | Medio: esquema nuevo en repo/planificador                 |
| **(ii) Calendario de sesiones** | Modelo `MarketSession` (horario + festivos por mercado) que recorta el rango pedido a lo negociable; `api.tradeti.me` (verificado, `ACAO:*`, sin key) puede alimentarlo o servir de inspiración | Alto: nuevo concepto de dominio, festivos, zonas horarias |
| **(iii) Aceptar el ruido**      | Sin cambios: se re-piden huecos cerrados; el coste son llamadas vacías por pasada                                                                                                               | Cero, pero quema cuota y arriesga 429                     |

**Recomendación: (i) primero, (ii) como follow-up.** (i) es agnóstico al mercado (también
beneficia a cripto con huecos reales) y corta el re-pedido sin modelar horarios. (ii) solo si se
quiere filtrar el rango _antes_ de pedir (mejor para cuota y para «última vela» sensata).

### 4.5 Sesiones, «último precio» y cierre de vela

- El **backtest/replay** avanza vela a vela (`MarketClock` estrictamente creciente): funciona
  con gaps — el motor nunca asume continuidad temporal. ✅ Sin cambios.
- **«¿Está abierto el mercado?»** no existe como concepto (§12A es reloj de simulación, no
  calendario). Para mostrar «mercado cerrado» o el próximo abierto: `api.tradeti.me` (30 bolsas,
  sin key, `ACAO: *`, verificado) o el modelo (ii) de §4.4. Complemento de UI, no bloqueante.
- **La vela diaria de acciones se publica con la sesión aún viva** (o al día siguiente, según
  fuente): el backtest sobre la vela «en curso» daría look-ahead. El motor ya trata toda vela
  como cerrada — conviene **anotarlo como supuesto** al alimentar de datos tradicionales (§4 de
  `providers.md`: market price vs executable price).

### 4.6 Sin API keys: infraestructura que no hace falta (todavía)

`grep apiKey|token|authorization` en `src/` → **0 resultados**. Con la restricción actual, sigue
sin hacer falta. Si algún día se relaja, el diseño mínimo es: clave en localStorage (elección de
UI, patrón `providerChoice.ts`), inyectada por el adapter vía opciones de constructor — sin
cambiar el contrato.

## 5. Qué NO cambia (los cimientos ya están)

- **Registro de proveedores / `ProviderId` / selector «Proveedor» / catálogo persistido con
  TTL / lectura primero**: ya implementado (plan `multi-provider-plan.md`). Añadir
  `FrankfurterProvider` o `LuckymanProvider` = clase en `src/api/{nombre}/` + entrada en el
  registro + `ProviderId` + tests.
- **`CandleRepository.forProvider`**: series por proveedor aisladas — acciones y cripto conviven
  sin mezclarse.
- **Backtest, replay, test-forward, estrategias**: consumen `Candle[]` ajenos al origen.
- **CSV import**: vía de escape natural para cualquier símbolo/mercado que el proveedor no cubra
  (el importador ya existe).

## 6. Orden recomendado de ataque

| Fase   | Mercado                           | Proveedor       | Por qué primero / después                                                                                                          | Precondición                                                 |
| ------ | --------------------------------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| **F1** | **Forex (spot)**                  | Frankfurter     | Modelo **cero cambios** (`EUR/USD` ya encaja), el más fiable y con licencia más clara; solo `1d`                                   | §4.3: declarar timeframes soportados (aunque sea uno)        |
| **F2** | **Acciones/índices US**           | Luckyman        | El único sin key con OHLCV; cubre el grueso del interés. Requiere filtrado de rango en cliente                                     | §4.4(i): región «sin datos» para no re-pedir fines de semana |
| **F3** | **Acciones — cobertura profunda** | Yahoo vía proxy | Histórico décadas, intradía con techos, commodities `GC=F`, forex adicional; añade **resiliencia**: fallback de F2 si Luckyman cae | Aceptar riesgo: proxy de terceros + ToS + 429                |
| **F4** | **Commodities/índices globales**  | (revisar)       | `GC=F`/`CL=F` de Yahoo cubre commodities; si se quiere más allá de US, reevaluar keys o nuevos candidatos sin key                  | Recomendación: rehacer este barrido (§7)                     |
| —      | **Futuros tradicionales**         | —               | CME sigue sin feed gratuito programático (§2C de `providers.md`) — fuera de alcance mientras                                       | —                                                            |

**Racional:** F1 prueba la tubería con el menor riesgo y el menor trabajo de modelo; F2 entrega
el objetivo principal (acciones) apoyado en el mecanismo anti-re-pedido de §4.4; F3 da
profundidad histórica y cobertura de commodities con la misma clase de adapter; F4 es una
revisión, no una implementación fija.

## 7. Riesgos y deudas abiertas

- **Servicios no oficiales como base** (Luckyman, Yahoo-via-proxy): sin SLA, sin terms claros,
  pueden cambiar/caer de un día para otro (hoy mismo `cboe: error` en `/health`). Mitigación
  estructural: **el contrato multi-proveedor permite el fallback** — si uno cae, se cambia de
  proveedor en la UI; el catálogo y las series por proveedor ya están aislados. Rehacer este
  barrido antes de cada fase (los datos de §2 caducan en semanas).
- **Licencia de «mostrar a usuarios»**: Frankfurter (OK citando fuente) y Luckyman (terms no
  publicados) son los únicos en juego. Si la app se comercializa, revisar: §5 de `providers.md`.
- **Cuota/429**: sin key no hay cuota _formal_, pero Yahoo bloquea por IP y Luckyman pide
  «fair use» — el TTL del catálogo (24h) y la región «sin datos» (§4.4i) son los dos
  amortiguadores ya previstos.
- **Símbolos no representables** (`BRK.B` hoy falla hasta en la fuente): la decisión 4.1b
  (traducción por proveedor) no arregla las fuentes que no sirven esos símbolos — filtrarlos
  del catálogo (mismo criterio que «símbolo no parseable» del plan multi-proveedor).
- **DST en velas diarias** (§4.4): costuras de 1h dos veces al año si el offset se fija con la
  primera vela — cubrir con test al decidir la opción (i)/(ii).

## 8. Próximo paso

Elegir fase (lo natural: **F1 — forex con Frankfurter**) y abrir el plan de implementación
(`docs/plans/*-plan.md`) con: contrato de timeframes (§4.3), decisión sobre región «sin datos»
(§4.4) y TDD. Este documento queda como fuente de la comparativa y de la verificación; los
resultados de §2 deben re-verificarse antes de F3/F4.
