# Estado del proyecto

> Resumen de implementado y lo pendiente. Fuente de verdad de requisitos: [`architecture.md`](./architecture.md)
> (arquitectura y fases) y [`refactors-no-realizados.md`](./refactors-no-realizados.md) (refactors aplazados).
>
> Última actualización: 2026-12-19 — `pnpm test && pnpm typecheck && pnpm format:check &&
pnpm imports:check && pnpm docs:check` en verde (**1833 tests**, 130 archivos) y `pnpm build`
> compila sin errores: **contador de cierre de vela** (plan
> [`plans/candle-close-countdown-plan.md`](./plans/candle-close-countdown-plan.md)): chip HTML
> **junto a la etiqueta del precio actual** (eje derecho, mismo color que la etiqueta) con el
> tiempo hasta el cierre del **periodo actual de reloj** — `mm:ss` / `H:mm:ss` / `Dd H:mm:ss`;
> se recalcula con un tick de1 s + cambios de velas y de `win.range`, solo en la **pestaña
> Gráfico** (`MainArea → ChartView → CandleChart` con `timeframe` opcional); replay y
> test-forward se quedan sin contador. **auto-fetch anclado a la ventana actual** (plan
> [`plans/anchored-window-fetch-plan.md`](./plans/anchored-window-fetch-plan.md)): reportado
> «llamadas consecutivas a la api hasta llegar a la fecha actual» al abrir tras días sin usar a
> 1m — el auto-fetch puenteaba desde la **última vela persistida hasta hoy** página a página.
> Ahora, con el rango **llegando al presente**, solo se pide **la última `pageSize` velas
> ancladas a hoy** (`clampToRecentWindow`); los rangos **históricos** (zoom/paneos a regiones
> viejas, datos de la sesión anterior) se siguen pidiendo **enteros** y el **botón «Descargar»
> con fechas no cambia** — el resto del hueco se rellena «al acercarse» (D5 revisado).
> **alertas en segundo plano** (plan
> [`plans/alerts-background-plan.md`](./plans/alerts-background-plan.md)): con **alertas
> activas el feed WS sigue vivo** aunque la pestaña esté oculta o el foco esté en otra
> aplicación (`enabled = liveEnabled || alertas activas`) y las alertas se evalúan **en el
> mensaje del stream**, antes del coalescer (los timers se throttlean en2º plano, los eventos
> de red no); el coalescer se estira a **10 s con la página oculta** (1 s a la vista) y al
> volver a visible la ventana activa se **re-sincroniza** con `reload()` (0 llamadas de red si
> la serie está completa). Sin alertas, el comportamiento del feed es el actual. **alertas de precio** (plan
> [`plans/price-alerts-plan.md`](./plans/price-alerts-plan.md)): **clic derecho en el chart →
> menú contextual → «Añadir alerta al precio del cursor»**; las alertas viven por `par:proveedor`
> (`ui:alert-state:…`) y se evalúan con **cada precio nuevo** de la serie (tick del feed,
> descarga o import — la primera pasada solo fija el precio base): al cruzarlas, **notificación
> del navegador + estado en la lista** (sección «Alertas» del sidebar, con Borrar/Rearmar) y
> línea discontinua en el chart mientras están activas. Entidad `PriceAlert` en dominio
> (`alerts/`, con `crossesAlert` de cruce en cualquier dirección). **Estado del chart por par y proveedor** (plan
> [`plans/pair-chart-state-plan.md`](./plans/pair-chart-state-plan.md)): **indicadores, cajas
> (incluidas posiciones) y rangos se persisten por `par:proveedor`** (`ui:pair-state:BTC/USDT:
binance`) mientras par/pestaña/perfiles FRVP/estilos siguen en la sesión global
> (`ui:chart-state`, cuyo parser ya ignora el contenido — el blob v1 se reinterpreta como sesión,
> **sin migración**); al cambiar de par o proveedor, **el chart se limpia y recupera lo del
> destino** (efecto en `App` → `onPairChange` + `setVisibleRange`), y el escritor hace **flush
> síncrono antes de cada cambio** para no perder lo de <300 ms. El guard `rangePair` quedó
> subsumido por la clave. **API key de usuario y feed en vivo por WebSocket** (plan
> [`plans/live-feed-plan.md`](./plans/live-feed-plan.md)): el usuario guarda su **key por
> proveedor** (campo enmascarado en Datos, blob en `ui:provider-keys`, inyectada por el registro
> de fábricas `PROVIDER_REGISTRY`/`createProviders`) y, con la pestaña Gráfico activa y la página
> visible, la **vela en curso se actualiza en vivo** por el canal kline de Binance/Bybit (~1 Hz,
> sin key — sus datos y WS son públicos): `streamCandles?` es una capacidad **opcional** del
> contrato con reconexión por backoff (1 s → 30 s), y el hook `useLiveFeed` encamina cada tick
> por el camino uniforme `save + reload` **coalescidos a ≤ 1/s** — replay/test-forward no
> suscriban (anti-futuro intacto). **Multi-proveedor de datos** (plan
> [`plans/multi-provider-plan.md`](./plans/multi-provider-plan.md)): el usuario elige el
> **proveedor** (selector «Proveedor» en Datos, persistido en `ui:market-provider`, por defecto
> Binance) y ve **sus activos** — `MarketDataProvider` gana `id` + `listInstruments()`, el catálogo
> por proveedor se persiste en IndexedDB y se **lee primero** (TTL 24 h con refresh en segundo
> plano) —; las velas pasan a estar **claveadas por proveedor** (`forProvider(id)` acota la vista,
> store `candlesByProvider` v2 **sin migración**: lo legado queda intacto y sin leer) y el lote
> inicial es **Binance + Bybit** (BybitProvider nuevo: kline V5 con intervalos mapeados e
> `instruments-info` paginado). Las sugerencias del instrumento son `catálogo ∪ almacenados` (las
> fijas solo si no hay nada). **Refresco de la vela límite** (windowFetch): cuando hay hueco real, la
> petición arranca en la última vela conocida en vez de la siguiente — se re-pide por si se
> descargó como barra en curso (cierre provisional) y el upsert la completa; sin hueco no pide
> nada (el fit sigue en0 llamadas). **Solo la ventana activa hace autofill** (useChartWindow): en el
> arranque únicamente la ventana de la vista activa rellena su rango persistido — las ocultas
> (replay/test-forward) piden al abrir su pestaña (`sync` con `active`), eliminando las llamadas
> duplicadas al provider (medidas y fijadas en `providerCalls.test.tsx`); el número de llamadas
> por pasada = páginas de ≤ 1000 velas del hueco real (≤ 5 en paralelo). **Sin reajuste de la
> vista al pintar datos nuevos** (CandleChart): el
> viewport solo se encaja con los primeros datos (rango persistido o `fitContent`) o al quedar
> sin velas (par/proveedor nuevo); con datos que llegan, lightweight-charts conserva el rango
> lógico y re-aplicar el rango de la ventana —que puede estar detrás del chart si el usuario se
> acababa de mover— haría saltar la vista. **Sidebar colapsable y fin del scroll de página** (UI): un conmutador en
> la cabecera del sidebar lo pliega a una tira de 36 px —el contenido se oculta con el atributo
> `hidden`, sin desmontar, y la elección se persiste en `ui:sidebar-collapsed`—, y `html/body`
> quedan con `overflow: hidden` (shell de aplicación): la página ya no hace scroll ni muestra
> la zona negra bajo la app (en pantallas estrechas se rehabilita, porque ahí el apilado sí
> necesita la página). El **zoom vertical en el eje de precios y la línea punteada del precio
> actual** (revisión 1 y 2): la rueda sobre la banda derecha se intercepta y escala el rango visible de
> precios **del panel bajo el cursor** —10 % por muesca, anclada al precio bajo el cursor,
> `deltaMode` normalizado como la librería— (`priceScaleWheel.ts`) en lugar del zoom horizontal; `lastPriceLine.ts` mantiene la
> línea del último cierre (punteada, etiqueta en el eje, color según el sentido de la vela)
> sincronizada con las velas. La **almacenamiento de velas en IndexedDB** (revisión 3): contrato
> `CandleRepository` (async) con dos proveedores intercambiables — `StorageCandleRepository`
> (localStorage, el histórico) e `IndexedDbCandleRepository` (IndexedDB, una entrada por vela,
> sin la cuota de 5 MB) — elegibles en la UI con el selector «Almacenamiento» de Datos
> (persistido en `ui:candle-store`, por defecto IndexedDB, **sin migración** de los datos
> legados). `fetchMissing` y `useMarketData` leen/guardan en async y la serie expuesta nunca
> mezcla proveedor ni par (guard con `[]` hasta que cargue la del actual).

## Qué hay

App de estrategias de trading de criptomonedas: React + TypeScript, lógica en el navegador, datos de
una API pública de exchange (Binance) y persistencia local. Existe el **dominio puro** (velas,
instrumentos, indicadores, estrategias), el **repositorio de velas**, la **capa de API**, la UI de la
Fase 1 (gráfica de velas con indicadores e importación), la **ejecución simulada de la Fase 3**
(órdenes, posiciones, portfolio, riesgo, broker y runner), el **backtesting de la Fase 4** (motor,
métricas, experimentos y panel de UI), la **simulación interactiva de la Fase 5** (motor de
reproducción compartido, replay con estados, operaciones manuales y panel con gráfico recortado) y
la **experimentación avanzada de la Fase 6** (comparación, optimización por rejilla, robustez y
persistencia de experimentos). Además, el **plan de editor de estrategias + test-forward
interactivo** (2026-11-14): modelo de estrategia completo (`PriceExpr` sin literales, reglas
compuestas AND/OR/NOT, TP/SL por toque, triggers, spec serializable validada), **persistencia de
estrategias con CRUD por UI** (editor por bloques + selector único compartido por los paneles) y
**test-forward interactivo** (puntos de confirmación aleatorios, decisiones del usuario, overrides
de TP/SL) que sustituyó por completo al split dev/eval automático. Además, la **previsualización
de estrategia**: módulo puro `strategyPreview` (velas + indicadores del draft + niveles
entrada/TP/SL/triggers evaluados en la última vela, degradación por drafts rotos, ventana ajustada
a los períodos de indicador + leyenda) y `StrategyPreviewChart`, que la pinta **en la pestaña
Gráfico mientras el editor está abierto** (se sustituye al chart normal, ampliación 2026-11-14/15).
Finalmente, el **arranque es tolerante a storage de estrategias corrupto** (2026-11-15): `list()`
omite entradas ilegibles, un aviso en el sidebar permite **repararlas sin devtools** y, si no
queda nada válido, se re-siembra la demo. Y el **Fixed Range Volume Profile** (2026-11-27): rango
dibujado con dos clics en el gráfico, histograma con POC/VAH/VAL y ajustes de TradingView (ver
[`plans/frvp-plan.md`](./plans/frvp-plan.md)). Y las **cajas dibujables** (2026-11-27): dos clics para
colocarlas, interior y contorno con color y opacidad propios de cada caja, selección con clic
(desde ahí se edita el estilo o se borran con ✕ o Supr), capa superior al resto del chart (ver
[`plans/box-drawings-plan.md`](./plans/box-drawings-plan.md)).

Y la **persistencia del estado del gráfico de análisis** (2026-11-28): ajustes de indicadores,
rango de las tres ventanas, cajas con su estilo, perfiles y ajustes FRVP, instrumento/timeframe y
pestaña activa se guardan en **un único blob `ui:chart-state`** (≈2 KB, tolerante a fallos: forma
desconocida ⇒ defaults) y se restauran al arranque (ver
[`plans/chart-persistence-plan.md`](./plans/chart-persistence-plan.md)).

Y el **redimensionado de dibujos y el anclaje en el hueco** (2026-11-28): las cajas se
redimensionan arrastrando sus 8 tiradores (4 bordes + 4 esquinas), los perfiles se **seleccionan
con un clic en el gráfico** y se redimensionan por sus extremos, y el puntero de dibujo puede
situarse **más allá de los datos** (el hueco). La escala `GapScale` es la única conversión
tiempo/precio ↔ px, compartida por el pintado, el hit test y el puntero (ver
[`plans/drawings-resize-plan.md`](./plans/drawings-resize-plan.md)).

Y la **toolbar de dibujo y las cajas de posición** (2026-11-29): un selector flotante sobre el
chart (grupo «Posición» con long/short) **sustituye a los botones del sidebar** —una sola
herramienta armada, `Escape` la desarma—, y las posiciones se crean con **un clic** (entrada bajo
el puntero, stop en el extremo visible, objetivo a ratio 1:1) y se ajustan con **tiradores de
nivel**; el panel muestra su ratio riesgo/beneficio (ver
[`plans/position-boxes-plan.md`](./plans/position-boxes-plan.md)).

Y el **almacenamiento de velas en IndexedDB con proveedor elegible** (2026-12-01, revisión 3 de
[`revision.md`](./revision.md)): `CandleRepository` es un **contrato asíncrono** con dos
proveedores intercambiables — `StorageCandleRepository` (localStorage, el histórico, su cuota de
5 MB era el límite alcanzado) e `IndexedDbCandleRepository` (IndexedDB, una entrada por vela en
la clave compuesta `[instrumento, timeframe, time]`: `put` incremental y rangos de clave sin
índices)— que la app cablea juntos en `main.tsx`. El usuario elige cuál activo con el selector
**«Almacenamiento»** de Datos (persistido en `ui:candle-store`, **por defecto IndexedDB**) y
**sin migración**: los datos legados siguen intactos en localStorage y se recuperan eligiendo
`Local (localStorage)`. Los consumidores (`fetchMissing`, `useMarketData`) leen y guardan en
async, y la serie expuesta **nunca mezcla proveedor ni par** (hasta que cargue la del actual se
expone `[]`, manteniendo el invariante anti «huecos fantasma» del render mezclado).

Y el **zoom vertical con la rueda en el eje de precios y la línea del precio actual**
(2026-12-01, revisión 1 y 2): la rueda sobre la banda derecha se intercepta en fase de capture
antes de que la librería haga su zoom horizontal y escala el **rango visible de precios del
panel bajo el cursor** —los paneles apilan su propio eje derecho (`priceScale(id, paneIndex)`):
panel 0 = velas, panel 1 = RSI—, con el mismo paso que el zoom temporal (10 % por muesca),
anclada al precio bajo el cursor —con la y **relativa al panel**, que es el espacio en que
vive `coordinateToPrice` (pasar la y del chart desplazaba el ancla del RSI y el zoom salía
como scroll + zoom)—, `deltaMode` línea/página
normalizado como la librería, y el autoscale apagado hasta el doble clic del eje
(`priceScaleWheel.ts`); fuera de la banda la rueda sigue siendo de la librería. Y una
**línea punteada** en el cierre de la última vela cargada, con etiqueta en el eje derecho y
color al alza/baja según el sentido de la última vela (igual que la leyenda), se crea con la
serie, se actualiza en su sitio con cada actualización de velas y se retira sin datos
(`lastPriceLine.ts`).

Y el **sidebar colapsable y el fin del scroll de página** (2026-12-01): un conmutador
(`‹`/`›`) en la cabecera del sidebar lo pliega a una **tira de 36 px** para dar todo el ancho
al chart; el contenido se oculta con el atributo `hidden` **sin desmontar** (secciones,
formularios y sesiones sobreviven, mismo patrón que el acordeón) y la elección se persiste en
`ui:sidebar-collapsed` (`sidebarState.ts`, fallo → expandido). Y `html/body` quedan con
`overflow: hidden`: la **página deja de hacer scroll** —al scrollear solo aparecía la zona
negra vacía bajo la app—; cada región sigue con su propio scroll (sidebar, resultados, panel de
replay) y en pantallas estrechas (`≤ 860 px`) se rehabilita el scroll de página, porque ahí el
apilado con el chart mínimo sí lo necesita.

## Estructura de componentes (Atomic Design, 2026-11-18)

`src/components/**` está organizado por capas de Atomic Design. Regla de importación: una capa
solo puede usar las inferiores; `hooks/` jamás importa componentes y `utils/` jamás importa
componentes (solo dominio).

```
src/components/
├── pages/        App (raíz de composición: hooks + los dos contenedores)
├── templates/    AppSidebar · MainArea · ChartView · ReplayView · TestForwardView
├── organisms/    paneles, resultados y gráficos (BacktestPanel, CandleChart, StrategyEditor…)
├── molecules/    DataControls · CsvImportPanel · StrategySelect · IndicatorPanel · RuleEditor · PriceExprEditor
├── atoms/        SidebarSection · MainTabs · Field · Button · Hint
├── hooks/        estado y coordinación (rebanadas de estado para los templates)
└── utils/        chartData · lineSeries · strategyPreview · backtestForm
```

- **Clasificación por rol** (no por profundidad de imports): `organisms` contienen lógica de
  dominio (experimentos, motores, charts); `templates` solo estructura/visibilidad y reciben
  datos por props; `pages/App` no conoce ningún componente de detalle.
- **Átomos de UI compartidos** (2026-11-18): `Field` (37 usos en 3 formas de marcado:
  envolvente, `htmlFor` y check), `Button` (46 usos, `type="button"` por defecto, variante
  `ghost`) y `Hint` (14 usos, clase `panel-hint`).

## Implementado

### Fase 1 — Datos y gráficos (completa)

| Módulo                                                               | Archivos                                                                                          | Tests   |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------- |
| Modelo de velas                                                      | `src/domain/candles/candle.ts`, `timeframe.ts`                                                    | 9 + 7   |
| Normalización de respuestas del exchange                             | `src/domain/candles/normalize.ts`                                                                 | 7       |
| Importación de CSV (parser puro texto → `Candle[]`)                  | `src/domain/candles/csv.ts`                                                                       | 18      |
| Modelo de instrumentos (`BTC/USDT`, internado, `exchangeSymbol`)     | `src/domain/instruments/instrument.ts`                                                            | 21      |
| Almacenamiento y consultas (contrato async + 2 proveedores)          | `src/storage/candleRepository.ts` + `storageCandleRepository.ts` + `indexedDbCandleRepository.ts` | 14 + 14 |
| **Capa de API** (`MarketDataProvider`, `BinanceProvider`)            | `src/api/**` (contrato + HTTP común en `http.ts`, Binance en `binance/`)                          | 40      |
| **Gráficos de velas + volumen + indicadores**                        | `src/components/organisms/CandleChart.tsx`                                                        | 14      |
| **UI de la Fase 1** (App, controles, importación, panel indicadores) | `src/components/*.tsx`                                                                            | 64      |

### Fase 1 — detalle de la UI

| Componente                                    | Responsabilidad                                                                                           |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `src/components/pages/App.tsx`                | Orquesta estado, repositorio y proveedor; no contiene lógica de dominio                                   |
| `src/components/organisms/CandleChart.tsx`    | `lightweight-charts`: velas, volumen overlay, líneas de indicador, leyenda OHLCV                          |
| `src/components/molecules/DataControls.tsx`   | Instrumento (con sugerencias), timeframe, proveedor de almacenamiento, rango de fechas, botón de descarga |
| `src/components/molecules/CsvImportPanel.tsx` | Lectura de `File` → `CsvCandlesImporter` → entrega de velas validadas                                     |
| `src/components/molecules/IndicatorPanel.tsx` | Activación y periodo de SMA/EMA/RSI/Mínimo (valida enteros ≥ 1)                                           |
| `src/components/utils/chartData.ts`           | Mappers puros a datos de lightweight-charts + `buildLines` + ajustes de indicador                         |

El arranque es `src/main.tsx` (fija los dos proveedores de velas — `StorageCandleRepository`
(localStorage) e `IndexedDbCandleRepository` — y `BinanceProvider`), servido por `index.html` +
`vite.config.ts`. Comandos: `pnpm dev`, `pnpm build`, `pnpm preview`.

### Fase 2 — Dominio de estrategias (completa)

| Módulo                                                                                                                                                                                                        | Archivos                                    | Tests |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ----- |
| `MarketContext` — qué ve la estrategia, sin look-ahead; vista desplazada `at(back)` (solo retrocede)                                                                                                          | `src/domain/strategies/marketContext.ts`    | 36    |
| Reglas — `CrossesAbove/Below`, `Greater/Lower`, `Equals`, `All/Any/Not` y `FirstSince` (secuencia con ancla; núcleos `Crosses`/`Comparison`/`Logical`), `resolveRef`                                          | `src/domain/strategies/rules.ts`            | 29    |
| `Strategy` + `Signal` — señales priorizadas (`RequestEntry`/`RequestAdd`/`RequestReduce`/`RequestExit`), `limitPrice` por alias, regla de invalidación (veto → `Invalidate`), versionado `name@version`       | `src/domain/strategies/strategy.ts`         | 34    |
| `StrategyInstance` — máquina de estados `WaitingForSignal → WaitingForEntryFill → WaitingForExitSignal → WaitingForExitFill`, eventos de dominio (`StrategyConfirmed`, `PositionOpened`, …), `apply`/`onFill` | `src/domain/strategies/strategyInstance.ts` | 32    |

### Indicadores (reutilizables por gráfico y estrategias)

`src/domain/indicators/` — contrato `Indicator`/`IndicatorValue` + `Sma`, `Ema`, `Rsi` (Wilder) y
`LowestLow` (mínimo `low` de los últimos x periodos), con `null` durante el calentamiento y salida
alineada con las velas. 43 tests.

### Resultado de Fase 2 cumplido

Se pueden **definir y evaluar estrategias sin ejecutar operaciones**: reglas puras, decisiones
(`request_entry`/`request_add`/`request_reduce`/`request_exit`/`none`/`invalidate`) con fracción y
precio objetivo, y ciclo de vida de la instancia con eventos. El estado `Profit`/`Loss` de
`architecture.md` (§5) se queda para Fase 3 (requiere P&L de posiciones reales/simuladas).

### Fase 3 — Ejecución simulada (completa)

Plan detallado: [`plans/fase3-plan.md`](./plans/fase3-plan.md). Sin UI (visualización, Fase 4); long-only.

| Módulo                                                                                                                                   | Archivos                                                              | Tests |
| ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ----- |
| `Order` — side/type/qty/price, transiciones `Pending → Filled/Cancelled/Rejected`                                                        | `src/domain/execution/order.ts`                                       | 24    |
| `Fill` + `ExecutionModel` (`NextOpenExecutionModel`: apertura siguiente, slippage, fee, límite tocado)                                   | `src/domain/execution/fill.ts`, `executionModel.ts`                   | 14+16 |
| `Position` (long-only) — coste unitario **con fees**, P&L realizado, `unrealizedPnl`                                                     | `src/domain/execution/position.ts`                                    | 12    |
| `Portfolio` (§8) — invariante `cash >= 0`, `equity`, exposición, realizado/comisiones acumulados                                         | `src/domain/portfolio/portfolio.ts`                                   | 14    |
| `RiskManager` (§8) — `entryQty`/`addQty`/`canAdd`, reserva de efectivo, tope de exposición, fee+slippage estimados, qty con 12 decimales | `src/domain/portfolio/riskManager.ts`                                 | 26    |
| `Broker` (interfaz §6) + `HistoricalBroker` + puerto `Account` — avance por vela, rechazos controlados, cancelación                      | `src/domain/execution/broker.ts`, `historicalBroker.ts`, `account.ts` | 16    |
| `StrategyRunner` — decide → envía orden → rellena → actualiza instancia; `ExecutionEvent[]`                                              | `src/domain/trading/strategyRunner.ts`                                | 16    |
| E2E: cruce de SMA con fees/slippage, anti look-ahead explícito y determinismo                                                            | `test/domain/trading/runnerIntegration.test.ts`                       | 4     |

**Invariante anti look-ahead** (central, testeado): en cada vela el runner primero avanza el broker
(rellena órdenes decididas antes) y después evalúa; una orden decidida en la vela N solo rellena en
N+1. Los rechazos del broker emiten `OrderRejected` y la señal viva reenvía la orden. Los eventos de
ejecución (`OrderSubmitted/Filled/Rejected/Cancelled`) se devuelven junto a los `StrategyEvent`
existentes (§12D); la máquina de estados no cambió.

**Sin ciclos entre paquetes**: `HistoricalBroker` depende del puerto `Account`
(`src/domain/execution/account.ts`, efectivo/posición/`applyFill`) en vez de `Portfolio`, con lo que
la dependencia va en un solo sentido `portfolio → execution` (ver [`domain-diagram.md`](./domain-diagram.md)).

**Resultado de Fase 3 cumplido:** una estrategia puede generar operaciones y gestionar posiciones de
forma determinista y reproducible, sin conocer backtest, replay ni React (§14). El P&L `Profit`/`Loss`
queda resuelto vía `Position`/`Portfolio` (decisión de alcance, ver plan).

### Fase 4 — Backtesting (completa)

Plan detallado: [`plans/fase4-plan.md`](./plans/fase4-plan.md). Decisiones de alcance: UI mínima (panel con
estrategia demo de cruce SMA, sin trades sobre el gráfico), 8 métricas (§9 mínimo), experimentos en
memoria (persistencia → Fase 6) y ≤ 1000 velas (sin paginación).

| Módulo                                                                                                          | Archivos                                                                                                                                                      | Tests |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `MarketClock` (§12A) — tiempo de simulación estrictamente creciente, sin `Date.now`                             | `src/domain/time/marketClock.ts`                                                                                                                              | 12    |
| `Trade` — un registro por cierre (parcial/total), pnl neto; `Σ pnl = realizedPnl`                               | `src/domain/execution/trade.ts`                                                                                                                               | 16    |
| `RecordingBroker` — decorador de `Broker`: registra órdenes y construye trades con el snapshot **previo**       | `src/domain/execution/recordingBroker.ts`                                                                                                                     | 9     |
| Métricas §9 (mínimo): Net Profit, ROI, Max DD, Sharpe, Profit Factor, Win Rate, Avg Trade, Expectancy           | `src/domain/backtest/metrics.ts`                                                                                                                              | 16    |
| `runBacktest` — ejecución automática (Portfolio + Risk + Broker + Runner + Clock), determinista                 | `src/domain/backtest/backtest.ts`                                                                                                                             | 7     |
| `Experiment` (§9/§12C) — registro completo: `name@version`, periodo, capital, ejecución y riesgo                | `src/domain/backtest/experiment.ts`                                                                                                                           | 6     |
| E2E: 8 métricas a mano e invariantes de extremo a extremo                                                       | `test/domain/backtest/experimentE2E.test.ts`                                                                                                                  | 2     |
| UI mínima: `BacktestPanel` (parámetros, métricas, trades) + `EquityChart` + mapper de equity + E2E desde la app | `src/components/organisms/BacktestPanel.tsx`, `src/components/organisms/EquityChart.tsx`, `src/components/utils/chartData.ts`, `src/components/pages/App.tsx` | 15    |

**Invariantes de fase:** anti look-ahead heredado del runner (orden de la vela N rellena en N+1);
`Σ trades.pnl = finalEquity − inicial` con posición cerrada; misma config → mismo resultado (§12C).
El Sharpe es `media/desv de retornos por vela × √(año/timeframe)` sin riesgo libre (±∞ con varianza
0; `null` con < 2 retornos o equity plano).

### Fase 5 — Simulación interactiva (completa)

Plan detallado: [`plans/fase5-plan.md`](./plans/fase5-plan.md). Decisiones de alcance: velocidad en **tiempo
real** (1× = `timeframe.ms`, presets 0.5×–3600×, clamp `[16 ms, 1 h]`), operaciones manuales por
fracción con sizing de `RiskManager` (**orden única en vuelo** global), log en panel (últimas 100
entradas) + `CandleChart` **recortado** a las velas consumidas (velas e indicadores), sin métricas
ni equity en vivo (sigue siendo trabajo del backtest) y con la demo `sma-cross` (sin editor de
estrategias).

| Módulo                                                                                                                                               | Archivos                                                                   | Tests |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ----- |
| `TradingSession` — motor de reproducción compartido (§7): stack de Fase 3 vela a vela; `findConfigProblem` se muda aquí (re-export en `backtest.ts`) | `src/domain/trading/tradingSession.ts`                                     | 11    |
| `MarketReplayEngine` — estados `ready/playing/finished`, `step`/`reset`, manuales por fracción, log por paso (§7B/§12D)                              | `src/domain/replay/replayEngine.ts`                                        | 21    |
| Velocidad `replayIntervalMs` — multiplicador en tiempo real, acotada (§7B)                                                                           | `src/domain/replay/speed.ts`                                               | 5     |
| `RecordingBroker.fills` — payload de rellenos para el log (§12D)                                                                                     | `src/domain/execution/recordingBroker.ts`                                  | +3    |
| `runBacktest` — refactor a bucle sobre `TradingSession` (mismo comportamiento, sin tocar sus tests)                                                  | `src/domain/backtest/backtest.ts`                                          | —     |
| UI: `ReplayPanel` (transporte, velocidad, manuales, log) + `App` con `replayCursor` y gráfico recortado                                              | `src/components/organisms/ReplayPanel.tsx`, `src/components/pages/App.tsx` | 16    |
| E2E: replay paso a paso ≡ backtest (motor compartido, §7)                                                                                            | `test/domain/replay/replayE2E.test.ts`                                     | 1     |

**Invariantes de fase:** anti look-ahead heredado del runner (también para manuales: orden de la
vela N rellena en N+1); **motor único** — una sesión paso a paso produce los mismos
`trades`/`equityCurve`/`events`/`finalEquity` que `runBacktest`; orden única en vuelo preserva
`Σ trades.pnl = realizedPnl` (≤ 1 fill por vela); `reset()` → mismo recorrido (§12C).

### Fase 6 — Experimentación avanzada (completa)

Plan detallado: [`plans/fase6-plan.md`](./plans/fase6-plan.md). Decisiones de alcance: **T0** corrige
`architecture.md` (el modelo real es _un experimento = una estrategia + su propio capital_, sin capital
compartido), UI mínima (3 paneles), **grid search determinista** (sin walk-forward), persistencia
en localStorage con **id determinístico** (re-ejecutar = overwrite) y optimización **sin** guardar
runs individuales.

| Módulo                                                                                                                                                         | Archivos                                                       | Tests |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ----- |
| `canonicalJson`/`strategyFingerprint`/`canonicalHash` — huella reproducible de definición y de contenido (§12C)                                                | `src/domain/strategies/fingerprint.ts`                         | 11    |
| Cierre opcional `closePositionAtEnd` + `instrument` en la config del backtest (pendiente de Fase 4)                                                            | `src/domain/backtest/backtest.ts`, `experiment.ts`             | +6    |
| `Trade.toJSON/from` — roundtrip de persistencia validado                                                                                                       | `src/domain/execution/trade.ts`                                | +3    |
| `ExperimentSnapshot` + `toSnapshot()` — id = hash del contenido **sin** id, sin orders/events                                                                  | `src/domain/backtest/experiment.ts`                            | +4    |
| `ExperimentRepository` — `Storage` inyectado, clave `experiments:<id>`, orden determinista; `CorruptedStorageError` compartido                                 | `src/storage/experimentRepository.ts`, `errors.ts`             | 8     |
| `compareExperiments`/`rankBy` + `sortByMetricDesc` como semántica única de ordenación (§9)                                                                     | `src/domain/backtest/compare.ts`, `metrics.ts`                 | 10    |
| `runOptimization` — producto cartesiano lexicográfico, cap 1000, `best`/`worst` (§13)                                                                          | `src/domain/backtest/optimization.ts`                          | 11    |
| `analyzeRobustness` — estadísticas, `plateau`, umbral y `sensitivity` (§13)                                                                                    | `src/domain/backtest/robustness.ts`                            | 11    |
| UI: `backtestForm` compartido + `ExperimentHistoryPanel` + `TestForwardPanel` + `OptimizationPanel` + auto-guardo en `App`                                     | `src/components/*.tsx`, `src/components/utils/backtestForm.ts` | 36    |
| E2E de laboratorio: backtest → snapshot → optimización → robustez → comparación (el test-forward automático se eliminó en el plan de test-forward interactivo) | `test/domain/backtest/laboratorioE2E.test.ts`                  | 4     |

**Invariantes de fase:** determinismo **extremo a extremo** (el pipeline completo del E2E se repite
idéntico, §12C); `id` estable → mismo experimento = una sola entrada; cap de rejilla avisado
**antes** de ejecutar; cada experimento opera con su propio capital (corrección T0) y la
comparación es entre experimentos.

> El test-forward automático de esta fase (`split.ts` + `testForward.ts` + `TestForwardResults`)
> fue **eliminado** por el plan de test-forward interactivo (ver abajo); su sustituto es
> `src/domain/testforward/`.

### Mejora UI — sidebar colapsable y pestañas del área principal (completa, Fases 1–3)

Plan detallado: [`plans/ui-plan.md`](./plans/ui-plan.md). Decisiones: **acordeón de secciones** en el sidebar
(`Datos` con datos/CSV/indicadores; `Experimentos` con los formularios de backtest, test-forward y
optimización + selector de estrategia; `Estrategias` con el CRUD de definiciones — añadida por el
plan de editor) con una sola abierta por defecto (`Datos`), paneles plegados **sin desmontar** (el
estado de formularios/resultados sobrevive), sección abierta persistida en
`localStorage` (`ui:sidebar-section`, fallo tolerado), y conmutador de vista **por estado** (sin
router) con **6 pestañas** en el área principal: `Gráfico · Backtest · Replay · Test-Forward ·
Optimización · Historial`. Cada experimento se divide: **formulario en la sidebar → resultados en
su pestaña** (a ancho completo, con auto-conmutación y punto indicador al ejecutar); Replay y
Test-Forward son pestañas **con el gráfico integrado** (controles + `CandleChart` recortado,
montadas en `hidden` para conservar la sesión) e Historial vive entero en su pestaña (montado en
`hidden` para conservar la selección de comparación).

| Módulo                                                                                                                   | Archivos                                                                                               | Tests  |
| ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ | ------ |
| `SidebarSection` — acordeón con `aria-expanded`/`aria-controls`; contenido con `hidden` (montado)                        | `src/components/atoms/SidebarSection.tsx`                                                              | 6      |
| `sidebarState` — sección abierta persistida con `Storage` inyectado, fallo → no-op                                       | `src/storage/sidebarState.ts`                                                                          | 5      |
| `MainTabs` — 6 pestañas (`tablist`/`tab`), indicador por pestaña con resultados                                          | `src/components/atoms/MainTabs.tsx`                                                                    | 4      |
| `BacktestResults` — métricas + equity (rejilla 2 col) + trades con scroll                                                | `src/components/organisms/BacktestResults.tsx`                                                         | 4      |
| Test-forward: formulario en sidebar (`onStart`) + sesión en su pestaña (patrón Replay)                                   | `src/components/organisms/TestForwardPanel.tsx`, `src/components/organisms/TestForwardSessionView.tsx` | 5 + 11 |
| Split optimización: rangos + cap + `onResult` / runs ordenados + robustez                                                | `src/components/organisms/OptimizationPanel.tsx`, `src/components/organisms/OptimizationResults.tsx`   | 6 + 3  |
| `App` — acordeón, 6 pestañas, auto-conmutación de los 3 experimentos, Replay/Test-Forward/Historial montados en `hidden` | `src/components/pages/App.tsx`, `src/styles.css`                                                       | 24     |

**Fases anteriores de este plan:** Fase 2 = split del backtest (`BacktestResults`) y pestañas
iniciales; Fase 1 = acordeón y persistencia. Queda fuera: mover también los formularios a sus
pestañas y cualquier router/responsive nuevo.

## Plan: editor de estrategias + test-forward interactivo (completa, 2026-11-14)

Plan detallado: [`plans/estrategias-testforward-plan.md`](./plans/estrategias-testforward-plan.md) — rondas A–I
con TDD. Decisiones clave: **precios sin literales** (solo indicadores y relaciones entre ellos,
decisión 9), reglas como **árbol arbitrario AND/OR/NOT** con validación de clase por condición
(decisión 12), **TP/SL como reglas de toque** evaluadas por el runner (sin órdenes condicionales),
**un experimento = una estrategia con su propio capital** con **selector único** compartido por los
cuatro paneles (§1.9), editor de **plantilla** (no editor libre de reglas por el usuario) y
**test-forward interactivo que sustituyó por completo** al split dev/eval con deltas.

### Cambio 1 — Modelo de estrategia, persistencia y editor

| Módulo                                                                                                                                                                                                                        | Archivos                                                           | Tests                |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | -------------------- |
| `PriceExpr` — árbol series ± * / sin literales, alias de operación (`entry`/`sl`/`tp` por contexto), builders + evaluación                                                                                                    | `src/domain/strategies/priceExpr.ts`                               | 19                   |
| `RuleSpec` árbol (`condition`/`and`/`or`/`not`/`first_since`) + `buildRule` (validación de clase y de alias de operación por contexto), operador `==`, indicador `Constant`, series builtin `close/open/high/low`             | `src/domain/strategies/spec.ts`                                    | 43                   |
| `StrategySpec` serializable + `buildStrategy`/`parseStrategySpec` + `Strategy.evaluate` ampliada (prioridad veto→SL→TP→reglas→triggers, niveles efectivos materializados) + `MarketContext.levels`/`withLevels`               | `src/domain/strategies/spec.ts`, `strategy.ts`, `marketContext.ts` | 58 (`strategy.test`) |
| `StrategyRepository` — `Storage` inyectado, id = hash de contenido, semilla demo, **invariante `name@version` → contenido único**, `nextVersion`                                                                              | `src/storage/strategyRepository.ts`                                | 23                   |
| API del editor: `seriesClasses`, `operationAliases`, `priceOperandAliases`, `ruleOperandAliases`, `compatibleClasses`                                                                                                         | `src/domain/strategies/spec.ts`                                    | (en `spec.test`)     |
| `StrategySelect` — selector único de la estrategia activa para los 4 paneles (§1.9)                                                                                                                                           | `src/components/molecules/StrategySelect.tsx`                      | 4                    |
| `StrategyPanel` — tercera sección del sidebar: lista `name@version` + huella, Nueva/Editar/Borrar, versión `max+1` conservando la anterior (enmienda 13) y validación `parse`+`buildStrategy` al guardar                      | `src/components/organisms/StrategyPanel.tsx`                       | 12                   |
| `StrategyEditor` — formulario por bloques (indicadores agrupados por clase, entrada limit/market + precio, TP/SL, triggers con `fraction`, salida y veto) + deshacer + aviso de niveles invertidos                            | `src/components/organisms/StrategyEditor.tsx`                      | 18                   |
| `RuleEditor` — árbol visual AND/OR/NOT/**first_since** (dos ranuras "desde que" y "se cumple", alta desde condición o grupo), segundo operando filtrado por clase, operador `==`, alias de operación por contexto, atajo "+c" | `src/components/molecules/RuleEditor.tsx`                          | 23                   |
| `PriceExprEditor` — expresiones en **suma de productos** (forma plana) con aviso "no editable" para árboles fuera de forma (enmienda 15)                                                                                      | `src/components/molecules/PriceExprEditor.tsx`                     | 8                    |
| Formulario compartido sin periodos (los parámetros viven en la `StrategySpec`)                                                                                                                                                | `src/components/utils/backtestForm.ts`                             | 8                    |

### Regla `first_since` — secuencia con ancla (2026-11-15)

Plan detallado: [`plans/rule-first-since-plan.md`](./plans/rule-first-since-plan.md). Habilita confirmaciones de
entrada **secuenciales**, p. ej. _"primera vela que cierra por encima de la EMA(15) a partir del
mínimo de 100 velas"_:

- **`MarketContext.at(back)`** — vista desplazada al pasado (comparte velas/series; `entry`/`sl`/
  `tp` → `null`, no tienen histórico). La memoria vive en el **historial**, no en el objeto ⇒ la
  regla sigue siendo una función pura del prefijo visible: determinista, sin look-ahead y sin estado
  que reiniciar entre corridas.
- **Operador `==`** (igualdad exacta, sin tolerancia) en las condiciones: ancla tipo `low == min100`.
- **Nodo `first_since`** (`{ kind, since, then }`): cierto solo en la **primera** vela en que `then`
  se cumple desde la última vez que `since`. Recursivo en forma, construcción y en la restricción de
  alias de operación (una rama no es una valla para colar `entry` en `entry.rule`).
- **UI**: dos ranuras etiquetadas ("desde que (ancla)" / "se cumple (primera vez)"), alta con
  `+ primera desde que` desde una condición o desde un grupo.
- Coste: O(1) si `then` es falso (lo habitual) y O(n) peor caso por evaluación ⇒ O(n²) por backtest
  con series de ≤ 1000 velas (tope de página del proveedor; mismo criterio aceptado que
  `confirmationPoints`).
- E2E: `test/domain/strategies/firstSinceE2E.test.ts` — confirmaciones `[120, 161]` sobre una serie
  sintética, entradas del runner **una vez por ancla**, anti look-ahead por prefijos y `reason`
  legible (`request_entry: firstSince(low == min100, close > ema15)`).

### Cambio 2 — Test-forward interactivo (sustituye al split dev/eval)

| Módulo                                                                                                                                                                                                                                                                        | Archivos                                              | Tests |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ----- |
| `confirmationPoints` — barrido estadoless con contexto por prefijo (entry.rule + veto + precio limitado) para los destinos de `jump`                                                                                                                                          | `src/domain/testforward/confirmationPoints.ts`        | 6     |
| `TestForwardSession` — envuelve `TradingSession` + `RecordingBroker`: `start`/`decide(take)`/`step`/`jump`/`reset`, RNG inyectado, confirmaciones de entrada **y** salida, overrides de TP/SL (manual/auto/desactivado), veto que retira la orden aceptada, log de decisiones | `src/domain/testforward/session.ts`                   | 15    |
| `TestForwardStrategy` (suprime señales → `confirmation` e inyecta overrides) + `TestForwardBroker` (rellenos notificados antes de evaluar)                                                                                                                                    | (internos de `session.ts`)                            | —     |
| `TestForwardPanel` — formulario en la sidebar: estrategia + capital/fee/slippage + **Iniciar sesión** (salto inicial aleatorio)                                                                                                                                               | `src/components/organisms/TestForwardPanel.tsx`       | 5     |
| `TestForwardSessionView` — pestaña Test-Forward (montada en `hidden`, patrón Replay): Tomar/Descartar · Cerrar/Mantener, Paso, Saltar, Reiniciar, controles TP/SL, progreso, cuenta y log                                                                                     | `src/components/organisms/TestForwardSessionView.tsx` | 11    |
| `App` — `tfSession`/`tfCursor`, gráfico cortado a la sesión activa (mutua exclusión con el replay), pestaña siempre montada                                                                                                                                                   | `src/components/pages/App.tsx`                        | (24)  |
| **Eliminado:** `backtest/split.ts`, `backtest/testForward.ts`, `TestForwardResults.tsx` + sus tests (−15); `laboratorioE2E` adaptado                                                                                                                                          | —                                                     | −16   |

**Invariantes:** anti look-ahead para la decisión del usuario (tomar/cerrar en la vela N rellena en
N+1); la instancia de las órdenes aceptadas transiciona **antes** de evaluar la vela del relleno
(broker decorado, sin hueco en SL/TP/exitRule); TP/SL y triggers se ejecutan solos; la sesión **no**
genera `ExperimentSnapshot` (decisiones humanas + `Math.random`); `reset()` → mismo recorrido con el
mismo RNG (§12C); el gráfico nunca muestra futuro de la sesión activa.

## Plan: previsualización del editor (minichart de estrategia) (completa, 2026-11-14)

Plan detallado: [`plans/strategy-preview-plan.md`](./plans/strategy-preview-plan.md) — T1…T5 con TDD.
Decisiones cerradas con el usuario: **dentro del editor** (sidebar, bajo el `<h3>`), alcance
**C — estructura configurada** (velas + indicadores + niveles; sin backtest ni decisiones: §14
mantiene el editor dentro de Strategy Design), render con **lightweight-charts** (2ª instancia
deliberada, anotada en `src/components/pages/App.tsx`). El alcance inicial "órdenes = backtest preview" se descartó
tras cuestionarlo el usuario: las órdenes dependen de capital/comisiones ajenos al editor.

| Módulo                                                                                                                                                 | Archivos                                                                                    | Tests               |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- | ------------------- |
| `buildIndicator` exportado (constructor de indicadores, existente pero privado)                                                                        | `src/domain/strategies/spec.ts`                                                             | +2                  |
| `strategyPreview` — puro: líneas (pane/color por kind, id por índice) + niveles (entrada hipotética, TP/SL con `entry`, triggers) + `note` deduplicado | `src/components/utils/strategyPreview.ts`                                                   | 22                  |
| `lineSeries` — extracción de `lineOptions` + `syncLineSeries` desde `CandleChart` (una sola fuente de sincronía)                                       | `src/components/utils/lineSeries.ts`, refactor `CandleChart`                                | 7 (+14 sin cambios) |
| `StrategyPreviewChart` — chart compacto (sin leyenda/volumen/scroll), niveles como `IPriceLine` sincronizados                                          | `src/components/organisms/StrategyPreviewChart.tsx`                                         | 10                  |
| Integración: render bajo el `<h3>`, estilos `.strategy-preview*`, anotación de la excepción de 2ª instancia                                            | `src/components/organisms/StrategyEditor.tsx`, `styles.css`, `src/components/pages/App.tsx` | +4                  |
| `CHART_COLORS.constant` — color para constantes                                                                                                        | `src/components/utils/chartData.ts`                                                         | —                   |

**Invariantes/decisiones técnicas:** sin `buildStrategy` en el preview (un draft con reglas o
nombre rotos sigue previsualizable — testeado con contraste: `buildStrategy` → lanza); cada
indicador/expresión se evalúa con try/catch individual → issue, nunca excepción; TP/SL usan
**entrada hipotética** (`entry = precio límite evaluado ?? cierre actual`) para que `entry * 1.02`
se dibuje (convención de preview, no semántica de dominio); niveles = líneas horizontales
punteadas evaluadas en la última vela (fiel a `OperationLevels`, que no tiene histórico);
`handleScale/handleScroll: false` (la rueda en la sidebar scrollea); mocks de `lightweight-charts`
añadidos a `StrategyEditor.test`/`StrategyPanel.test` (jsdom sin `ResizeObserver`); los 14 tests
de `CandleChart` pasaron en T2 sin editar aserciones (red de seguridad de la extracción).

## Ampliación (2026-11-14): superficie del preview (opción D)

**Problema**: el minichart de la sidebar (276×160px) era demasiado pequeño para leer la
estrategia. Decisiones cerradas con el usuario: **D — preview en el área principal** (mientras se
edita, la pestaña Gráfico muestra el preview **en lugar del** `CandleChart`, patrón split ya
existente en el repo) y **quitar el minichart de la sidebar** (preview único).

**Invariante recuperado**: como el preview _sustituye_ al chart normal (nunca conviven), el
invariante "una sola instancia de lightweight-charts" vuelve a sostenerse **sin excepciones** —
se retiró la anotación de excepción que añadió T4 en `src/components/pages/App.tsx`.

**Nuevo flujo de datos** (el draft vive en el editor, así que sube por la cadena):

```
StrategyEditor.onDraftChange (useEffect sobre `draft`)
  → StrategyPanel.onEditingChange (abrir: spec · cerrar: null · cambios: spec)
    → App.editingSpec (state) + auto-conmutación a Gráfico SOLO al abrir (null → spec)
      → pestaña Gráfico: editingSpec !== null ? StrategyPreviewChart : CandleChart
```

Contratos:

```ts
// StrategyEditor: + onDraftChange?: (spec: StrategySpec) => void
//   useEffect(() => onDraftChange?.(draft), [draft]) — sin buildStrategy, sin excepciones
// StrategyPanel: + onEditingChange?: (spec: StrategySpec | null) => void
//   openNew/openEdit → spec · close → null · onDraftChange del editor → reenviado
// App: const [editingSpec, setEditingSpec] = useState<StrategySpec | null>(null)
//   handleEditingChange: auto-conmuta a 'chart' SOLO en transición null → spec
//   (cambios de draft y cierre no tocan la pestaña: el usuario puede navegar
//    mientras edita; testeado)
```

- El preview usa `visible` (respeta el recorte de sesión activa), no `candles`.
- `.strategy-preview` pasa de `height: 160px` a `flex: 1; min-height: 0` (llena el área principal).
- Tests: **+8** (4 editor: notificación en cambio/deshacer/regla rota + ausencia del preview en la
  sidebar; 3 panel: emitir en abrir/cambiar/cerrar y no emitir null con error; 5 App: swap en la
  pestaña Gráfico, auto-conmutación desde otra pestaña, draft en vivo → nota, restauración al
  cerrar y no-robo de pestaña). Se retiraron 4 tests del editor que verificaban el minichart en la
  sidebar (movidos/reorientados a App) → neto +8 sobre 1026 = **1034 tests**.

## Ampliación (2026-11-15): ventana ajustada + zoom + leyenda

**Problema**: el preview repetía la ventana del chart de análisis (`fitContent` sobre hasta 1000
velas) y tenía zoom desactivado → la última vela, donde viven los niveles, era inampliable e
ilegible. Decisiones cerradas con el usuario (tras presentar 4 opciones): **A — ventana ajustada

- zoom habilitados** y **leyenda de ventana**. Se descartó "componente nuevo desde cero" (el
  render ya está ajustado; solo cambian datos e interacción).

| Decisión           | Elección                                                                                                                                                                                                                                                                                                                     |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ventana            | `previewWindow(candles, spec)`: últimas `clamp(3 × máximo período válido, 60, 300)` velas (default 120 sin períodos). Períodos inválidos de un draft a medio escribir (0/NaN/negativos) **no cuentan**. Es un **sufijo**: la última vela (donde viven los niveles) siempre está incluida.                                    |
| Cálculo vs recorte | **Trampa evitada**: las líneas se calculan sobre el historial **completo** y se recortan _después_ a la ventana. EMA/RSI tienen memoria (semilla vela 1); calcularlos sobre el trozo cortado los falsearía (calentamiento falso + valores distintos). Test específico: RSI(14) sobre 100 velas recortado ≡ `full.slice(40)`. |
| Zoom               | `handleScale/handleScroll: true` (antes false): el preview está en el área principal y la vista de gráfico no tiene scroll propio → la rueda no choca. `fitContent` solo corre cuando cambia la **ventana real** (slice memoizado por `from`/`to`), no en cada keystroke → **el zoom sobrevive al teclear** (testeado).      |
| Leyenda            | `preview.legend` = `"últimas 90 velas · SMA 30"` (driver = mayor período válido) o `"100 velas"` si la ventana cubre el rango; null sin velas. Badge `preview-legend` en la esquina superior.                                                                                                                                |
| Contrato           | `StrategyPreview` gana `window: {from, to}` y `legend: string \| null`.                                                                                                                                                                                                                                                      |

- Tests: **+11 netos** (1045 total): 7 en `strategyPreview.test` (ventana: derivación/acotado,
  default, períodos inválidos, sufijo; líneas ≡ recorte post-cálculo; leyenda ×3) y 4 en
  `StrategyPreviewChart.test` (zoom habilitado —test existente adaptado—, `setData` recortado a
  la ventana, zoom sobrevive al draft, re-encaje al cambiar período, leyenda).

**Pendiente relacionado**: posible follow-up — botón de expandir (overlay) o "últimas N velas"
si la densidad de ~1000 velas en ancho completo resulta intensa; verificar en dev el coste real
de la 2ª instancia ya no aplica (ahora es 1 instancia).

## Robustez: arranque tolerante a storage corrupto (completa, 2026-11-15)

**Incidente**: `strategies.list()` se ejecuta en un `useState` inicial de `App` → una sola entrada
corrupta en localStorage (`strategies:EMA y pivotes:1`, un spec legado sin campo `name`) lanzaba
`CorruptedStorageError` **no capturada** → React desmontaba todo el árbol → pantalla blanca;
`seedIfEmpty()` no protegía (la clave corrupta ya existía) y no había Error Boundary. El usuario
se recuperó vaciando el storage a mano.

**Análisis**: el dato no lo escribe el código actual (`save()` exige `name` vía
`parseStrategySpec` _antes_ de `setItem`, y las claves son hash-fnv1a, no `nombre:versión`) —
era externo (devtools u otro origen). Pero el **modo de fallo** era del repo: fail-loud en el
arranque sin ruta de recuperación.

| Decisión          | Elección                                                                                                                                                                      |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list()`          | **Tolerante**: omite entradas corruptas (el arranque nunca truena). El fail-loud se queda en `find()` (lectura puntual: el llamante pidió esa entrada).                       |
| `corruptedKeys()` | Nuevo: reporta las claves ilegibles (JSON o forma) sin lanzar.                                                                                                                |
| `repair()`        | Nuevo: elimina las corruptas, **re-siembra la demo si no queda nada válido** y devuelve las claves retiradas. Recuperación sin devtools.                                      |
| UI                | Banner `storage-warning` (role=alert) al inicio del sidebar con el recuento + botón **Reparar**; `App` guarda `corruptedStrategies` en estado y refresca la lista al reparar. |
| Riesgo aceptado   | La entrada mala queda oculta para `nextVersion`/`assertUniqueLabel` (ambos usan `list()`); documentado — la visibilidad la da el banner.                                      |

- Tests: **+8 netos** (1053 total): 5 en `strategyRepository.test` (list tolerante,
  `corruptedKeys` ×2, `repair` ×2 — incluye re-siembra) y 3 en `App.test` (arranca + aviso +
  válidas visibles, Reparar retira clave y aviso, solo-corruptas → demo re-siembra). El test
  existente "JSON inválido → CorruptedStorageError (find y list)" se **dividió**: `find`
  sigue estricto, `list` ahora documenta la tolerancia (cambio de contrato deliberado).

## Plan: Fixed Range Volume Profile (completa, 2026-11-27)

Plan detallado: [`plans/frvp-plan.md`](./plans/frvp-plan.md) — T1…T6 con TDD. Decisiones cerradas con el
usuario: **dibujable en el gráfico** (dos clics, estilo herramienta de dibujo de TradingView),
**volumen por vela repartido uniformemente en su `high–low`** (sin datos de timeframe inferior) y
perfiles **solo en la pestaña Gráfico**. Fuera de alcance v1: `Ticks Per Row` (no hay tick size),
`Values` por fila, developing POC/VA, extend right, y — ya resueltos el 2026-11-28 —
**persistencia** ([`plans/chart-persistence-plan.md`](./plans/chart-persistence-plan.md)) y
**selección/redimensionado en el gráfico** (clic → tiradores de extremos,
[`plans/drawings-resize-plan.md`](./plans/drawings-resize-plan.md)).

| Módulo                                                                                                      | Archivos                                                         | Tests |
| ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ----- |
| `buildVolumeProfile` — reparto por solape, POC, value area de TV y errores de dominio                       | `src/domain/volumeProfile/volumeProfile.ts`, `valueArea.ts`      | 26    |
| `buildProfileRender` — dominio → modelo de dibujo (weights por modo, líneas, estilo) + `CHART_COLORS.vp*`   | `src/components/utils/volumeProfileData.ts`                      | 10    |
| `VolumeProfilePrimitive` — `ISeriesPrimitive` con `layoutProfile`/`layoutDraft` puros y renderer canvas     | `src/components/utils/volumeProfilePrimitive.ts`                 | 16    |
| `profileDrawing` — máquina de dibujo (ancla/cierre), `snapToCandle`, `nextProfileId`                        | `src/components/utils/profileDrawing.ts`                         | 8     |
| `chartPointer` — puntero nativo unificado (`pointerdown`/`pointermove`/`pointerleave`/`click`, umbral 5 px) | `src/components/utils/chartPointer.ts`                           | 7     |
| `CandleChart` — primitive adjunto a la serie de velas, puntero vía `bindChartPointer`, Escape, props        | `src/components/organisms/CandleChart.tsx`                       | +7    |
| `IndicatorPanel` — sección FRVP (Añadir rango, lista con borrado, filas/%VA/modo/ancho/lado/visibilidades)  | `src/components/molecules/IndicatorPanel.tsx`                    | +9    |
| Estado y cableado — `useMarketData` (slice), `AppSidebar`, `MainArea`, `ChartView`, estilos `.profile-*`    | `src/components/hooks/useMarketData.ts`, templates, `styles.css` | —     |
| E2E: armar desde el panel → dos clics → rango en la lista → borrar                                          | `test/components/pages/App.test.tsx`                             | +1    |

**Invariantes:** conservación de volumen (`Σ filas ≈ Σ volumen` del rango) y `up + down = volume`
por fila; determinismo extremo a extremo (el orden de las velas de entrada es irrelevante); la
value area se calcula **siempre** sobre volumen total; el perfil es función pura de las velas
expuestas (sin memoria, como las líneas calculadas y recortadas); **un solo chart** (el primitive
vive en la serie existente); el contrato `Indicator` no cambió (el FRVP no es una serie por vela,
ver [`domain-diagram.md`](./domain-diagram.md), paquete `volumeProfile/`).

## Plan: Cajas dibujables sobre el gráfico (completa, 2026-11-27)

Plan detallado: [`plans/box-drawings-plan.md`](./plans/box-drawings-plan.md) — T1…T6 con TDD. Decisiones
cerradas con el usuario: **dos clics** para colocarla (sin snap manual: `coordinateToTime` ya
devuelve la vela bajo el puntero), **v1 = seleccionar, cambiar estilo y borrar** (sin mover),
**estilo por caja** con un estilo por defecto para las nuevas y **en memoria** (como los perfiles
FRVP). Fuera de alcance v1: otras formas, **mover**, barra flotante de estilo, y — ya resueltos el
2026-11-28 — **redimensionar** (8 tiradores, [`plans/drawings-resize-plan.md`](./plans/drawings-resize-plan.md))
y **persistencia** ([`plans/chart-persistence-plan.md`](./plans/chart-persistence-plan.md)) — y el
2026-11-29, **añadir cajas de posición long/short** con sus niveles
([`plans/position-boxes-plan.md`](./plans/position-boxes-plan.md)).

| Módulo                                                                                                                                                        | Archivos                                                         | Tests |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ----- |
| `boxDrawing` — geometría (`boxGeometry`), máquina de dos clics, `boxRect`/`boxAt` (hit test con tolerancia)                                                   | `src/components/utils/boxDrawing.ts`                             | 13    |
| `BoxDrawingPrimitive` — `ISeriesPrimitive` en capa `top`, `layoutBox`/`layoutDraft`/`layoutSelection` puros, `withAlpha` (color+opacidad) y `hitTest` oficial | `src/components/utils/boxPrimitive.ts`                           | 16    |
| `chartPointer` — el puntero pasa a entregar `{ time, x, y }` (el precio sale de `coordinateToPrice`)                                                          | `src/components/utils/chartPointer.ts`                           | +1    |
| `CandleChart` — segundo primitive, draft, selección por clic, Escape y Supr/Retroceso                                                                         | `src/components/organisms/CandleChart.tsx`                       | +9    |
| `IndicatorPanel` — sección Cajas (Añadir caja, lista con selección y ✕, color/opacidad de interior y contorno)                                                | `src/components/molecules/IndicatorPanel.tsx`                    | +7    |
| Estado y cableado — `useMarketData` (boxes/boxStyle/boxTool/selectedBoxId + modos excluyentes), `AppSidebar`, `MainArea`, `ChartView`, estilos `.box-*`       | `src/components/hooks/useMarketData.ts`, templates, `styles.css` | —     |
| E2E: armar desde el panel → dos clics → caja en la lista → borrar                                                                                             | `test/components/pages/App.test.tsx`                             | +1    |

**Invariantes:** pintado y selección comparten las mismas conversiones datos → px (un clic marca
lo que se ve, tolerancia de 6 px); las cajas están en la capa `top` (encima de series e
indicadores); solo puede haber un modo armado a la vez (el panel desarma el otro); la tecla de
borrado no actúa con el foco en un campo del formulario.

## Plan: persistencia del estado del gráfico (completa, 2026-11-28)

Plan detallado: [`plans/chart-persistence-plan.md`](./plans/chart-persistence-plan.md) — T1…T7 con
TDD. Decisiones cerradas con el usuario (2026-11-28): **alcance completo** (ajustes de indicadores,
rango de las tres ventanas, cajas y su estilo, perfiles y ajustes FRVP, instrumento/timeframe y
pestaña activa) y **un blob global** `ui:chart-state` (≈2 KB) en lugar de una clave por par.
Persistencia tolerante al estilo del sidebar: cualquier fallo o forma desconocida ⇒ defaults.

| Módulo                                                                                                                                                                                                                             | Archivos                                                                              | Tests |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ----- |
| `chartUiStorage` — `StoredChartUi` (`v: 1`), `loadChartUi`/`saveChartUi` con tolerancia en dos niveles y `buildStoredChartUi` (deriva `rangePair`)                                                                                 | `src/components/utils/chartUiStorage.ts`                                              | 7     |
| Secuencias de id — `syncBoxSequence`/`syncProfileSequence`: solo suben e ignoran lo que no sea `box<n>`/`vp<n>`                                                                                                                    | `src/components/utils/boxDrawing.ts`, `profileDrawing.ts`                             | +7    |
| `useMarketData({ initial })` — 7 semillas perezosas + secuencias de id; las herramientas de dibujo siguen en memoria                                                                                                               | `src/components/hooks/useMarketData.ts`                                               | +5    |
| Rangos — `WindowStore(initialRange)` con su `ensureData` (trampa R1) e `initialRangeFor` por par (D6)                                                                                                                              | `src/components/hooks/useChartWindow.ts`, `useWindows.ts`                             | +4    |
| Pestaña — `useMainView(initialView)` + `isMainViewId` derivado de la tabla `TABS`                                                                                                                                                  | `src/components/hooks/useMainView.ts`, `atoms/MainTabs.tsx`                           | +5    |
| Escritura — `useChartUiPersistence`: debounce de 300 ms, una escritura por lote, flush en `pagehide` y al desmontar                                                                                                                | `src/components/hooks/useChartUiPersistence.ts`                                       | +5    |
| Integración y aceptación — `App` resuelve el almacén una vez, siembra los hooks y monta el guardado; `browserStorage` compartido. E2E: recargar restaura indicador + instrumento + pestaña y un blob inválido arranca con defaults | `src/components/pages/App.tsx`, `templates/AppSidebar.tsx`, `utils/browserStorage.ts` | +2    |

**Invariantes:** el blob solo contiene entradas del usuario (velas, líneas y renders FRVP se
recalculan); `rangePair` se deriva del par activo y un rango de otro par se descarta; el arranque
solo **lee** (nunca reescribe lo que acaba de cargar); el estado de sesión (modos armados,
selección) no se persiste; ninguna lectura ni escritura lanza hacia la UI.

> **Actualización (2026-12-17):** este plan describía **un blob global** con todo. El plan
> [`plans/pair-chart-state-plan.md`](./plans/pair-chart-state-plan.md) **partió el esquema**:
> indicadores/cajas/rangos viven ahora por `par:proveedor` y `rangePair` desapareció (lo subsume
> la clave). La tolerancia, el debounce y el flush de este plan se conservan tal cual.

## Plan: redimensionado de dibujos y anclaje en el hueco (completa, 2026-11-28)

Plan detallado: [`plans/drawings-resize-plan.md`](./plans/drawings-resize-plan.md) — T1…T7 con TDD.
Decisiones cerradas con el usuario (2026-11-28): **clic sobre el perfil lo selecciona** (como las
cajas), **imán a velas dentro de los datos y tiempo libre en el hueco** (igual para crear y para
redimensionar) y **ambos extremos del perfil pueden salirse de los datos**.

| Módulo                                                                                                                                                                      | Archivos                                                                                                                          | Tests |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `chartTimeScale` — `createGapScale`: conversión tiempo/precio ↔ px con hueco, anclada en la escala indexada del chart y con ida y vuelta exacta (D4)                        | `src/components/utils/chartTimeScale.ts`                                                                                          | 11    |
| Imán con hueco — `snapToCandle` devuelve el tiempo libre fuera de datos y el puntero deja de cortar (`timeAt`/`priceAt` por la escala)                                      | `profileDrawing.ts`, `drawPointer.ts`                                                                                             | +3    |
| Pintado y hit test en el hueco — `setScale` en los dos primitives + inyección desde `CandleChart`                                                                           | `boxPrimitive.ts`, `volumeProfilePrimitive.ts`, `CandleChart.tsx`                                                                 | +4    |
| Sesión de arrastre — `grabAt`/`move`/`end` con `pointerup` en `window` (R6) y supresión del clic posterior                                                                  | `chartPointer.ts`                                                                                                                 | +7    |
| Cajas redimensionables — `BoxHandle`, `boxHandleAt`, `resizeBox` (normaliza), tiradores en `layoutSelection` y `grabAt` con `handleScroll` apagado (D7)                     | `boxDrawing.ts`, `boxPrimitive.ts`, `drawPointer.ts`                                                                              | +12   |
| Perfiles seleccionables y redimensionables — `hitTest`/`rectOf`/tiradores, `selectedProfileId` exclusivo, `Escape`/`Supr` y lista resaltada                                 | `volumeProfilePrimitive.ts`, `profileDrawing.ts`, `useMarketData.ts`, `CandleChart.tsx`, `IndicatorPanel`, `ProfileSettingsPanel` | +15   |
| Integración y persistencia — hilo `MainArea`/`ChartView` (bug detectado en la UI), E2E de selección, caja redimensionada → recarga y perfil en el hueco → vuelve a pintarse | `MainArea.tsx`, `ChartView.tsx`, `App.test.tsx`                                                                                   | +3    |

**Invariantes:** pintado, hit test y puntero comparten la misma `GapScale`; la geometría queda
siempre normalizada tras cada frame de arrastre; un arrastre nunca termina en un clic; los modos
armados tienen prioridad sobre seleccionar/redimensionar; nada de sesión (selección, tiradores,
drafts) se persiste y la geometría sigue siendo números planos (sin cambio de esquema).

## Plan: toolbar de dibujo y cajas de posición (completa, 2026-11-29)

Plan detallado: [`plans/position-boxes-plan.md`](./plans/position-boxes-plan.md) — T1…T7 con TDD.
Decisiones cerradas con el usuario (2026-11-29): **toolbar flotante sobre el chart** (sustituye a
los botones del sidebar), cajas de posición **con niveles** (entrada/stop/objetivo), creación con
**un clic** — stop en el mínimo (long) / máximo (short) visible y **objetivo a ratio 1:1** — y
afine con tiradores.

| Módulo                                                                                                                                                                                                       | Archivos                                                                                                 | Tests |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- | ----- |
| Estado `tool` único (`'profile' \| 'box' \| 'long' \| 'short' \| null`) que sustituye a `drawing`/`boxTool` y su exclusividad manual                                                                         | `useMarketData.ts`, `drawPointer.ts`, `CandleChart.tsx`                                                  | +2    |
| `DrawingToolbar` — barra flotante, `aria-pressed`, pista contextual y grupo «Posición» con menú (Escape lo cierra) + CSS `.chart-toolbar*`                                                                   | `molecules/DrawingToolbar.tsx`, `styles.css`                                                             | +8    |
| Modelo de posición — `BoxKind`, `positionFromClick` (1 clic, stop al extremo visible con límite lateral, TP 1:1), `positionWithLevels` (única fuente de `top/bottom`), tiradores de nivel, `riskRewardRatio` | `domain/drawings/positionBox.ts` (reglas) + `boxDrawing.ts` (tiradores y envoltorio `createPositionBox`) | +16   |
| Pintado — `BoxLineShape`, `layoutPosition` (zonas + 3 líneas), tiradores laterales/de nivel, `levelsOf`/`levelAt`                                                                                            | `boxPrimitive.ts`                                                                                        | +7    |
| Puntero — rama de creación con un clic, `visiblePriceRange`, tiradores de nivel con prioridad, `rangeRef`                                                                                                    | `drawPointer.ts`, `CandleChart.tsx`                                                                      | +3    |
| Persistencia tolerante — `kind` por defecto `'box'`, niveles validados como grupo                                                                                                                            | `chartUiStorage.ts`                                                                                      | +4    |
| E2E y panel — crear long con un clic → recargar ⇒ niveles conservados; ratio en el panel                                                                                                                     | `App.test.tsx`, `BoxPanel.tsx`, `positionBox.test.ts`                                                    | +6    |

**Invariantes:** una sola herramienta armada (armar deselecciona, `Escape` desarma); `top`/`bottom`
siempre derivados de los niveles; el 1:1 solo al crear; pintado = hit test = puntero (misma
`GapScale`); el blob v1 sigue cargando (una caja sin `kind` es una caja normal) y nada de sesión se
persiste.

## Plan: paginación de descarga del chart (completa, 2026-11-30)

Plan detallado: [`plans/window-pagination-plan.md`](./plans/window-pagination-plan.md) — T1…T6 con
TDD. Decisiones cerradas con el usuario (2026-11-30): **auto-carga y botón manual unificados** (el
repositorio dice qué falta y eso determina cuántas velas se piden), **sin tope de recuento** — el
único límite es el **ancho máximo de la ventana** (zoom out incluido) —, la paginación vive en el
**planificador** (1 petición = 1 página ≤ 1000, proveedor intacto) y la **cuota de localStorage** se
**reporta y para** (sin poda).

| Módulo                                                                                                                   | Archivos                                | Tests |
| ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------- | ----- |
| `clampRangeWidth` + planificador sin techos — rangos cerrados sin recorte, >20 huecos → tramo fusionado (antes `break`)  | `src/api/windowFetch.ts`                | +4    |
| `fetchMissing` — repo → huecos → páginas, dedupe en vuelo, D8 (sin tiempo futuro), `describeFetchError` (cuota legible)  | `src/components/hooks/fetchMissing.ts`  | +12   |
| Ventana — acote del viewport con rebote (D2/D7), delegación, `onPlanned`→`busy`, D10 (`reload` siempre) + test de rebote | `useChartWindow.ts`, `CandleChart.test` | +3    |
| Botón manual unificado — sin fechas ⇒ anclado al presente (D5), status «todo cubierto»                                   | `useMarketData.ts`                      | +4    |
| Aceptación E2E — 2 años → 18 páginas (>1000 velas), rango ancho acotado y completo, cuota visible en el sidebar          | `App.test.tsx`                          | +3    |

**Invariantes:** 1 petición = 1 página ≤ `pageSize` (el tope lo declara el proveedor); el recuento lo
decide rango − repositorio (ninguna constante corta la cobertura); ancho de ventana ≤
`MAX_WINDOW_CANDLES` (zoom out incluido); anti-futuro y `to ≤ now` recortan antes de planificar; todo
lo guardado antes de un fallo se ve (`reload` siempre); dedupe en vuelo; sin cambios en `domain/` ni
`storage/`.

**Correcciones tras probar en el navegador** (2026-11-30/12-01, ver notas del plan): páginas
alineadas a la rejilla (T1), botón sin fechas a 1 página (T2), páginas en paralelo acotadas (T3),
extrapolación del viewport al hueco visible (T4) y **gate de gesto** — `viewportGate.ts`: el rango
se coalesce durante un arrastre/zoom y se entrega una sola vez, al soltar o tras 100 ms de
silencio → **una petición por gesto**. +9 tests (1530 en total).

## Plan: multi-proveedor de datos (completa, 2026-12-02)

Plan detallado: [`plans/multi-provider-plan.md`](./plans/multi-provider-plan.md) — T1…T9 con TDD.
Decisiones cerradas con el usuario (2026-12-02): **lote inicial Binance + Bybit** (el resto de
proveedores del estudio queda en §9 del plan), **velas claveadas por proveedor SIN migración** —
los datos legados se abandonan: no se reescriben ni se leen (D10) —, **catálogo de activos en
IndexedDB** (mismo DB que las velas), **TTL de 24 h con refresh en segundo plano** (se sirve lo
persistido al instante; si caducó, se muestra igual y se refresca) y **texto libre + sugerencias del
catálogo** (las fijas solo si no hay catálogo ni almacenados).

| Módulo                                                                                                                                                        | Archivos                                             | Tests         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | ------------- |
| `ProviderId` — unión cerrada + guard, hoja de `domain/providers/` (primera semilla de `Exchange` §2)                                                          | `src/domain/providers/providerId.ts`                 | +4            |
| Clave por proveedor + `forProvider(id)` (vista acotada) y abandono de lo legado (D10)                                                                         | `candleRepository.ts`, `storage/…`, `indexedDb/…`    | reescritos +6 |
| Catálogo persistido por proveedor (store `instruments`, una entrada por proveedor)                                                                            | `instrumentCatalogRepository.ts`                     | +7            |
| Contrato ampliado (`id` + `listInstruments`) y catálogo de Binance (`exchangeInfo`, solo `TRADING`)                                                           | `marketDataProvider.ts`, `binanceProvider.ts`        | +5            |
| Bybit — `getCandles` (kline spot, intervalos V5, orden invertido) + `listInstruments` (paginado con cursor)                                                   | `src/api/bybit/bybitProvider.ts`                     | +15           |
| Flujo leer-primero/caducar/refrescar del catálogo (TTL 24 h, D11 silencioso, sin mezclar proveedores)                                                         | `useMarketData.ts`                                   | +7            |
| Selector «Proveedor» + sugerencias `catálogo ∪ almacenados` + elección persistida (`ui:market-provider`)                                                      | `DataControls.tsx`, `providerChoice.ts`, App/Sidebar | +6            |
| Aceptación E2E — elegir Bybit ⇒ sus activos y su descarga; serie Binance invisible en Bybit; **recarga con red apagada ⇒ 0 llamadas**; clave legada no se lee | `App.test.tsx`                                       | +4            |

**Invariantes:** leer primero en los dos frentes (velas: `fetchMissing` repo → huecos → API; catálogo:
repo → API solo si falta o caducó); la serie y el catálogo expuestos **nunca mezclan proveedores**;
1 petición = 1 página ≤ `pageSize`; **sin migración** (un único esquema de lectura); sin API key
obligatoria (los actuales son públicos — ver el plan siguiente); la UI funciona con el catálogo
vacío o caído. Añadir un proveedor = clase en `src/api/{nombre}/` + entrada en el registro
(`providerRegistry.ts`) + `ProviderId` + tests.

## Plan: API key de usuario y feed en vivo por WebSocket (completa, 2026-12-17)

Plan detallado: [`plans/live-feed-plan.md`](./plans/live-feed-plan.md) — T1…T7 con TDD.
Decisiones cerradas con el usuario (2026-12-17): **WebSocket kline** como flujo (la vela en curso
se actualiza a ~1 Hz, «tick del stream»), la key se aplica **según lo que el proveedor pida**
(Binance/Bybit actualizan **sin key**: sus datos y su WS son públicos, D2) y alcance **solo
Binance/Bybit** con la infra genérica (D3). Del plan: D4 el tick entra por el **camino uniforme**
`repository.save` + `reload` (sin overlay en memoria); D5 solo con la **pestaña Gráfico activa y
la página visible** (ampliado 2026-12-18: con **alertas activas** el feed corre también oculto —
ver el plan «alertas en segundo plano»); D6 `streamCandles?` **opcional** en el contrato; D10
**coalescer a ≤ 1 `save+reload`/s**; D11 reconexión con backoff 1 s → 30 s.

| Módulo                                                                                                                                               | Archivos                                        | Tests |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ----- |
| Contrato con capacidad opcional (`streamCandles?` + `onError`) y transporte WS inyectable (`WebSocketLike`)                                          | `marketDataProvider.ts`, `webSocket.ts`         | —     |
| Helper de suscripción con reconexión silenciosa y corte solo en fallo fatal (D11)                                                                    | `src/api/klineStream.ts`                        | —     |
| Registro de fábricas con etiquetas/`requiresApiKey` + `createProviders(keys)` (D7)                                                                   | `src/api/providerRegistry.ts`                   | +6    |
| Keys del usuario: blob `ui:provider-keys` validado, fallo ⇒ `{}` (D8/D12); `ProviderKeys` en dominio                                                 | `storage/providerKeys.ts`, `domain/providers/…` | +4    |
| Streams de Binance (`@kline_{interval}`) y Bybit (subscribe/unsubscribe en el handshake) con WS fakes                                                | `binanceProvider.ts`, `bybitProvider.ts`        | +13   |
| `useLiveFeed` — suscripción, coalescer ≤ 1/s, limpieza total (cancela socket, timer y pendiente)                                                     | `useLiveFeed.ts`                                | +11   |
| Selector «Clave API» (password, guardar/quitar, pista D2) + indicador «En vivo»; labels desde el registry                                            | `DataControls.tsx`, App/Sidebar                 | +5    |
| `App` — keys + `createProviders` memoizado + `liveEnabled` (pestaña Gráfico + Page Visibility)                                                       | `App.tsx`, `useMarketData.ts`, `main.tsx`       | —     |
| Aceptación E2E — mensaje kline ⇒ vela pintada (cierre 999); cambio de timeframe ⇒ re-suscribe; **Replay ⇒ 0 suscripciones**; key ⇒ `create` con ella | `App.test.tsx`                                  | +4    |

**Invariantes:** una sola fuente de verdad (todo tick pasa por `save + reload`, sin serie paralela);
las sesiones y el backtest **no ven la vela en curso** (no suscriben + corte por cursor existente);
feed solo donde se mira (pestaña Gráfico + página visible; con alertas activas, ampliado en el
plan «alertas en segundo plano»); ≤ 1 `save+reload` por segundo;
proveedores sin `streamCandles` no cambian (silencio); las keys no salen del navegador salvo hacia
el proveedor que las requiera.

**Riesgos anotados en el plan (§7):** `setData` completo por tick y `buildLines` recalculándose a
1 Hz (follow-ups: `series.update()` incremental e indicadores memoizados); localStorage reescribe
la serie entera por `save` (D10 acota a 1/s, default ya es IndexedDB); keys en `localStorage`
(límite conocido del diseño sin backend §1).

## Plan: estado del chart por par y proveedor (completa, 2026-12-17)

Plan detallado: [`plans/pair-chart-state-plan.md`](./plans/pair-chart-state-plan.md) — T1…T6 con
TDD. Decisiones cerradas con el usuario (2026-12-17): **indicadores, cajas (incluidas posiciones)
y rangos por `par:proveedor`** —clave `ui:pair-state:BTC/USDT:binance`—, y al **cambiar de par o
proveedor el chart se limpia y recupera lo persistido del destino**. Del plan: D2 par/pestaña/
perfiles FRVP/estilos **siguen globales** (sesión); D3 el blob v1 se reinterpreta como sesión y su
contenido **se abandona** (sin migración); D5 la hidratación vive en un efecto de `App`; D6
**`flush()` síncrono antes de cada cambio** de par/proveedor; D8 `rangePair` queda subsumido por
la clave.

| Módulo                                                                                                                                                                                  | Archivos                             | Tests          |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | -------------- |
| Esquema partido: `SessionChartUi` (sesión, ignora el contenido) + `PairChartUi` + `pairChartKey`                                                                                        | `chartUiStorage.ts`                  | reescritos +18 |
| Escritor con dos claves + **`flush()`** (debounce/pagehide/desmonte intactos)                                                                                                           | `useChartUiPersistence.ts`           | +7             |
| `pairInitial` (siembra indicadores/cajas) + `onPairChange` (hidrata, re-adelanta ids, descarta selección)                                                                               | `useMarketData.ts`                   | +4             |
| Ventanas: `pairRanges` en vez de `StoredChartUi`; `initialRangeFor` y su guard `rangePair` eliminados (D8)                                                                              | `useWindows.ts`, `useChartWindow.ts` | ±4             |
| `App`: sesión + `pairInitial`, efecto de hidratación por `[par, proveedor]`, `flush` en los dos handlers de cambio                                                                      | `App.tsx`                            | —              |
| Aceptación E2E — cajas: cambiar ⇒ limpia / volver ⇒ reaparecen; idem indicadores; **rango del destino ⇒ sus velas**; idem por proveedor; **cambio <300 ms ⇒ flush a la clave anterior** | `App.test.tsx`                       | +5             |

**Invariantes:** todo cambio de par/proveedor pasa por `App` (los dos handlers ⇒ el `flush` no
tiene puntos ciegos); el contenido nunca se mezcla (indicators/cajas/rangos del par activo o
defaults); sesión ≠ contenido (recargar vuelve a donde estabas, el contenido es el del par);
tolerancia a blobs corruptos (patrón D3 original); sin migración ni poda de claves (D3/D10).

**Riesgos anotados (§7):** competencia entre el rango inyectado y el `fitContent` al cambiar de
par (fijado por el E2E; si aparece, revisar el orden «inyectar tras el `sync` de la ventana»); un
frame con el estado anterior (hidratación post-render, inofensivo sobre chart vacío); pérdidas
<300 ms cubiertas por el `flush` (si aparece un tercer disparador de cambio que no pase por
`App`, se perdería — invariant de §6).

## Plan: alertas de precio (completa, 2026-12-17)

Plan detallado: [`plans/price-alerts-plan.md`](./plans/price-alerts-plan.md) — T1…T7 con TDD.
Decisiones cerradas con el usuario (2026-12-17): al dispararse **notificación del navegador +
estado en la UI**, alertas **por `par:proveedor`** (`ui:alert-state:BTC/USDT:binance`) y
evaluación **con cada precio nuevo** (no al abrir la app). Del plan: D1 entidad en dominio;
D2 cruce en **cualquier dirección** y **una sola vez** (`active → triggered`, con Rearmar); D6
el menú contextual **solo** ofrece «Añadir alerta» (la gestión es de la lista); D7 el hook vive
en `useMarketData` y la rebanada lleva alertas y callbacks; D8 línea discontinua por alerta
activa.

| Módulo                                                                                                                                                  | Archivos                                                              | Tests |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ----- |
| Entidad `PriceAlert` (VO inmutable, `of`/`from` tolerante, `triggered`/`rearmed`) + `crossesAlert` + secuencia de ids                                   | `src/domain/alerts/priceAlert.ts`                                     | +12   |
| Persistencia por par: clave `ui:alert-state:…`, build/load/save tolerantes                                                                              | `components/utils/alertState.ts`                                      | +7    |
| Notificación con degradación total (sin API/permiso/constructor que lanza ⇒ silencio)                                                                   | `components/utils/priceNotification.ts`                               | +7    |
| Hook `usePriceAlerts`: carga por par, baseline sin evaluar, disparo único, add/remove/rearm                                                             | `usePriceAlerts.ts`                                                   | +7    |
| Menú contextual (`contextmenu` + `preventDefault`) y líneas de precio por alerta                                                                        | `chartPointer.ts`, `CandleChart.tsx`, `alertLines.ts`, styles.css     | +5    |
| Rebanada (`alerts` + callbacks), sección «Alertas» del sidebar (`SidebarSectionId` + `alerts`) y cableado                                               | `useMarketData.ts`, `AppSidebar.tsx`, `ChartView/MainArea`, `App.tsx` | —     |
| Aceptación E2E — clic derecho ⇒ alerta en la lista y persiste; precio que cruza ⇒ notificación + `triggered`; cambio de par ⇒ lista del destino; borrar | `App.test.tsx`                                                        | +4    |

**Invariantes:** las alertas **solo leen** (sin operaciones ni toque a sesiones/backtest, sin
look-ahead); una dispara **una sola vez** (rearmar es explícito); nada lanza hacia la UI
(notificación, permiso y persistencia degradan en silencio); la lista es **siempre la del par
activo**; la primera pasada/cambio de par solo fija el precio base; sin API keys, sin backend.

**Riesgos anotados (§8):** `preventDefault` del menú y coordenadas del contenedor; re-disparo
(filtrado por `status` + guard de precio nuevo, fijado en T3); `yToPrice` devuelve `null` fuera
del rango ⇒ sin menú; notificación bloqueada de origen ⇒ solo UI; la vela en curso del feed
cuenta como «precio más reciente» (no confundir con cierre de vela cerrada).

## Plan: alertas en segundo plano — el feed no depende de la visibilidad (completa, 2026-12-18)

Plan detallado: [`plans/alerts-background-plan.md`](./plans/alerts-background-plan.md) — T1…T5
con TDD. Decisiones cerradas con el usuario (2026-12-18): el feed en2º plano **solo mientras
haya alertas activas** (sin alertas, el D5 del plan live-feed sigue intacto) y
**re-sincronizar la ventana al volver** de estar oculto. Del plan: D2 evaluar **en el mensaje
del stream** (`onTick` → `usePriceAlerts.onPrice`, compartiendo `prevPriceRef` con el effect de
la serie ⇒ sin doble disparo); D4 coalescer **estirado a 10 s** con `document.hidden`; D5
semántica de alertas sin cambios; D6 múltiples pestañas fuera de alcance.

| Módulo                                                                                                                       | Archivos            | Tests                              |
| ---------------------------------------------------------------------------------------------------------------------------- | ------------------- | ---------------------------------- |
| `useLiveFeed` — seam `onTick` antes del coalescer + delay 10 s con `document.hidden`                                         | `useLiveFeed.ts`    | +4                                 |
| `usePriceAlerts` — `evaluate` compartido + `onPrice` (vía del stream), sin doble disparo                                     | `usePriceAlerts.ts` | +3                                 |
| `useMarketData` — `enabled = liveEnabled \\                                                                                  | \\                  | alertas activas`+ cableado`onTick` | `useMarketData.ts` | +4  |
| Aceptación E2E — oculto + alerta ⇒ mensaje que cruza notifica; sin alertas ⇒ feed cancelado; volver ⇒ `reload` sin red; 10 s | `App.test.tsx`      | +4                                 |

**Invariantes:** con alertas activas los precios llegan siempre y la evaluación **no depende de
timers** (vive en el evento de red); sin alertas **nada cambia**; **sin doble disparo** (las dos
vías comparten `prevPriceRef` + filtro `status`); al volver: sin huecos y **sin red de más**
(0 `fetch` si la serie está completa); sin backend, sin service worker, `domain/` y `storage/`
intactos.

**Riesgos anotados (§8):** congelación total de la pestaña (~5 min): mientras dure no corre JS
— la notificación del toque ocurrido allí se pierde (D3 recupera la **serie**, no la
notificación); múltiples pestañas de la app ⇒ sockets y notificaciones duplicados (follow-up
`BroadcastChannel`); evaluación con `high`/`low` del kline descartada (falsos positivos: el
`high` de la vela en curso incluye movimientos anteriores al `prev`).

## Plan: auto-fetch anclado a la ventana actual (completa, 2026-12-18)

Plan detallado: [`plans/anchored-window-fetch-plan.md`](./plans/anchored-window-fetch-plan.md) —
T1…T4 con TDD. Problema reportado (2026-12-18): «llamadas consecutivas a la api hasta llegar a
la fecha actual» al abrir la app tras días sin usar con el chart a1m — reproducido con tests
(3 llamadas caminando desde la última vela hasta hoy; hasta5 con más días de hueco).
Decisiones cerradas con el usuario: el auto-fetch pide **solo la última página (`pageSize`)
anclada a hoy**; el **botón «Descargar» con fechas no se toca**. Del plan: D1
`clampToRecentWindow` acota cuando el rango **llega al presente**; D3 los rangos **históricos**
(zoom/pan a regiones viejas, datos de la sesión anterior) se siguen pidiendo **enteros**.

| Módulo                                                                                                              | Archivos                 | Tests |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------ | ----- |
| `clampToRecentWindow`: rango que llega al presente ⇒ intersección con la última página; histórico ⇒ intacto (D1/D3) | `src/api/windowFetch.ts` | +5    |
| `ensureData` acota antes de `fetchMissing` (el `state.range` visible no cambia)                                     | `useChartWindow.ts`      | —     |
| E2E del reporte: datos de hace2 días + rango hasta hoy ⇒ **1 sola llamada** anclada a hoy                           | `App.test.tsx`           | +1    |
| Regresión: hueco histórico de5000 velas ⇒ sigue en5 páginas (D3) y el caso hoy ⇒ acotado a1 (D1)                    | `providerCalls.test.tsx` | +1    |

**Invariantes:** el auto-fetch **nunca puentea desde la última vela hasta hoy**; lo que no
llega al presente se pide entero (p. ej. zoom sobre un hueco viejo); el botón «Descargar» pide
exactamente el rango fechado del usuario; solo se limita **lo que se pide a la red** — el rango
visible del chart no se altera; sin tocar `domain/`, `storage/` ni `planWindowRequests`.

**Riesgos anotados (§8):** al hacer zoom out con el rango llegando a hoy, la parte antigua del
hueco no se rellena hasta acercarse a ella (sub-rango que no toca el presente) o usar el botón —
es el comportamiento pedido; el umbral «llega al presente» es `to ≥ ahora − (pageSize−1)×tf`.

## Plan: contador de cierre de vela junto al precio actual (completa, 2026-12-19)

Plan detallado: [`plans/candle-close-countdown-plan.md`](./plans/candle-close-countdown-plan.md)
— T1…T4 con TDD. Como TradingView: chip junto a la etiqueta del precio actual con el tiempo
hasta el cierre del **periodo actual de reloj** (rejilla del proveedor; en la frontera muestra el
periodo completo). Del plan: D2 cierre por reloj independiente de lo fresca que esté la serie;
D3 formatos `mm:ss` / `H:mm:ss` / `Dd H:mm:ss`; D4 recálculo con tick de1 s + cambios de velas
y `win.range` (**sin suscripciones nuevas** al chart: el mock de rangos solo conserva un
handler); D5 solo la pestaña Gráfico (`timeframe` opcional por prop; replay/test-forward sin
contador); D6 chip `pointer-events: none` con el color up/down de la última vela.

| Módulo                                                                                  | Archivos                        | Tests |
| --------------------------------------------------------------------------------------- | ------------------------------- | ----- |
| Utilidad pura: `remainingToClose` (rejilla + frontera) y `formatCloseCountdown` (D2/D3) | `closeCountdown.ts`             | +8    |
| Chip en `CandleChart`: prop `timeframe`, tick de1 s, overlay junto al eje (D1/D4/D6)    | `CandleChart.tsx`               | +6    |
| Cableado `MainArea → ChartView → CandleChart` del `timeframe` (D5)                      | `MainArea.tsx`, `ChartView.tsx` | —     |
| E2E: pestaña Gráfico muestra el contador con formato de reloj; Replay no                | `App.test.tsx`                  | +2    |

**Invariantes:** sin tocar `domain/` ni `storage/`; un solo `setInterval` (limpio al desmontar,
solo con velas y `timeframe`); sin suscripciones nuevas al chart; replay/test-forward **sin
contador** (nunca reloj de pared sobre datos históricos); el chip no intercepta el puntero.

**Riesgos anotados (§8):** re-render extra cada1 s (barato, effects con deps estables no
re-corren); timer congelado en2º plano (cosmético, invisible); serie descontada ⇒ el contador va
al cierre del periodo de reloj (D2, como TradingView); `priceToCoordinate = null` ⇒ chip oculto
hasta que el precio vuelva a la vista.

## Plan: FRVP con datos de temporalidad inferior (completa, 2026-12-22)

Plan detallado: [`plans/frvp-lower-timeframe-plan.md`](./plans/frvp-lower-timeframe-plan.md)
— T1…T6 con TDD. **Revoca** la decisión §0 D2 de [`plans/frvp-plan.md`](./plans/frvp-plan.md)
(no pedir datos de TF inferior): el perfil se calcula ahora con una **temporalidad de cálculo
elegida por el rango** — regla de TradingView, `1m, 5m, 15m, 1h, 4h, 1d`, primera con ≤ 5000
velas—, descargada bajo demanda. Con eso el **histograma no cambia al cambiar de temporalidad**
y deja de "emborronarse" en TF altos (una vela de 4h solo sabe su `high`/`low` y su volumen
total).

| Módulo                                                                                                            | Archivos                                                                                          | Tests |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ----- |
| `resolveProfileWindow` — TF de cálculo solo según el rango + recorte a `PROFILE_MAX_BARS` (5000)                  | `src/domain/volumeProfile/profileTimeframe.ts`                                                    | +13   |
| Spec como **periodo** `[from, toExclusive)` — creación, resize re-anclado y normalización de blobs legados        | `volumeProfileData.ts`, `profileDrawing.ts`, `drawPointer.ts`, `drawings.ts`, `chartUiStorage.ts` | +6    |
| `useProfileSeries` — descarga con `fetchMissing` (solo huecos) + lectura, recorte anti-futuro, clave estable      | `src/components/hooks/useProfileSeries.ts`                                                        | +8    |
| `fetchMissing` — dedup de páginas **por repositorio** (fix: dos fuentes con el mismo rango compartían la promesa) | `src/components/hooks/fetchMissing.ts`                                                            | +1    |
| Cableado `MainArea → ChartView → CandleChart` (`source`, `profileSeries`) + invariante en el chart                | `MainArea.tsx`, `ChartView.tsx`, `CandleChart.tsx`                                                | +6    |

**Invariantes:** la temporalidad de cálculo es función **solo del rango** — ni
`resolveProfileWindow` ni el hook reciben el TF visible (D2); anti-futuro: no se pide ni se pinta
más allá del **fin del periodo de la última vela expuesta** (D6, recorte con su anchura: cortar en
la apertura reintroduciría el corte del borde derecho); sin datos finos se pinta con las velas de
la ventana (D7, como TV cuando no hay datos más finos); la descarga no llama `reload()` (D9) y va
secuencial entre perfiles (≤ 5 páginas en vuelo); los specs persistidos antiguos se normalizan al
cargar (T3). `src/domain/**` cambió → [`domain-diagram.md`](./domain-diagram.md) §5 lleva
`resolveProfileWindow`, `PROFILE_MAX_BARS` y `ProfileWindow`.

## Plan: re-descarga forzada del rango de la ventana (completa, 2026-12-22)

Plan detallado: [`plans/force-refetch-plan.md`](./plans/force-refetch-plan.md) — T1…T4 con TDD.
Los dos caminos de descarga existentes (botón «Descargar velas» y auto-fetch de la ventana) son
**por huecos**: `planWindowRequests` solo pide lo que falta, así que un dato **presente pero
incompleto o malo** (barra en curso guardada como cerrada, cierre provisional, cortes de red)
nunca se corrige. Este plan añade el botón **«Re-descargar rango visible»**, que vuelve a pedir el
rango de la ventana activa **ignorando la cobertura y sin borrar nada**: el upsert del
repositorio renueva (D2).

| Módulo                                                                                                             | Archivos                                 | Tests |
| ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------- | ----- |
| `fetchMissing(deps, range, { onPlanned, force })` — `force` ignora la cobertura                                    | `src/components/hooks/fetchMissing.ts`   | +3    |
| `planWindowRequests(…, { force })` — tramo **entero alineado a la rejilla de la serie**                            | `src/api/windowFetch.ts`                 | +2    |
| `ChartWindow.refresh()` → `ensureData(range, { force })` — sin recorte a la última página, status «re-descargadas» | `src/components/hooks/useChartWindow.ts` | +5    |
| Botón «Re-descargar rango visible» cableado con `activeWindow.refresh`                                             | `DataControls.tsx`, `AppSidebar.tsx`     | +3    |

**Invariantes:** nunca se borran datos locales (solo upsert); anti-futuro intacto (cursor de
sesión + `now`); ≤ `MAX_WINDOW_CANDLES` (5000) velas por refresh ⇒ ≤ 5 páginas con dedup por
repositorio; el botón actual y el auto-fetch **siguen siendo por huecos** (solo se añadió la
opción `force`); sin cambios en `src/domain/**` ni `src/storage/**` ⇒
[`domain-diagram.md`](./domain-diagram.md) intacto.

## Plan: horas del chart en el huso del navegador (completa, 2026-12-23)

Plan detallado: [`plans/local-timezone-plan.md`](./plans/local-timezone-plan.md) — T1…T4 con TDD.
Toda la UI de presentación pasa a leer las horas en el **huso del navegador**, con una sola
regla en `chartFormat.ts`: **sin timeframe ⇒ navegador; con timeframe ⇒ UTC solo en `1d`** (las
velas diarias abren a 00:00 UTC y en local se leerían un día antes). El eje va más allá y decide
**por tipo de tick**: fechas en UTC (el día del exchange, sin días fantasma) y horas en el
navegador. **La capa de datos no se toca**: epoch ms en UTC, `buildRange` (fechas del panel) y
las peticiones intactas.

| Módulo                                                                                             | Archivos                                                                                                           | Tests |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ----- |
| `formatChartTime(ms, timeframe?)`, `formatCrosshairTime`, `formatAxisTick` (regla D2/D3)           | `src/components/utils/chartFormat.ts`                                                                              | +8    |
| Eje (`tickMarkFormatter`) y crosshair (`localization.timeFormatter`, re-aplicado al cambiar de TF) | `chartSetup.ts`, `CandleChart.tsx`                                                                                 | +2    |
| Call sites con su TF: leyenda, lista de perfiles (prop nueva), replay, backtest, historial         | `IndicatorPanel`, `ProfileSettingsPanel`, `AppSidebar`, `ReplayPanel`, `BacktestResults`, `ExperimentHistoryPanel` | +2    |
| Tests deterministas: `TZ=UTC` en Vitest + helper `withTz`                                          | `vitest.config.ts`, `test/support/timezone.ts`                                                                     | —     |
| Mock: `TickMarkType` (el formatter del eje importa el enum en runtime)                             | `test/support/lightweightChartsMock.ts`                                                                            | —     |

**Invariantes:** datos intactos (epoch ms UTC en dominio/API/storage y `buildRange` en UTC);
forma del string idéntica (`YYYY-MM-DD HH:mm`, solo cambia el desfase); la regla vive en un solo
sitio (`chartFormat.ts`); tests deterministas con `TZ=UTC` y desfase probado con un huso
explícito; sin cambios en `src/domain/**`, `src/api/**` ni `src/storage/**` ⇒
[`domain-diagram.md`](./domain-diagram.md) intacto.

**Residuo documentado (§8):** alertas, log de sesión y el readout de test-forward no tienen el
timeframe a mano y quedan en el navegador.

## Plan: proveedor SimpleFX (completa, 2026-12-23)

Plan detallado: [`plans/simplefx-provider-plan.md`](./plans/simplefx-provider-plan.md) — T1…T4
con TDD. Cuarto `MarketDataProvider` (**forex/CFD/crypto**) contra la API pública v3, con tres
particularidades verificadas en vivo (2026-12-23): **sin API key** para datos (`security: []` en
la spec), **hosts partidos** —velas en `candles-core.simplefx.com` porque la spec cita
`rest.simplefx.com`, que da 404; catálogo en `simplefx.com/utils/instruments.json`— y **sin feed
en vivo** (el único WS público emite quotes bid/ask, no velas).

| Módulo                                                                                                                                                                     | Archivos                                                            | Tests |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ----- |
| `SimpleFXProvider` — velas (`symbol`, `cPeriod` en segundos, `timeFrom/timeTo` en segundos, `time`→ms, `size`→volume) y catálogo (`symbol`+`priceCurrency` → `Instrument`) | `src/api/simplefx/simplefxProvider.ts`                              | +17   |
| Identidad y registro: `ProviderId`/`PROVIDER_IDS`, entrada `requiresApiKey: false`, `createProviders`                                                                      | `src/domain/providers/providerId.ts`, `src/api/providerRegistry.ts` | —     |
| UI: selector con «SimpleFX» y E2E (catálogo derivado + descarga contra `candles-core`)                                                                                     | `DataControls.test.tsx`, `App.test.tsx`                             | +1    |
| Dobles de `createProviders` ampliados al4º id                                                                                                                              | `App.test.tsx`, `providerCalls.test.tsx`                            | —     |

**Invariantes:** el contrato `MarketDataProvider` no cambió (`streamCandles` sigue opcional ⇒
proveedor sin feed en vivo, comportamiento ya soportado); los límites los impone la API
(`countLimit` = 10000 ⇒ `pageSize`) y el troceado lo decide `windowFetch`; las filas pasan por
`normalizeCandles` (mismo descarte y orden que el resto); **sin cambios en `storage/`** y solo se
ampliaron valores en `domain/providers/providerId.ts` ⇒ `domain-diagram.md` sin cambios.

**Aviso:** `size` es **volumen de broker CFD** (unidades/contratos), no volumen spot del exchange:
coherente en sí, no comparable entre proveedores. Solo 113 de 1042 instrumentos son representables
como `BASE/QUOTE` (los stocks/CFDs con punto se descartan).

## Plan: SimpleFX — catálogo completo y URL de velas configurable (completa, 2026-12-23)

Plan detallado: [`plans/simplefx-catalog-cors-plan.md`](./plans/simplefx-catalog-cors-plan.md) —
T1…T4 con TDD. Dos arreglos sobre el proveedor SimpleFX:

- **Catálogo completo**: de **113 a 1041 instrumentos** (acciones, índices, ETF y commodities
  incluidos). Codificación en dos reglas —si el symbol termina en la quote es la forma canónica
  `base + quote`; si no, se quita el sufijo `.MERCADO` (`BAC.US` → `BAC/USD`, `US30` →
  `US30/USD`)—, **colisión resuelta a favor de la canónica** (`AUSD` sobre `A.US`) y **mapa
  `Instrument → symbol`** dentro del proveedor, porque `base + quote` no reconstruye `BAC.US` ni
  `US30`; con reintento sobre la respuesta vacía y **una sola lectura del catálogo por instancia**.
- **CORS en producción**: el CORS de `candles-core` solo permite `http://localhost:*` y dominios
  SimpleFX (verificado en vivo), así que la URL de velas pasa a ser configurable
  (`VITE_SIMPLEFX_BASE_URL`; `.env.production` la fija a `/sfx`) y el despliegue monta un **proxy
  same-origin** (ejemplos nginx y Traefik en el README). El catálogo no lo necesita (`ACAO: *`).

| Módulo                                                                        | Archivos                                     | Tests |
| ----------------------------------------------------------------------------- | -------------------------------------------- | ----- |
| Codificación del catálogo + mapa de symbols + reintento sobre respuesta vacía | `src/api/simplefx/simplefxProvider.ts`       | +7    |
| URL por entorno (`defaultBaseUrl`) y tipado del env                           | `simplefxProvider.ts`, `src/vite-env.d.ts`   | +1    |
| Configuración y documentación del proxy                                       | `.env.production`, `.gitignore`, `README.md` | —     |

**Invariantes:** `src/domain/**` y `src/storage/**` intactos ⇒ [`domain-diagram.md`](./domain-diagram.md)
sin cambios; forex/crypto se resuelven **sin catálogo** (fallback `base + quote`); la URL por
defecto sin env sigue siendo `candles-core`; una sola petición de catálogo por instancia; el E2E
«elegir SimpleFX descarga contra candles-core» sigue verde.

**Fuera de este repo:** el proxy vive en el despliegue (Dokploy) — hasta configurarlo, producción
sigue sin velas; el README lleva los ejemplos listos.

## Pendiente

### Inmediato (siguiente paso natural)

- **Indicadores restantes**: MACD, ATR, Bollinger, VWAP (el contrato `Indicator` ya los admite;
  `buildLines` y `IndicatorPanel` solo hay que ampliarlos).
- **Más proveedores de datos** (Kraken, CoinGecko…): la infraestructura multi-proveedor ya está
  (ver «Multi-proveedor de datos» más abajo) — **Bitget se añadió el 2026-12-17** como tercera
  prueba del procedimiento (clase en `src/api/bitget/` + entrada en `providerRegistry.ts` +
  `ProviderId` + tests, verificando la API **y el WebSocket en vivo** antes: CORS, granularidades
  v2, canales `candle{…}` y que este endpoint público **no admite ping** — un `{"op":"ping"}`
  responde `event:error` y la suscripción se cortaba a los pocos segundos); sumar otro sigue
  siendo ese mismo paso. El catálogo por proveedor y la lectura primero de precios están hechos.
  Pendientes asociados: detección de huecos/duplicados a nivel de serie y más formatos de
  importación.

### Transversales pendientes

- **Eventos y observabilidad (§12D)**: los eventos se devuelven en las transiciones pero no hay
  despacho/suscripción; el log del replay (Fase 5) y del test-forward interactivo (plan
  `plans/estrategias-testforward-plan.md`) los consumen por diff del `RecordingBroker`.
- **Indicadores restantes**: MACD, ATR, Bollinger, VWAP (el contrato `Indicator` ya los admite).
- **Versionado**: el editor asigna `version = max + 1` al guardar (enmienda 13) y el repositorio
  garantiza `name@version` → contenido único; para construcciones programáticas de
  `StrategyDefinition` el campo sigue siendo manual.
- **Sesiones de test-forward sin persistir**: el log y la equity viven solo en memoria (decisión de
  alcance del plan, riesgo §); persistirlos exigiría un `SessionRecord`.
- **`confirmationPoints` O(n²)** (contexto por prefijo); aceptable con series de ≤ 1000 velas,
  follow-up: cálculo incremental.
- **Market Data completo (§2)**: detección de huecos/duplicados a nivel de serie, agregación desde
  menor granularidad (la fusión existe) e importación de más formatos.
- **Serie temporal de la UI**: no hay «cargar más» manual — la ventana auto-carga su rango visible
  (hasta el ancho máximo de ventana por pasada y acumulando en el repositorio); un control
  explícito de paginación en la UI sigue pendiente.

## Convención de trabajo

TDD en rondas: firmas + tests en rojo → implementación → los tres comandos en verde:

```bash
pnpm test && pnpm typecheck && pnpm format:check
```
