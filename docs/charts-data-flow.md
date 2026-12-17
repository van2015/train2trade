# Charts y datos de precios — cómo colaboran

> Diagramas Mermaid de la colaboración entre el **subsistema de datos de precios** (§2 de
> [`architecture.md`](./architecture.md)) y los **gráficos** (§3A «Charting»), mediada por la
> abstracción **Ventana** (plan: [`plans/window-plan.md`](./plans/window-plan.md)). Fuente de verdad: el
> código actual de `src/api/`, `src/storage/{candleRepository,storageCandleRepository,
indexedDbCandleRepository,candleStoreChoice}.ts`,
> `src/components/hooks/{useMarketData,useChartWindow,useWindows,useChartUiPersistence, fetchMissing}.ts` y
> `src/components/{templates,organisms,utils}/`.
>
> Los diagramas de **estructura** de ese código (paquetes, clases, errores) viven en
> [`domain-diagram.md`](./domain-diagram.md); aquí solo importa el **flujo de datos**.
>
> **Todos los diagramas van de arriba abajo** (`flowchart TB` / `sequenceDiagram`): las fuentes
> arriba, el chart abajo.

## 1. Tubo de datos: de la fuente al chart

```mermaid
flowchart TB
    subgraph Fuentes["Fuentes de precios"]
        Binance["BinanceProvider.getCandles<br/>api.binance.com /api/v3/klines"]
        CsvPanel["CsvImportPanel<br/>CsvCandlesImporter.parse(text)"]
    end

    subgraph Persist["Persistencia (contrato CandleRepository, async)"]
        Repo["CandleRepository<br/>save: upsert + dedupe · find: por par (+ rango)"]
        LS[("StorageCandleRepository<br/>localStorage · candles:BTC/USDT:1h")]
        IDB[("IndexedDbCandleRepository<br/>IndexedDB · train2trade/candles")]
        Choice[("localStorage<br/>ui:candle-store · selector en Datos")]
        ChartState[("localStorage<br/>ui:chart-state")]
    end

    subgraph Estado["Fuente global — useMarketData"]
        Fetch["onFetch(range) → fetchMissing"]
        Import["onImport(candles)"]
        Reload["reload() → repository.find"]
        Slice["MarketDataSlice + source<br/>instrumento · timeframe · candles<br/>settings · busy · status"]
    end

    subgraph Registry["Registry — useWindows (una ventana por vista)"]
        CW["ChartWindow<br/>range · candles · lines<br/>busy · status"]
        Plan["planWindowRequests<br/>huecos = rango − repositorio → páginas ≤ pageSize<br/>sin techo de recuento (D1/D3)"]
    end

    subgraph UiState["Estado persistido de la vista de análisis"]
        Load["loadSessionChartUi + loadPairChartUi (arranque)<br/>sesión: par · pestaña · perfiles<br/>par: indicadores · cajas · rangos"]
        Save["useChartUiPersistence<br/>debounce 300 ms · flush en pagehide<br/>dos claves (sesión + par:proveedor)"]
        Hydrate["hidratación al cambiar de par/proveedor<br/>loadPairChartUi → onPairChange + setVisibleRange"]
    end

    subgraph Entrada["Sidebar (escritura)"]
        DC["DataControls<br/>instrumento · timeframe · almacenamiento · rango"]
        IP["IndicatorPanel<br/>activación + períodos"]
    end

    subgraph Area["Área principal (resuelve la ventana de la pestaña)"]
        MA["MainArea<br/>windowForView(nav.view)"]
        CV["ChartView / ReplayView / TestForwardView<br/>recibe la instancia de su vista"]
    end

    subgraph Charts["Charts (lightweight-charts)"]
        CC["CandleChart<br/>velas + volumen + líneas"]
        SP["StrategyPreviewChart<br/>velas + líneas + niveles"]
    end

    DC -->|"onInstrumentChange / onTimeframeChange"| Estado
    DC -->|"onFetch(range)"| Fetch
    CsvPanel -->|"onImport(candles)"| Import
    IP -->|"onSettingsChange"| Slice
    Fetch -->|"getCandles"| Binance
    Fetch -->|"save"| Repo
    Import -->|"save"| Repo
    Repo --> LS
    LS -->|"read"| Repo
    Repo -->|"candles del par activo"| Reload
    Reload --> Slice
    Slice -->|"source (instrumento · timeframe · velas · settings)"| Registry
    Slice -->|"settings · par · cajas · perfiles"| Save
    Registry -->|"range por ventana"| Save
    Save -->|"saveSessionChartUi + savePairChartUi"| ChartState
    ChartState -->|"load al montar"| Load
    Load -->|"session → initial"| Estado
    Load -->|"pairInitial"| Estado
    Load -->|"pairRanges"| Registry
    DC -->|"cambio de par/proveedor (flush antes)"| Hydrate
    Hydrate -->|"onPairChange (indicadores · cajas)"| Estado
    Hydrate -->|"setVisibleRange por ventana"| Registry
    Plan -->|"trozos que faltan"| Binance
    CW -->|"save + reload"| Repo
    Registry -->|"una ventana por tipo"| Area
    Area --> CV
    CV --> CC
    CV --> SP
    CC -->|"subscribeVisibleTimeRangeChange"| CW
    CC -.->|"sin datos"| Vacio["«Importa un CSV o descarga velas»"]
    SP -.->|"sin datos"| Vacio
```

| Tramo                | Qué pasa                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Dónde                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| Descarga manual      | `onFetch` → `fetchMissing`: lee el repositorio, planifica **sus huecos** (sin fechas ⇒ anclado al presente, D5) y baja páginas ≤ pageSize hasta cubrir; recarga y status siempre                                                                                                                                                                                                                                                                             | `useMarketData.ts` (`onFetch`) + `fetchMissing.ts`                        |
| Importación CSV      | El panel parsea y valida; el **padre** decide guardar                                                                                                                                                                                                                                                                                                                                                                                                        | `CsvImportPanel.tsx` → `useMarketData.onImport`                           |
| Persistencia         | Upsert por entrada en la clave del par (el proveedor `Storage` mergea el array JSON; el IndexedDB hace `put` por vela): dedupe donde gana la nueva + orden ascendente por clave                                                                                                                                                                                                                                                                              | `storageCandleRepository.ts` / `indexedDbCandleRepository.ts` (`save`)    |
| Estado de la UI      | Un solo blob `ui:chart-state` (≈2 KB) con debounce de 300 ms y flush en `pagehide`; se lee **una vez** al arranque y cualquier fallo o forma desconocida ⇒ defaults                                                                                                                                                                                                                                                                                          | `chartUiStorage.ts` + `useChartUiPersistence.ts`                          |
| Selección            | Cambiar instrumento/timeframe/proveedor dispara la relectura asíncrona (efecto con proveedor + par + versión); hasta que la serie del par actual cargue se expone `[]` — nunca la serie de otro par o proveedor (sin render «mezclado»)                                                                                                                                                                                                                      | `useMarketData.ts`                                                        |
| Auto-carga (ventana) | **Solo la ventana activa** autofill (las ocultas piden al abrir su pestaña): el chart escribe su rango → **gate de gesto** (una sola emisión por arrastre/zoom) → **acote al ancho de ventana** (D2) → `fetchMissing`: huecos = rango − repositorio (el hueco derecho arranca en la **vela límite**, que pudo descargarse incompleta) → páginas ≤ pageSize **en paralelo acotado** hasta cubrir (sin techo) → `save` por página → `reload` **siempre** (D10) | `useChartWindow.ts` (`ensureData`) + `fetchMissing.ts` + `windowFetch.ts` |
| Recorte anti-futuro  | Con sesión activa la ventana de cada vista solo expone lo ya consumido                                                                                                                                                                                                                                                                                                                                                                                       | `useChartWindow.ts` (`exposedCandles`)                                    |
| Indicadores          | `buildLines(serie completa)` y recorte a la ventana: SMA/EMA/RSI conservan su memoria                                                                                                                                                                                                                                                                                                                                                                        | `chartData.ts` (`buildLines`) + `useChartWindow.ts`                       |
| Dibujo               | Conversiones a `CandlestickData`/`HistogramData`/`LineData` y `setData`                                                                                                                                                                                                                                                                                                                                                                                      | `chartData.ts` + `CandleChart.tsx`                                        |
| Retroalimentación    | El rango visible del chart escribe la ventana **a través del gate de gesto** (`viewportGate`: en un arrastre o una ráfaga de zoom se coalesce y se entrega una sola vez, al soltar o tras el silencio); el crosshair devuelve la vela al hover (leyenda)                                                                                                                                                                                                     | `CandleChart.tsx` (viewport + `subscribeCrosshairMove`)                   |

## 2. Ciclos: descarga manual y auto-carga de la ventana

```mermaid
sequenceDiagram
    actor U as Usuario
    participant DC as DataControls
    participant MD as useMarketData
    participant F as fetchMissing
    participant P as MarketDataProvider
    participant R as CandleRepository
    participant MA as MainArea
    participant W as ChartWindow
    participant CC as CandleChart

    U->>DC: «Descargar velas» (instrumento, timeframe, rango)
    DC->>MD: onFetch(range)
    MD->>F: fetchMissing(deps, range o «ahora» (D5))
    F->>R: find → serie actual
    F->>F: planWindowRequests: huecos del rango → N páginas ≤ pageSize
    alt N > 0
        par "páginas en paralelo acotado (MAX_PARALLEL_PAGES = 5, D8: sin tiempo futuro)"
            F->>P: getCandles(página)
            alt página ok
                P-->>F: Candle[] (ascendente, normalizadas)
                F->>R: save (merge + dedupe)
            else red / HTTP / cuota
                P-->>F: throw → outcome.error (no se lanzan más, las en vuelo terminan)
            end
        end
        F-->>MD: FetchOutcome { planned · loaded · error? }
        MD->>R: reload() siempre (D10: lo parcial se ve)
        MD->>MD: status «N velas descargadas» | error (describeFetchError)
    else N = 0
        F-->>MD: { planned: 0 } → status «todo cubierto»
    end
    MD->>MA: re-render (source nuevo)
    MA->>W: adopta la nueva serie (sync)
    W-->>MA: candles + lines + range
    MA->>CC: window de su vista
    CC->>CC: setData + applyViewport(range)
```

```mermaid
sequenceDiagram
    actor U as Usuario (zoom / pan)
    participant CC as CandleChart
    participant W as ChartWindow
    participant P as MarketDataProvider
    participant R as CandleRepository
    participant MD as useMarketData

    U->>CC: arrastra o hace zoom out
    CC->>CC: viewportGate: coalesce del gesto (una emisión por gesto)
    CC->>W: setVisibleRange(range) (al soltar / tras el silencio del zoom)
    W->>W: clampRangeWidth → ancho ≤ MAX_WINDOW_CANDLES (D2, rebota en el chart)
    alt sin acotar y rango equivalente al expuesto (±1 s)
        W-->>CC: eco de setData suprimido (sin recarga)
    else rango nuevo o acotado
        W->>F: fetchMissing(source, rango acotado)
        F->>R: find → serie actual (huecos = rango − repositorio)
        F-->>W: onPlanned(N)
        alt N > 0
            W->>W: busy = true
            par "páginas en paralelo acotado (MAX_PARALLEL_PAGES = 5)"
                F->>P: getCandles(página)
                alt página ok
                    P-->>F: Candle[]
                    F->>R: save (merge + dedupe)
                else red / cuota
                    F-->>F: outcome.error (no se lanzan más, las en vuelo terminan)
                end
            end
            F-->>W: FetchOutcome { planned · loaded · error? }
            W->>R: reload() siempre (D10)
            W->>MD: onStatus(«N velas cargadas» | error)
            W-->>W: busy = false
        else N = 0
            F-->>W: { planned: 0 } → ni busy ni status
        end
        W-->>CC: snapshot nuevo (candles · lines · range)
    end
```

- **Dedup en vuelo**: dos pasadas (dos ventanas, o ventana + botón) que planifican el mismo trozo
  comparten la misma promesa (clave `instrumento|timeframe|from|to`), así no se pide dos veces nada.
- **Anti-futuro**: con sesión activa el rango a rellenar se acota al cursor (§7B/§2.3) y
  `fetchMissing` recorta `to` al presente (D8): el paneo al futuro no pide ni muestra «0 velas».
- **Fallo**: la pasada deja de lanzar páginas en cuanto una falla (red o cuota) —las que ya están
  en vuelo terminan y se guardan— con `status` en la ventana y en el sidebar; lo ya guardado se
  recarga y se ve (D10) y «Reintentar» vuelve a planificar desde lo que falte. La cuota se traduce
  en un mensaje accionable (`describeFetchError`).
- **Gate de gesto**: mientras el puntero está abajo (o durante la ráfaga de zoom) el chart no
  escribe el rango en la ventana; se coalesce el último y se entrega una sola vez, al soltar o tras
  `ZOOM_QUIET_MS` de silencio. Un arrastre o un zoom produce **una** petición, no una por frame.

## 3. Interior del chart: qué serie dibuja qué dato

```mermaid
flowchart TB
    InW["window.candles<br/>readonly Candle[]"]
    InL["window.lines<br/>readonly ChartLine[]"]
    InR["window.range<br/>TimeRange"]

    subgraph Trad["Traducción pura — utils/chartData.ts"]
        CSD["toCandlestickData<br/>time (ms → s) + OHLC"]
        VD["toVolumeData<br/>value + color según isBullish"]
        LD["toLineData<br/>value null → WhitespaceData (hueco)"]
        PF["priceFormatFor(lastClose)<br/>precisión según magnitud"]
    end

    subgraph Series["Series (lightweight-charts)"]
        CS["CandlestickSeries<br/>panel 0 — precios"]
        VS["HistogramSeries<br/>escala compartida, margen superior 0.8"]
        LNS["LineSeries por id<br/>pane 0 (precio) / pane 1 (RSI 0–100)"]
    end

    subgraph Out["Salidas"]
        Legend["Leyenda OHLCV<br/>hover ?? última vela"]
        Empty["Estado vacío"]
        View["applyViewport(range)<br/>al montar o si cambia el rango"]
    end

    InW --> CSD --> CS
    InW --> VD --> VS
    InW --> PF --> CS
    InW -->|"Map<segundo, Candle>"| Legend
    InL --> LD --> LNS
    InR --> View
    InW -->|"candles.length = 0"| Empty
```

- `syncLineSeries` (`utils/lineSeries.ts`) **sincroniza en el sitio**: quita las series cuyo `id`
  ya no está en `lines`, crea las nuevas (con sus `referenceLines` punteadas: 30/70 del RSI) y
  actualiza color/título/data de las existentes.
- La leyenda no vuelve a leer el DOM: `CandleChart` mantiene `Map<segundo, Candle>` y resuelve el
  timestamp que le devuelve el crosshair.
- **Guarda anti-eco**: el rango que emite el propio chart se marca como _ya aplicado_ antes de
  llegar a la ventana, `applyViewport` no repite un rango equivalente al último aplicado y la
  ventana ignora un `setVisibleRange` equivalente al que ya expone — el ciclo
  `setData` → evento de rango → `setVisibleRange` → `setData` se corta en los dos extremos. Sin
  esa marca, re-aplicar el rango (que la librería recorta a la última vela) cerraría el hueco y
  recalcularía `barSpacing`: zoom automático al panear hacia el futuro.

## 4. Quién consume las velas y con qué recorte

| Consumidor                                                 | Recibe                           | Recorte                                               | Dibuja                                 |
| ---------------------------------------------------------- | -------------------------------- | ----------------------------------------------------- | -------------------------------------- |
| `CandleChart` (todas las pestañas de chart)                | su `ChartWindow`                 | el de la ventana (cursor de sesión si la hay)         | velas, volumen, indicadores, leyenda   |
| `StrategyPreviewChart`                                     | `window.candles` + `editingSpec` | el de la ventana                                      | velas, líneas del draft, niveles TP/SL |
| `ReplayPanel` / `TestForwardSessionView`                   | `data.candles` completo          | ninguno — el panel reproduce / descarta por su cuenta | nada (paneles de sesión)               |
| `BacktestPanel` / `OptimizationPanel` / `TestForwardPanel` | `data.candles` completo          | ninguno — el motor recorre él solo el rango elegido   | nada (formularios)                     |
| `StrategyPanel` (editor)                                   | `data.candles` completo          | ninguno — el preview recorta internamente             | nada (editor)                          |
| `EquityChart`                                              | `result.equityCurve` (no velas)  | —                                                     | área de equity del backtest            |

Las ventanas son **una por vista** (`chart`, `replay`, `testforward`): cambiar de pestaña no
desmonta su estado, así que el rango de cada vista se conserva.

## 5. Invariantes de la colaboración

- **Una sola instancia de `lightweight-charts` a la vez**: `ChartView` devuelve `null` fuera de su
  pestaña, `ReplayView`/`TestForwardView` solo montan el chart con la pestaña activa (aunque sus
  paneles sí siguen montados para no perder la sesión) y `BacktestResults`/`OptimizationResults`
  solo existen en la suya; dentro de Gráfico, el preview y el chart normal se **sustituyen**, nunca
  conviven. `EquityChart` comparte tema pero vive solo en la pestaña Backtest. Las ventanas solo
  guardan estado: no crean charts.
- **El chart no ve el futuro**: con una sesión activa es la **ventana** la que recorta `candles` por
  el cursor antes de exponerlos **tanto** al chart como a `lines` (§7B/§2.3); la política vive en
  `useChartWindow.ts`, no suelta en la vista.
- **Un solo origen de verdad para velas e indicadores**: `lines` se calcula en la ventana a partir
  de la **serie completa** y se recorta a lo expuesto (SMA/EMA/RSI conservan su calentamiento); el
  dominio (`Sma`, `Ema`, `Rsi`, `LowestLow`) es puro y no conoce React ni el gráfico, así que un
  RSI dibujado y uno consultado por una estrategia son idénticos.
- **El viewport solo lo cambia el usuario**: el chart aplica `window.range` al montar y cuando la
  ventana cambia de rango (sin rango decidido, `fitContent`); los datos nuevos **no** lo tocan (la
  librería conserva el rango lógico) y el rango que reporta el propio chart ya está aplicado. Así
  se conservan la escala y el hueco al panear hacia el futuro, cambiar un indicador no lo
  resetea, y cambiar de pestaña y volver lo recupera.
- **La ventana es la única que pide datos en diferido**: el rango visible se acota al ancho de la
  ventana (D2) y pasa por `fetchMissing` —huecos = rango − repositorio, páginas ≤ pageSize, **sin techo
  de recuento** (D1/D3)— antes de tocar al proveedor; `DataControls` usa el mismo `fetchMissing`
  como atajo manual (D5). Y solo planifica sobre un par coherente: el
  timeframe y sus velas cambian juntos en el render, así que la separación entre velas siempre es
  la del timeframe que dice representar (si no, «huecos» fantasma → lluvia de peticiones).
- **Los `null` de calentamiento no se dibujan**: van como `WhitespaceData`, para que la línea no
  une dos extremos con un segmento falso.
- **El chart no escribe precios**: solo lee su ventana. Las escrituras (descarga, import, cambio de
  instrumento/timeframe) pasan por `useMarketData`, que es el único que toca el repositorio desde la
  UI (las ventanas comparten su `source`).
