# Charts y datos de precios — cómo colaboran

> Diagramas Mermaid de la colaboración entre el **subsistema de datos de precios** (§2 de
> [`architecture.md`](./architecture.md)) y los **gráficos** (§3A «Charting»). Fuente de verdad:
> el código actual de `src/api/`, `src/storage/candleRepository.ts`,
> `src/components/hooks/useMarketData.ts` y `src/components/{templates,organisms,utils}/`.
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

    subgraph Persist["Persistencia (Storage inyectado)"]
        Repo["CandleRepository<br/>save: merge + dedupe + orden<br/>find: por instrumento + timeframe"]
        LS[("localStorage<br/>candles:BTC/USDT:1h")]
    end

    subgraph Estado["Estado compartido — useMarketData"]
        Fetch["onFetch(range)"]
        Import["onImport(candles)"]
        Reload["reload() → repository.find"]
        Slice["MarketDataSlice<br/>instrument · timeframe · candles<br/>settings · busy · status"]
    end

    subgraph Entrada["Sidebar (escritura)"]
        DC["DataControls<br/>instrumento · timeframe · rango"]
        IP["IndicatorPanel<br/>activación + períodos"]
    end

    subgraph Area["Área principal (lectura)"]
        MA["MainArea"]
        Visible["visible = hay sesión activa<br/>? candles.slice(0, cursor) : candles"]
        Lines["buildLines(visible, settings)<br/>→ ChartLine[] (dominio puro)"]
        CV["ChartView<br/>editingSpec ? preview : chart"]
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
    Slice -->|"candles + settings"| MA
    MA --> Visible
    Visible -->|"misma serie para líneas y velas"| Lines
    Lines --> CV
    Visible --> CV
    CV --> CC
    CV --> SP
    CC -.->|"sin datos"| Vacio["«Importa un CSV o descarga velas»"]
    SP -.->|"sin datos"| Vacio
```

| Tramo               | Qué pasa                                                                                 | Dónde                                           |
| ------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------- |
| Descarga            | `onFetch` llama al proveedor, guarda el resultado y recarga el estado                    | `useMarketData.ts` (`onFetch`)                  |
| Importación CSV     | El panel parsea y valida; el **padre** decide guardar                                    | `CsvImportPanel.tsx` → `useMarketData.onImport` |
| Persistencia        | Merge por clave (`candles:PAR:timeframe`): dedupe donde gana la nueva + orden ascendente | `candleRepository.ts` (`save`)                  |
| Selección           | Cambiar instrumento/timeframe dispara `reload()` → `find` → nuevo `candles`              | `useMarketData.ts` (`reload`)                   |
| Recorte anti-futuro | Con sesión activa (replay/test-forward) el chart solo ve lo ya consumido                 | `MainArea.tsx` (`activeCursor`)                 |
| Indicadores         | `buildLines(visible, settings)` calcula SMA/EMA/RSI/lowestLow **sobre las mismas velas** | `chartData.ts` (`buildLines`) + `MainArea.tsx`  |
| Dibujo              | Conversiones a `CandlestickData`/`HistogramData`/`LineData` y `setData`                  | `chartData.ts` + `CandleChart.tsx`              |
| Retroalimentación   | El crosshair del chart devuelve la vela al hover → leyenda OHLCV                         | `CandleChart.tsx` (`subscribeCrosshairMove`)    |

## 2. Ciclo de una descarga hasta el render

```mermaid
sequenceDiagram
    actor U as Usuario
    participant DC as DataControls
    participant UD as useMarketData
    participant P as MarketDataProvider
    participant R as CandleRepository
    participant MA as MainArea
    participant CC as CandleChart

    U->>DC: «Descargar velas» (instrumento, timeframe, rango)
    DC->>UD: onFetch(range)
    UD->>UD: setBusy(true)
    UD->>P: getCandles(instrument, timeframe, range)
    P-->>UD: Candle[] (ascendente, normalizadas)
    alt ok
        UD->>R: save(instrument, timeframe, candles)
        R->>R: merge con lo ya guardado (dedupe + orden)
        UD->>R: find(instrument, timeframe)
        R-->>UD: Candle[]
        UD->>UD: setCandles(...) + status «N velas descargadas»
    else fallo de red / HTTP / JSON
        P-->>UD: throw MarketDataError
        UD->>UD: status de error (describeError)
    end
    UD->>UD: setBusy(false)
    UD->>MA: re-render con candles nuevos
    MA->>MA: visible = recorte por cursor de sesión
    MA->>MA: buildLines(visible, settings)
    MA->>CC: props candles + lines
    CC->>CC: toCandlestickData / toVolumeData → setData + fitContent
    CC->>CC: syncLineSeries(lines) → addSeries / setData por id
    CC-->>U: velas + volumen + indicadores + leyenda
```

## 3. Interior del chart: qué serie dibuja qué dato

```mermaid
flowchart TB
    InC["props.candles<br/>readonly Candle[]"]
    InL["props.lines<br/>readonly ChartLine[]"]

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
        Zoom["fitContent() solo al cambiar candles"]
    end

    InC --> CSD --> CS
    InC --> VD --> VS
    InC --> PF --> CS
    InC -->|"índice time → Candle"| Legend
    InL --> LD --> LNS
    CS --> Zoom
    VS --> Zoom
    InC -->|"candles.length = 0"| Empty
```

- `syncLineSeries` (`utils/lineSeries.ts`) **sincroniza en el sitio**: quita las series cuyo `id`
  ya no está en `lines`, crea las nuevas (con sus `referenceLines` punteadas: 30/70 del RSI) y
  actualiza color/título/data de las existentes.
- La leyenda no vuelve a leer el DOM: `CandleChart` mantiene `Map<segundo, Candle>` y resuelve el
  timestamp que le devuelve el crosshair.

## 4. Quién consume las velas y con qué recorte

| Consumidor                                                 | Recibe                          | Recorte                                                  | Dibuja                                      |
| ---------------------------------------------------------- | ------------------------------- | -------------------------------------------------------- | ------------------------------------------- |
| `CandleChart` (pestaña Gráfico)                            | `visible` + `lines`             | ninguno (o el de la sesión activa)                       | velas, volumen, indicadores, leyenda        |
| `StrategyPreviewChart`                                     | `visible` + `editingSpec`       | ventana de las últimas N velas derivadas de los períodos | velas, líneas del draft, niveles TP/SL      |
| `ReplayView` / `TestForwardView`                           | `candles` completo + `visible`  | el panel reproduce; el chart solo dibuja `visible`       | velas + líneas (una sola instancia montada) |
| `BacktestPanel` / `OptimizationPanel` / `TestForwardPanel` | `data.candles` completo         | ninguno — el motor recorre él solo el rango elegido      | nada (formularios)                          |
| `StrategyPanel` (editor)                                   | `data.candles` completo         | ninguno — el preview recorta internamente                | nada (editor)                               |
| `EquityChart`                                              | `result.equityCurve` (no velas) | —                                                        | área de equity del backtest                 |

## 5. Invariantes de la colaboración

- **Una sola instancia de `lightweight-charts` a la vez**: `ChartView` devuelve `null` fuera de su
  pestaña, `ReplayView`/`TestForwardView` solo montan el chart con la pestaña activa (aunque sus
  paneles sí siguen montados para no perder la sesión) y `BacktestResults`/`OptimizationResults`
  solo existen en la suya; dentro de Gráfico, el preview y el chart normal se **sustituyen**, nunca
  conviven. `EquityChart` comparte tema pero vive solo en la pestaña Backtest.
- **El chart no ve el futuro**: con una sesión activa, `MainArea` recorta `candles` por el cursor
  antes de pasárselo **tanto** al chart como a `buildLines` — ni la UI ni los indicadores miran
  más allá de lo consumido (§7B/§2.3).
- **Un solo origen de verdad para velas e indicadores**: `lines` se calcula en `MainArea` a partir
  del mismo array que recibe el chart; el dominio (`Sma`, `Ema`, `Rsi`, `LowestLow`) es puro y no
  conoce React ni el gráfico, así que un RSI dibujado y uno consultado por una estrategia son
  idénticos.
- **El zoom solo se recalcula con datos nuevos**: `setData` + `fitContent()` dependen de `candles`
  (o de la ventana del preview, memoizada por `from`/`to`), nunca de cambiar un indicador o
  teclear en el editor.
- **Los `null` de calentamiento no se dibujan**: van como `WhitespaceData`, para que la línea no
  une dos extremos con un segmento falso.
- **El chart no escribe precios**: solo lee `MarketDataSlice`. Las escrituras (descarga, import,
  cambio de instrumento/timeframe) pasan por `useMarketData`, que es el único que toca el
  repositorio.
