# Diagrama de clases del dominio

> Diagramas Mermaid de `src/` (`domain/` + `storage/`) — fuente de verdad de la estructura del
> código. Cubre el estado actual tras las **Fases 3 (Ejecución simulada), 4 (Backtesting),
> 5 (Simulación interactiva) y 6 (Experimentación avanzada)**, el **plan de editor de
> estrategias + test-forward interactivo** (2026-11-14), la **tanda de refactors del dominio**
> (2026-11-16: split de `spec/`, `Trade`/`RecordingBroker` → `execution/`, primitiva de envío
> compartida) y el **Fixed Range Volume Profile** (2026-11-27: paquete `volumeProfile/`).
> Requisitos: [`architecture.md`](./architecture.md).
>
> ⚠️ **Este documento debe actualizarse siempre que cambie el código que representa**: añadir o
> mover paquetes/clases, crear o eliminar errores, o cambiar dependencias entre paquetes. Ver
> «Documentación y diagramas» en `AGENTS.md`.
>
> **Todos los diagramas están organizados de arriba abajo como árboles jerárquicos** (`direction TB` /
> `flowchart TB`): raíz arriba, subsistemas debajo, tipos hoja al final. El diagrama de paquetes
> muestra además las dependencias **entre** paquetes con flechas discontinuas (de quien importa a
> quien se importa), que se detallan en su tabla; el flujo de ejecución va en árbol (sección 4).
>
> Cobertura: `src/domain/**` y `src/storage/**`. `src/api/**` (proveedores Binance y Bybit) queda
> fuera del alcance de estos diagramas; solo se menciona en la jerarquía de errores.

## 1. Diagrama de paquetes

Mermaid no incluye `packageDiagram` (es de PlantUML); se representa con `flowchart TB` + `subgraph`:
raíz `src/domain/` — **14 subcarpetas + 3 módulos raíz** (`errors.ts`, `numbers.ts`, `guards.ts`) →
tipos de cada paquete — y `src/storage/` (adaptador de persistencia).

```mermaid
flowchart TB
    Domain["src/domain/"]

    subgraph errors["errors.ts (raíz)"]
        DomainError["DomainError (abstracto)"]
        DomainErrors["29 errores Invalid*Error / *Error"]
    end

    subgraph numbers["numbers.ts (raíz, hoja)"]
        IsUnitFraction["isUnitFraction(value)"]
    end

    subgraph guards["guards.ts (raíz, hoja)"]
        Guards["isRecord / isFiniteNumber / isPositiveNumber"]
    end

    subgraph candles["candles/"]
        Candle["Candle (VO OHLCV)"]
        Timeframe["Timeframe (internado)"]
        CsvImporter["CsvCandlesImporter"]
    end

    subgraph instruments["instruments/"]
        Instrument["Instrument (internado)"]
    end

    subgraph alerts["alerts/"]
        PriceAlert["PriceAlert (VO inmutable)"]
        CrossesAlert["crossesAlert(prev, next, price)"]
        AlertSeq["nextAlertId() / syncAlertSequence()"]
        InvalidAlert["InvalidPriceAlertError"]
    end

    subgraph providers["providers/"]
        ProviderId["ProviderId / PROVIDER_IDS"]
        IsProviderId["isProviderId(value) / DEFAULT_PROVIDER"]
    end

    subgraph indicators["indicators/"]
        Indicator["Indicator (interface)"]
        IndicatorValue["IndicatorValue"]
        Sma["Sma"]
        Ema["Ema"]
        Rsi["Rsi"]
        LowestLow["LowestLow"]
        Constant["Constant"]
    end

    subgraph volumeProfile["volumeProfile/"]
        VolumeProfileT["VolumeProfile / ProfileRow"]
        BuildVolumeProfile["buildVolumeProfile()"]
        ValueArea["computeValueArea() / ValueAreaBounds"]
    end

    subgraph drawings["drawings/"]
        PositionBoxTypes["PositionSide / PositionLevels / PositionDraft"]
        PositionFns["positionFromClick() / positionWithLevels() / positionLevels() / riskRewardRatio() / resizePositionLevel()"]
    end

    subgraph strategies["strategies/"]
        Spec["spec/ (types · validate · build · aliases)"]
        PriceExprType["PriceExpr / PriceSeriesRef"]
        MarketContext["MarketContext"]
        OperationLevelsT["OperationLevels"]
        PreviewLevelsN["evaluatePreviewLevels() / StrategyLevel"]
        Rule["Rule (interface)"]
        Crosses["Crosses / Comparison / Logical / Not"]
        Signal["Signal / SignalConfig"]
        Trigger["Trigger / PriceLevel"]
        Strategy["Strategy"]
        StrategyInstance["StrategyInstance"]
        StrategyAction["StrategyAction"]
        StrategyState["StrategyState"]
        StrategyDecision["StrategyDecision"]
        StrategyTransition["StrategyTransition"]
        StrategyEvent["StrategyEvent"]
    end

    subgraph execution["execution/"]
        Order["Order"]
        OrderSpecT["OrderSpec"]
        OrderSide["OrderSide"]
        OrderType["OrderType"]
        OrderStatus["OrderStatus"]
        Fill["Fill"]
        ExecutionModel["ExecutionModel (interface)"]
        NextOpen["NextOpenExecutionModel"]
        Position["Position"]
        Broker["Broker (interface)"]
        Account["Account (puerto)"]
        HistoricalBroker["HistoricalBroker"]
        RecordingBroker["RecordingBroker"]
        Trade["Trade"]
    end

    subgraph portfolio["portfolio/"]
        Portfolio["Portfolio"]
        RiskManager["RiskManager"]
        RiskConfig["RiskConfig"]
    end

    subgraph trading["trading/"]
        StrategyRunner["StrategyRunner"]
        ExecutionEvent["ExecutionEvent"]
        DecisionOrderT["DecisionOrderRequest / Submission"]
        TradingConfigN["config (TradingSessionConfig · findConfigProblem · BrokerDecorator)"]
        TradingSession["TradingSession (motor compartido §7)"]
        CandleStep["CandleStep"]
        SessionStackF["buildSessionStack() / SessionStack"]
        SessionHostN["SessionHost (esqueleto de los motores)"]
        SessionLogN["SessionLog (log append-only)"]
        LogFormat["logFormat (textos de log §12D)"]
    end

    subgraph time["time/"]
        MarketClock["MarketClock"]
    end

    subgraph backtest["backtest/"]
        Metrics["Metrics / EquityPoint"]
        BacktestResult["BacktestResult"]
        Experiment["Experiment"]
        ExperimentSnapshot["ExperimentSnapshot"]
        RunBacktest["runBacktest()"]
        CompareTypes["ComparisonRow / ComparisonTable"]
        CompareFns["compareExperiments() / rankBy()"]
        OptimizeTypes["OptimizationConfig / OptimizationResult / RobustnessReport"]
        OptimizeFns["runOptimization() / analyzeRobustness()"]
    end

    subgraph replay["replay/"]
        MarketReplayEngine["MarketReplayEngine"]
        ReplayStep["ReplayStep"]
        ReplayLogEntry["ReplayLogEntry"]
        ReplayStatus["ReplayStatus"]
        ReplayLog["ReplayLog (interno)"]
        ReplayError["ReplayError"]
        ReplaySpeed["replayIntervalMs()"]
    end

    subgraph testforward["testforward/"]
        TestForwardSession["TestForwardSession"]
        PendingTakeN["PendingTake (orden propia §2.1)"]
        TestForwardBroker["TestForwardBroker"]
        TestForwardError["TestForwardError"]
        ConfirmationT["types (Confirmation / ConfirmationKind / TestForwardLogKind)"]
        ConfirmationPoints["confirmationPoints()"]
    end

    subgraph storage["storage/"]
        CandleRepo["CandleRepository (contrato)"]
        StorageCandleRepo["StorageCandleRepository"]
        IndexedDbCandleRepo["IndexedDbCandleRepository"]
        CandleStoreChoice["loadCandleStore / saveCandleStore"]
        ProviderChoice["loadProviderChoice / saveProviderChoice"]
        ProviderKeys["loadProviderKeys / saveProviderKeys"]
        CatalogRepo["InstrumentCatalogRepository"]
        MarketDatabase["marketDatabase (apertura IDB v2)"]
        ExperimentRepository["ExperimentRepository"]
        StrategyRepository["StrategyRepository"]
        CorruptedStorage["CorruptedStorageError"]
        StoreHelpers["store.ts (claves y parseo)"]
        SidebarState["loadOpenSection / saveOpenSection"]
    end

    Storage["src/storage/"]

    Domain --> errors
    Domain --> numbers
    Domain --> guards
    Domain --> candles
    Domain --> instruments
    Domain --> alerts
    Domain --> providers
    Domain --> indicators
    Domain --> volumeProfile
    Domain --> drawings
    Domain --> strategies
    Domain --> execution
    Domain --> portfolio
    Domain --> trading
    Domain --> time
    Domain --> backtest
    Domain --> replay
    Domain --> testforward
    Storage --> storage

    %% dependencias entre paquetes (quién importa de quién): discontinua
    candles -.-> errors
    instruments -.-> errors
    alerts -.-> errors
    indicators -.-> candles
    indicators -.-> errors
    volumeProfile -.-> candles
    volumeProfile -.-> errors
    strategies -.-> candles
    strategies -.-> indicators
    strategies -.-> errors
    strategies -.-> numbers
    strategies -.-> guards
    execution -.-> candles
    execution -.-> errors
    portfolio -.-> execution
    portfolio -.-> errors
    portfolio -.-> numbers
    trading -.-> candles
    trading -.-> strategies
    trading -.-> execution
    trading -.-> portfolio
    trading -.-> time
    trading -.-> errors
    time -.-> errors
    backtest -.-> candles
    backtest -.-> strategies
    backtest -.-> execution
    backtest -.-> instruments
    backtest -.-> portfolio
    backtest -.-> trading
    backtest -.-> guards
    backtest -.-> errors
    replay -.-> trading
    replay -.-> execution
    replay -.-> candles
    replay -.-> numbers
    replay -.-> errors
    testforward -.-> trading
    testforward -.-> strategies
    testforward -.-> execution
    testforward -.-> candles
    testforward -.-> errors
    storage -.-> candles
    storage -.-> instruments
    storage -.-> providers
    storage -.-> execution
    storage -.-> strategies
    storage -.-> backtest
    storage -.-> errors
    storage -.-> guards
```

- **Sólida** `──►` = pertenencia (raíz `src/domain/` o `src/storage/` → paquete).
- **Discontinua** `- -►` = dependencia de importación (paquete → paquete del que importa).
- Capas que emergen de arriba abajo: `replay`/`testforward` → `trading` → `strategies`/`portfolio` →
  `execution`/`indicators`/`volumeProfile` → `candles`/`instruments`/`time` → `errors`, `numbers` y
  `guards` (tres hojas raíz, abajo del todo); `storage` es la capa de adaptadores por encima de
  `candles`/`instruments`/`execution`/`strategies`/`backtest`.
- **Sin ciclos**: `execution` **no** importa de `portfolio` gracias al puerto
  `Account` (`src/domain/execution/account.ts`): `HistoricalBroker` depende de la interfaz y
  `Portfolio` la implementa (`portfolio → execution`, un solo sentido). Tampoco hay ciclo
  `backtest ↔ trading`: `TradingSession` recibe el broker como **decorador inyectado**
  (`decorateBroker`, Fase 5) en vez de construir `RecordingBroker`, de modo que `trading` nunca
  importa de `backtest`.
- **Tipos compartidos en su propio módulo** (refactor 2026-12-01): `testforward/types.ts`
  (`Confirmation`, `TestForwardLogKind`, `TestForwardStatus`) y `trading/config.ts`
  (`TradingSessionConfig`, `SessionRiskConfig`, `ConfigProblem`, `findConfigProblem`,
  `BrokerDecorator`) rompieron los dos ciclos **a nivel fuente** que existían — `pendingTake ↔
session` y `sessionStack ↔ tradingSession` se importaban mutuamente porque los tipos vivían en el
  fichero del orquestador. `findConfigProblem` se quedó en `trading/config.ts` para que la validación
  de la config no obligara a importar el motor.
- **`drawings/` es una hoja sin imports** (`positionBox.ts`): las reglas de precio de las posiciones
  dibujadas (stop al extremo visible D5, target 1:1 D9, ratio riesgo/beneficio) viven en el dominio;
  `components/utils/boxDrawing.ts` solo las envuelve con id y estilo (`createPositionBox`).
- **`replay` y `testforward` ya no dependen de `backtest`** (refactor 2026-11-16): `Trade` y
  `RecordingBroker` se movieron a `execution/`, de modo que el decorador de observabilidad vive en
  la capa de ejecución y ambos consumidores lo importan sin subir a `backtest`.
- **`numbers.ts` es una hoja sin imports** (`isUnitFraction`): la comparten `strategies`,
  `portfolio` y `replay` sin que `portfolio` tenga que depender de `strategies`.
- **`guards.ts` es una hoja sin imports** (predicados de forma `isRecord`, `isFiniteNumber`,
  `isPositiveNumber`): la comparten `strategies` y `storage`; unifica las copias idénticas de
  `isRecord` que vivían en `marketContext.ts`, `priceExpr.ts`, `spec/validate.ts` y
  `experimentRepository.ts` (refactor 2026-11-16).

### Detalle de las dependencias (las mismas flechas discontinuas del diagrama)

| Paquete         | Importa de                                                                                       | Nota                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `errors`        | —                                                                                                | raíz de la jerarquía de errores                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `numbers`       | —                                                                                                | hoja: `isUnitFraction` compartida sin invertir dependencias                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `guards`        | —                                                                                                | hoja: predicados de forma (`isRecord`, `isFiniteNumber`, `isPositiveNumber`) compartidos                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `candles`       | `errors`                                                                                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `instruments`   | `errors`                                                                                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `alerts`        | `errors`                                                                                         | alertas de precio (plan `price-alerts-plan.md`): `PriceAlert` (VO inmutable, `active → triggered → rearmed`), `crossesAlert` (cruce en cualquier dirección) y la secuencia de ids (`nextAlertId`/`syncAlertSequence`, patrón `syncBoxSequence`)                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `providers`     | —                                                                                                | hoja: `ProviderId` (ids de proveedor de datos, primera semilla de `Exchange` §2), `PROVIDER_IDS`, `DEFAULT_PROVIDER`, `isProviderId`; la consumen `src/api` y `storage` sin invertir dependencias                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `indicators`    | `candles`, `errors`                                                                              | `Sma`/`Ema`/`Rsi`/`LowestLow`/`Constant`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `volumeProfile` | `candles`, `errors`                                                                              | Fixed Range Volume Profile: `buildVolumeProfile` (reparto por filas) + `computeValueArea` (value area de TV); **no** implementa `Indicator` (no es serie por vela)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `drawings`      | —                                                                                                | hoja: reglas de precio de las posiciones dibujadas (`positionFromClick`, `riskRewardRatio`, niveles y ratios); sin px, ni estilo, ni id                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `strategies`    | `candles`, `indicators`, `errors`, `numbers`, `guards`                                           | incluye `spec/` (tipos + validate + build + aliases), `priceExpr.ts`, `specContract.ts` (reglas de `execution`/`fraction` compartidas por forma y semántica) y `previewLevels.ts` (niveles evaluados en la última vela)                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `execution`     | `candles`, `errors`                                                                              | usa el puerto `Account` (sin dependencia de `portfolio`); contiene `Trade` y `RecordingBroker`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `portfolio`     | `execution`, `errors`, `numbers`                                                                 | `Position`/`Fill`/`OrderSide` de `execution`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `trading`       | `candles`, `strategies`, `execution`, `portfolio`, `time`, `errors`                              | `config` (tipos y validación de la config, sin dependencias) + `StrategyRunner` + `TradingSession` (motor común vela a vela, §7) + `buildSessionStack` (composition root) + `SessionHost`/`SessionLog` (esqueleto y log que comparten replay y test-forward) + `logFormat`                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `time`          | `errors`                                                                                         | tiempo de simulación (§12A)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `backtest`      | `candles`, `strategies`, `execution`, `instruments`, `portfolio`, `trading`, `guards`, `errors`  | motor + `Experiment` (§7/§9); consume `TradingSession` en `runBacktest` y el guard `isPositiveNumber` para validar `initialCapital` (misma regla que `trading/config`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `replay`        | `trading`, `execution`, `candles`, `numbers`, `errors`                                           | replay interactivo (§7B): envuelve `TradingSession` con `RecordingBroker`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `testforward`   | `trading`, `strategies`, `execution`, `candles`, `errors`                                        | test-forward interactivo (§2): envuelve `TradingSession` con `TestForwardBroker`; `types` (confirmaciones y log) lo comparte `session` con `pendingTake` y `PendingTake` gestiona la orden propia del usuario                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `storage`       | `candles`, `instruments`, `providers`, `execution`, `strategies`, `backtest`, `errors`, `guards` | contrato `CandleRepository` (async) con dos proveedores intercambiables y **clave por proveedor de datos** (`forProvider(id)` devuelve la vista acotada; sin migración de lo legado, plan `multi-provider-plan.md` D2/D10): `StorageCandleRepository` (`Storage` inyectado, localStorage) e `IndexedDbCandleRepository` (`IDBFactory` inyectado, IndexedDB, store v2 `candlesByProvider`) + `InstrumentCatalogRepository` (catálogo de activos por proveedor en el mismo DB) + `marketDatabase` (apertura v2) + `candleStoreChoice` y `providerChoice` (elecciones persistidas en la UI) + `ExperimentRepository`, `StrategyRepository` + `store.ts` (claves por prefijo y parseo JSON compartidos) |

> El ciclo histórico `execution ↔ portfolio` se resolvió con el puerto `Account`
> (`src/domain/execution/account.ts`): `HistoricalBroker` depende de la interfaz y `Portfolio` la
> implementa, así que la dependencia queda en un solo sentido `portfolio → execution`.
> `backtest` **ya no importa de `time`** (`Timeframe` vive en `candles/`, no en `time/`).

## 2. Diagrama de clases

Jerarquía de arriba abajo: herencia (`<|--`) de padre a hijos, composición dentro de cada paquete y
solo las asociaciones de objeto entre subsistemas (el grafo fino de tipos ya se ve en los miembros).

```mermaid
classDiagram
    direction TB

    namespace candles {
        class Candle {
            <<valueObject>>
            +time: number
            +open: number
            +high: number
            +low: number
            +close: number
            +volume: number
            +from(value) Candle
        }
        class Timeframe {
            <<interned>>
            +code: TimeframeCode
            +ms: number
            +from(value) Timeframe
            +equals(other: Timeframe) boolean
        }
        class CsvCandlesImporter {
            +parse(text: string) Candle[]
            +parseRow(row: string) Candle
            +detectDelimiter(text: string) CsvDelimiter
        }
    }

    namespace instruments {
        class Instrument {
            <<interned>>
            +base: string
            +quote: string
            +from(value) Instrument
            +of(base, quote) Instrument
            +exchangeSymbol: string
            +equals(other: Instrument) boolean
        }
    }

    namespace alerts {
        class PriceAlert {
            <<immutable>>
            +id: string
            +price: number
            +status: AlertStatus
            +createdAt: number
            +triggeredAt: number
            +of(price, id, now) PriceAlert
            +from(value) PriceAlert
            +triggered(at) PriceAlert
            +rearmed() PriceAlert
        }
        class AlertStatus {
            <<union>>
            active
            triggered
        }
        class crossesAlert {
            <<function>>
            +crossesAlert(prev, next, price) boolean
        }
        class alertSequence {
            <<function>>
            +nextAlertId() string
            +syncAlertSequence(alerts) void
        }
    }

    namespace indicators {
        class IndicatorValue {
            +time: number
            +value: number
        }
        class Indicator {
            <<interface>>
            +name: string
            +calculate(candles: Candle[]) IndicatorValue[]
        }
        class Sma {
            +period: number
            +calculate(candles: Candle[]) IndicatorValue[]
        }
        class Ema {
            +period: number
            +calculate(candles: Candle[]) IndicatorValue[]
        }
        class Rsi {
            +period: number
            +calculate(candles: Candle[]) IndicatorValue[]
        }
        class LowestLow {
            +period: number
            +calculate(candles: Candle[]) IndicatorValue[]
        }
        class Constant {
            +value: number
            +calculate(candles: Candle[]) IndicatorValue[]
        }
    }

    namespace volumeProfile {
        class VolumeProfileParams {
            <<interface>>
            +from: number
            +to: number
            +rows: number
            +valueAreaPct: number
        }
        class ProfileRow {
            +priceFrom: number
            +priceTo: number
            +volume: number
            +upVolume: number
            +downVolume: number
        }
        class VolumeProfile {
            <<interface>>
            +rows: ProfileRow[]
            +totalVolume: number
            +minPrice: number
            +maxPrice: number
            +poc: number
            +vah: number
            +val: number
            +candleCount: number
        }
        class buildVolumeProfile {
            <<function>>
            +buildVolumeProfile(candles, params) VolumeProfile
        }
        class ValueAreaBounds {
            +top: number
            +bottom: number
        }
        class computeValueArea {
            <<function>>
            +computeValueArea(volumes, valueAreaPct) ValueAreaBounds
        }
    }

    namespace strategies {
        class PriceExpr {
            <<union>>
            series with id
            binary op left right
        }
        class OperationLevels {
            <<interface>>
            +entry: number
            +sl: number
            +tp: number
        }
        class MarketContext {
            <<inmutable>>
            -visibleCandles: Candle[]
            -series: Record
            -levelsValue: OperationLevels
            -base: number
            +from(data) MarketContext
            +time: number
            +current: Candle
            +previous: Candle
            +length: number
            +candles: Candle[]
            +levels: OperationLevels
            +withLevels(levels) MarketContext
            +at(back: number) MarketContext
            +value(id: string, back: number) number
        }
        class Rule {
            <<interface>>
            +name: string
            +evaluate(context: MarketContext) boolean
        }
        class Crosses {
            +a: SeriesRef
            +b: SeriesRef
            -direction: string
            +evaluate(context: MarketContext) boolean
        }
        class CrossesAbove
        class CrossesBelow
        class Comparison {
            +a: SeriesRef
            +b: SeriesRef
            -op: string
            +evaluate(context: MarketContext) boolean
        }
        class Greater
        class Lower
        class Logical {
            +rules: Rule[]
            -mode: string
            +evaluate(context: MarketContext) boolean
        }
        class All
        class Any
        class Not {
            +rule: Rule
            +evaluate(context: MarketContext) boolean
        }
        class Signal {
            +name: string
            +action: SignalAction
            +rule: Rule
            +config: SignalConfig
        }
        class SignalConfig {
            +fraction: number
            +price: PriceExpr
        }
        class PriceLevel {
            +price: PriceExpr
            +execution: OrderExecution
        }
        class Trigger {
            +price: PriceExpr
            +action: SignalAction
            +execution: OrderExecution
            +fraction: number
            +name: string
        }
        class Strategy {
            +name: string
            +version: number
            +indicators: Record
            +signals: Signal[]
            +invalidationRule: Rule
            +takeProfit: PriceLevel
            +stopLoss: PriceLevel
            +triggers: Trigger[]
            +buildContext(candles, levels) MarketContext
            +evaluate(context: MarketContext, open: boolean) StrategyDecision
            +toString() string
        }
        class StrategyDecision {
            <<interface>>
            +action: StrategyAction
            +fraction: number
            +price: number
            +reason: string
        }
        class StrategyAction {
            <<enumeration>>
            None
            RequestEntry
            RequestAdd
            RequestReduce
            RequestExit
            Invalidate
        }
        class StrategyState {
            <<enumeration>>
            WaitingForSignal
            WaitingForEntryFill
            WaitingForExitSignal
            WaitingForExitFill
        }
        class StrategyEvent {
            <<union>>
            StrategyConfirmed
            EntryCancelled
            PositionOpened
            ExitRequested
            PositionClosed
        }
        class StrategyTransition {
            <<interface>>
            +from: StrategyState
            +to: StrategyState
            +changed: boolean
            +event: StrategyEvent
        }
        class StrategyInstance {
            +strategy: Strategy
            -current: StrategyState
            +state: StrategyState
            +open: boolean
            +entryPending: boolean
            +apply(decision: StrategyDecision) StrategyTransition
            +onFill() StrategyTransition
        }
    }

    namespace execution {
        class Order {
            +id: string
            +side: OrderSide
            +type: OrderType
            +qty: number
            +price: number
            +createdAt: number
            +rejectReason: string
            +status: OrderStatus
            +isPending: boolean
            +fill()
            +cancel()
            +reject(reason: string)
        }
        class OrderSpec {
            <<interface>>
            +id: string
            +side: OrderSide
            +price: number
            +qty: number
            +createdAt: number
        }
        class createOrder {
            <<function>>
            +createOrder(spec: OrderSpec) Order
        }
        class OrderSide {
            <<enumeration>>
            Buy
            Sell
        }
        class OrderType {
            <<enumeration>>
            Market
            Limit
        }
        class OrderStatus {
            <<enumeration>>
            Pending
            Filled
            Cancelled
            Rejected
        }
        class Fill {
            +orderId: string
            +side: OrderSide
            +price: number
            +qty: number
            +fee: number
            +time: number
        }
        class ExecutionModel {
            <<interface>>
            +evaluate(order: Order, candle: Candle) Fill
            +fillMarketAt(spec: MarketFillSpec) Fill
        }
        class MarketFillSpec {
            <<interface>>
            +orderId: string
            +side: OrderSide
            +qty: number
            +price: number
            +time: number
        }
        class NextOpenExecutionModel {
            +slippageBps: number
            +feeBps: number
            +evaluate(order: Order, candle: Candle) Fill
            +fillMarketAt(spec: MarketFillSpec) Fill
        }
        class Position {
            +openedAt: number
            -qtyValue: number
            -entryPrice: number
            -realized: number
            -fees: number
            +qty: number
            +avgEntryPrice: number
            +realizedPnl: number
            +feesPaid: number
            +isOpen: boolean
            +isEmpty: boolean
            +from(fill: Fill) Position
            +applyFill(fill: Fill)
            +realizedPnlFor(fill: Fill) number
            +marketValue(price: number) number
            +unrealizedPnl(price: number) number
        }
        class Account {
            <<interface>>
            +cash: number
            +position: Position
            +applyFill(fill: Fill)
        }
        class Broker {
            <<interface>>
            +submitOrder(order: Order) Order
            +cancelOrder(orderId: string)
            +advance(candle: Candle) Fill[]
            +pendingOrders() Order[]
        }
        class HistoricalBroker {
            +account: Account
            +executionModel: ExecutionModel
            -pending: Order[]
            +submitOrder(order: Order) Order
            +cancelOrder(orderId: string)
            +advance(candle: Candle) Fill[]
            +pendingOrders() Order[]
        }
        class RecordingBroker {
            +inner: Broker
            +account: Account
            -tradeLog: Trade[]
            -orderLog: Order[]
            -fillLog: Fill[]
            +trades: Trade[]
            +orders: Order[]
            +fills: Fill[]
            +submitOrder(order: Order) Order
            +advance(candle: Candle) Fill[]
            +submitExternalFill(order: Order, fill: Fill)
        }
        class Trade {
            +entryTime: number
            +entryPrice: number
            +exitTime: number
            +exitPrice: number
            +qty: number
            +pnl: number
            +fees: number
            +win: boolean
            +durationMs: number
            +toJSON() TradeData
            +from(data) Trade
        }
    }

    namespace portfolio {
        class Portfolio {
            +initialCapital: number
            -cashValue: number
            -positionValue: Position
            -closedRealized: number
            -fees: number
            +cash: number
            +position: Position
            +realizedPnl: number
            +feesPaid: number
            +exposure(price: number) number
            +equity(price: number) number
            +applyFill(fill: Fill)
        }
        class RiskConfig {
            <<interface>>
            +maxPositionFraction: number
            +minCashReserve: number
            +feeBps: number
            +slippageBps: number
        }
        class RiskManager {
            +maxPositionFraction: number
            +minCashReserve: number
            +feeBps: number
            +slippageBps: number
            +entryQty(portfolio: Portfolio, price: number) number
            +addQty(portfolio: Portfolio, price: number, fraction: number) number
            +canAdd(portfolio: Portfolio, price: number, qty: number) boolean
        }
    }

    namespace trading {
        class StrategyRunner {
            +strategy: Strategy
            +instance: StrategyInstance
            +broker: Broker
            +portfolio: Portfolio
            +risk: RiskManager
            +clock: MarketClock
            -pendingOrder: Order
            -pendingKind: string
            -orderSeq: number
            +onCandle(candles: Candle[]) ExecutionEvent[]
            +submitDecisionOrder(request: DecisionOrderRequest) DecisionOrderSubmission
        }
        class ExecutionEvent {
            <<union>>
            StrategyEvent
            OrderSubmitted
            OrderFilled
            OrderRejected
            OrderCancelled
        }
        class DecisionOrderRequest {
            <<interface>>
            +decision: StrategyDecision
            +kind: string
            +referencePrice: number
            +time: number
            +nextId: function
        }
        class DecisionOrderSubmission {
            <<interface>>
            +order: Order
            +transition: StrategyTransition
        }
        class TradingSession {
            +candles: Candle[]
            +timeframe: Timeframe
            +portfolio: Portfolio
            +riskManager: RiskManager
            +clock: MarketClock
            +instance: StrategyInstance
            +broker: Broker
            +executionModel: ExecutionModel
            +executionConfig: object
            +riskConfig: object
            +cursor: number
            +finished: boolean
            +position: Position
            +events: ExecutionEvent[]
            +pendingOrderCount() number
            +addQty(fraction: number) number
            +referencePrice() number
            +referenceTime() number
            +submitOrder(spec) Order
            +cancelOrder(orderId: string)
            +submitDecisionOrder(request) DecisionOrderSubmission
            +advance() CandleStep
        }
        class CandleStep {
            <<interface>>
            +index: number
            +candle: Candle
            +events: ExecutionEvent[]
            +equity: number
        }
        class SessionStack {
            <<interface>>
            +candles: Candle[]
            +timeframe: Timeframe
            +portfolio: Portfolio
            +riskManager: RiskManager
            +executionModel: ExecutionModel
            +executionConfig: object
            +riskConfig: object
            +broker: Broker
            +clock: MarketClock
            +instance: StrategyInstance
            +runner: StrategyRunner
        }
        class buildSessionStack {
            <<function>>
            +buildSessionStack(config, decorateBroker) SessionStack
        }
        class SessionHost {
            <<abstract>>
            #config: TradingSessionConfig
            #sessionValue: TradingSession
            -decorateBroker: BrokerDecorator
            +session: TradingSession
            +cursor: number
            #rebuild(derived: TradingSessionConfig)
        }
        class SessionLog {
            -entries: SessionLogEntry[]
            +length: number
            +snapshot() SessionLogEntry[]
            +slice(fromIndex: number) SessionLogEntry[]
            +push(entry: SessionLogEntry)
            +reset()
        }
        class SessionLogEntry {
            <<interface>>
            +time: number
            +text: string
        }
    }

    namespace time {
        class MarketClock {
            -current: number
            +now: number
            +advanceTo(time: number)
        }
    }

    namespace backtest {
        class Metrics {
            <<interface>>
            +netProfit: number
            +roi: number
            +maxDrawdown: number
            +sharpe: number
            +profitFactor: number
            +winRate: number
            +avgTrade: number
            +expectancy: number
        }
        class EquityPoint {
            <<interface>>
            +time: number
            +equity: number
        }
        class BacktestResult {
            <<interface>>
            +trades: Trade[]
            +equityCurve: EquityPoint[]
            +metrics: Metrics
            +finalEquity: number
            +orders: Order[]
            +events: ExecutionEvent[]
            +execution: object
            +risk: object
        }
        class Experiment {
            +strategyId: string
            +fingerprint: string
            +instrument: Instrument
            +timeframe: Timeframe
            +period: object
            +initialCapital: number
            +execution: object
            +risk: object
            +result: BacktestResult
            +run(config) Experiment
            +toSnapshot() ExperimentSnapshot
        }
        class ExperimentSnapshot {
            <<interface>>
            +id: string
            +strategyId: string
            +fingerprint: string
            +instrument: string
            +timeframe: string
            +period: object
            +initialCapital: number
            +execution: object
            +risk: object
            +metrics: Metrics
            +finalEquity: number
            +equityCurve: EquityPoint[]
            +trades: Trade[]
        }
        class runBacktest {
            <<function>>
            +runBacktest(config) BacktestResult
        }
        class ComparisonRow {
            <<interface>>
            +id: string
            +strategyId: string
            +instrument: string
            +timeframe: string
            +period: object
            +initialCapital: number
            +metrics: Metrics
            +finalEquity: number
        }
        class ComparisonTable {
            <<interface>>
            +rows: ComparisonRow[]
            +differences: ComparisonField[]
        }
        class compareExperiments {
            <<function>>
            +compareExperiments(snapshots) ComparisonTable
            +rankBy(rows, metric) ComparisonRow[]
        }
        class OptimizationConfig {
            <<interface>>
            +buildStrategy: StrategyFactory
            +grid: object
            +metric: keyof Metrics
            +base: object
        }
        class OptimizationRun {
            <<interface>>
            +params: object
            +metrics: Metrics
            +finalEquity: number
            +tradeCount: number
        }
        class OptimizationResult {
            <<interface>>
            +grid: object
            +metric: keyof Metrics
            +runs: OptimizationRun[]
            +best: OptimizationRun
            +worst: OptimizationRun
        }
        class runOptimization {
            <<function>>
            +MAX_OPTIMIZATION_RUNS: number
            +runOptimization(config) OptimizationResult
        }
        class OptimizationError {
            +name: string
        }
        class RobustnessReport {
            <<interface>>
            +metric: keyof Metrics
            +count: number
            +best: number
            +worst: number
            +mean: number
            +stdev: number
            +plateau: object
            +aboveThreshold: object
            +sensitivity: SensitivityEntry[]
        }
        class SensitivityEntry {
            <<interface>>
            +param: string
            +spread: number
        }
        class analyzeRobustness {
            <<function>>
            +analyzeRobustness(result, options) RobustnessReport
        }
        class RobustnessError {
            +name: string
        }
    }

    namespace replay {
        class MarketReplayEngine {
            +session: TradingSession
            +status: ReplayStatus
            +cursor: number
            +log: ReplayLogEntry[]
            +play()
            +pause()
            +step() ReplayStep
            +reset()
            +manualBuy(fraction: number) Order
            +manualSell(fraction: number) Order
        }
        class ReplayLog {
            -manualIds: Set
            -resolvedLogged: Set
            -ordersLogged: number
            -fillsLogged: number
            +reset()
            +noteManualOrder(order: Order, time: number)
            +appendStep(orders, fills, events, time)
        }
        class ReplayStatus {
            <<union>>
            ready
            playing
            finished
        }
        class ReplayStep {
            <<interface>>
            +index: number
            +time: number
            +status: ReplayStatus
            +events: ExecutionEvent[]
            +log: ReplayLogEntry[]
        }
        class ReplayLogEntry {
            <<interface>>
            +time: number
            +kind: ReplayLogKind
            +text: string
            +orderId: string
        }
        class ReplayError {
            +name: string
        }
        class replayIntervalMs {
            <<function>>
            +replayIntervalMs(timeframe: Timeframe, speed: number) number
        }
    }

    namespace testforward {
        class TestForwardSession {
            +session: TradingSession
            +status: TestForwardStatus
            +cursor: number
            +confirmation: Confirmation
            +points: number[]
            +strategy: Strategy
            +levelOverrides: object
            +log: TestForwardLogEntry[]
            +start()
            +decide(take: boolean)
            +step()
            +jump()
            +reset()
            +setTakeProfit(price: number, enabled: boolean)
            +setStopLoss(price: number, enabled: boolean)
        }
        class TestForwardBroker {
            +onFillHook: function
            +advance(candle: Candle) Fill[]
        }
        class PendingTake {
            -order: Order
            -kind: ConfirmationKind
            -fill: Fill
            -seq: number
            +submit(confirmation: Confirmation)
            +handleFill(fill: Fill)
            +resolve(events: string[])
            +reset()
        }
        class PendingTakeHost {
            <<interface>>
            +submitDecisionOrder(request) DecisionOrderSubmission
            +cancelOrder(orderId: string)
            +instance() StrategyInstance
            +blockOwnOrder(kind: ConfirmationKind)
            +releaseOwnOrder(kind: ConfirmationKind)
            +releaseOwnOrders()
            +log(kind: TestForwardLogKind, text: string)
        }
        class TestForwardStrategy {
            -confirmationValue: Confirmation
            -slOverride: number
            -tpOverride: number
            -entryBlocked: boolean
            -exitBlocked: boolean
            +confirmation: Confirmation
            +levelOverrides: object
            +setLevelOverride(kind, value)
            +blockOwnOrder(kind: ConfirmationKind)
            +releaseOwnOrder(kind: ConfirmationKind)
            +releaseOwnOrders()
            +evaluate(context: MarketContext, open: boolean) StrategyDecision
        }
        class Confirmation {
            <<interface>>
            +kind: ConfirmationKind
            +decision: StrategyDecision
        }
        class TestForwardStatus {
            <<union>>
            idle
            awaiting
            finished
        }
        class TestForwardError {
            +name: string
        }
        class confirmationPoints {
            <<function>>
            +confirmationPoints(strategy: Strategy, candles: Candle[]) number[]
        }
    }
    namespace providers {
        class ProviderId {
            <<union>>
            binance
            bybit
            bitget
        }
        class PROVIDER_IDS {
            <<const>>
            +PROVIDER_IDS: readonly ProviderId[]
        }
        class isProviderId {
            <<function>>
            +isProviderId(value: unknown) boolean
        }
    }
    namespace storage {
        class CandleRepository {
            <<interface>>
            +save(instrument, timeframe, candles) Promise~void~
            +find(instrument, timeframe, range) Promise~Candle[]~
            +count(instrument, timeframe) Promise~number~
            +listInstruments() Promise~Instrument[]~
            +forProvider(provider) CandleRepository
        }
        class StorageCandleRepository {
            +save(instrument, timeframe, candles) Promise~void~
            +find(instrument, timeframe, range) Promise~Candle[]~
            +count(instrument, timeframe) Promise~number~
            +listInstruments() Promise~Instrument[]~
            +forProvider(provider) CandleRepository
        }
        class IndexedDbCandleRepository {
            +save(instrument, timeframe, candles) Promise~void~
            +find(instrument, timeframe, range) Promise~Candle[]~
            +count(instrument, timeframe) Promise~number~
            +listInstruments() Promise~Instrument[]~
            +forProvider(provider) CandleRepository
        }
        class InstrumentCatalogRepository {
            +get(provider) Promise~StoredCatalog | null~
            +save(provider, instruments, fetchedAt) Promise~void~
        }
        class StoredCatalog {
            <<interface>>
            +instruments: readonly string[]
            +fetchedAt: number
        }
        class ExperimentRepository {
            +save(snapshot)
            +list() ExperimentSnapshot[]
            +remove(id) boolean
            +clear()
        }
        class StrategyRepository {
            +save(spec: StrategySpec) string
            +nextVersion(name: string) number
            +find(id: string) StrategySnapshot
            +list() StrategySnapshot[]
            +corruptedKeys() string[]
            +repair() string[]
            +remove(id: string) boolean
        }
        class CorruptedStorageError {
            +name: string
        }
    }

    %% ---- herencia (árboles) ----
    Indicator <|.. Sma
    Indicator <|.. Ema
    Indicator <|.. Rsi
    Indicator <|.. LowestLow
    Indicator <|.. Constant
    Rule <|.. Crosses
    Rule <|.. Comparison
    Rule <|.. Logical
    Rule <|.. Not
    Crosses <|-- CrossesAbove
    Crosses <|-- CrossesBelow
    Comparison <|-- Greater
    Comparison <|-- Lower
    Logical <|-- All
    Logical <|-- Any
    HistoricalBroker ..|> Broker : implementa
    RecordingBroker ..|> Broker : implementa
    RecordingBroker <|-- TestForwardBroker
    Portfolio ..|> Account : implements
    Strategy <|-- TestForwardStrategy
    StorageCandleRepository ..|> CandleRepository : implementa
    IndexedDbCandleRepository ..|> CandleRepository : implementa
    InstrumentCatalogRepository ..> StoredCatalog : get / save
    StorageCandleRepository ..> ProviderId : clave de serie (forProvider)
    IndexedDbCandleRepository ..> ProviderId : clave de serie (forProvider)

    %% ---- composición por subsistema ----
    MarketContext --> Candle : velas visibles
    MarketContext --> OperationLevels : niveles entry sl tp
    VolumeProfile --> ProfileRow : filas del histograma
    buildVolumeProfile ..> VolumeProfile : produce
    computeValueArea ..> ValueAreaBounds : limites de la value area
    Logical --> Rule : AND / OR
    Not --> Rule : negada
    Signal --> Rule : condición
    SignalConfig ..> PriceExpr : precio limit opcional
    Trigger --> PriceExpr : precio del disparador
    Strategy --> Signal : señales priorizadas
    Strategy --> Indicator : indicadores declarados
    Strategy --> Trigger : triggers por toque
    Strategy ..> MarketContext : buildContext
    Strategy ..> StrategyDecision : evaluate
    StrategyInstance --> Strategy
    Position --> Fill
    Portfolio --> Position
    RiskManager ..> RiskConfig
    createOrder ..> OrderSpec : construye
    RecordingBroker --> Account
    RecordingBroker ..> Trade : registra cierres
    RecordingBroker ..> Order : registra ordenes
    Experiment ..> BacktestResult : resultado
    Experiment ..> runBacktest : ejecuta
    runBacktest ..> BacktestResult : produce
    BacktestResult --> Metrics
    BacktestResult --> Trade

    %% ---- grafo de objetos entre subsistemas ----
    HistoricalBroker ..> Account : puerto (sin ciclo)
    HistoricalBroker --> ExecutionModel : modelo inyectado
    StrategyRunner --> Strategy
    StrategyRunner --> StrategyInstance
    StrategyRunner --> Broker
    StrategyRunner --> Portfolio
    StrategyRunner --> RiskManager
    StrategyRunner --> MarketClock : tiempo de simulacion (12A)
    StrategyRunner ..> DecisionOrderSubmission : primitiva de envio compartida
    TradingSession --> StrategyRunner : onCandle por vela
    TradingSession --> Portfolio
    TradingSession --> RiskManager
    TradingSession --> MarketClock : tiempo de simulacion (12A)
    TradingSession ..> Broker : decorado (decorateBroker, sin ciclo)
    TradingSession ..> Order : submitOrder manuales
    TradingSession ..> SessionStack : composition root (buildSessionStack)
    SessionHost <|-- MarketReplayEngine : hereda el esqueleto
    SessionHost <|-- TestForwardSession : hereda el esqueleto
    SessionLog <|-- ReplayLog : entradas (12D)
    MarketReplayEngine --> SessionLog : log (12D)
    TestForwardSession --> SessionLog : log (12D)
    runBacktest ..> TradingSession : motor compartido (7)
    MarketReplayEngine --> TradingSession : motor compartido (7)
    MarketReplayEngine ..> ReplayStep : devuelve por vela
    MarketReplayEngine ..> ReplayLogEntry : log (12D)
    ReplayLog ..> ReplayLogEntry : append-only
    replayIntervalMs ..> Timeframe : intervalo en tiempo real (7B)
    TestForwardSession --> TradingSession : motor compartido (7)
    TestForwardSession --> Confirmation : pausa a decidir
    TestForwardSession --> PendingTake : orden propia (2.1)
    PendingTake ..> TestForwardStrategy : silencia senales propias (2.1)
    TestForwardStrategy ..> Confirmation : produce la confirmacion (2.1)
    TestForwardSession ..> TestForwardBroker : decorador con hook de fill
    TestForwardBroker ..> Fill : notifica rellenos a la sesion
    confirmationPoints ..> Strategy : puntos de confirmacion (2.2)
    Experiment ..> ExperimentSnapshot : toSnapshot (Fase 6)
    ExperimentSnapshot ..> Trade : roundtrip toJSON / from
    compareExperiments ..> ExperimentSnapshot : filas comparadas (9)
    runOptimization ..> runBacktest : un backtest por combinacion (13)
    analyzeRobustness ..> OptimizationResult : informe de robustez (13)
    ExperimentRepository ..> ExperimentSnapshot : persiste (Storage)
    ExperimentRepository ..> Trade : reconstruye con Trade.from
    StrategyRepository ..> StrategySpec : persiste la spec (Storage)
    StorageCandleRepository ..> Candle : persiste (localStorage)
    IndexedDbCandleRepository ..> Candle : persiste (IndexedDB)
```

> `TestForwardStrategy` (interna de `testforward/session.ts`, no exportada) extiende `Strategy` para
> inyectar los overrides de TP/SL de la sesión y **suprimir** las señales de entrada/salida
> convirtiéndolas en `Confirmation` que decide el usuario (§2.1). Se dibuja aquí por su relación de
> herencia, aunque su clase vive en el módulo `testforward`.

## 3. Jerarquía de errores

Hay **29 clases de error en `src/domain/`**, todas extienden `DomainError`
(`src/domain/errors.ts`), fijan `this.name` y formatean el mensaje con
`invalidMessage(prefix, reason, raw)` (`"… (recibido: <valor>)"`). Dos errores adicionales extienden
`DomainError` pero viven **fuera** del dominio y se muestran aparte.

```mermaid
classDiagram
    direction TB
    class DomainError {
        <<abstract>>
        +name: string
        +message: string
    }

    class InvalidCandlesError
    class InvalidTimeframeError
    class InvalidCsvError
    class InvalidInstrumentError
    class InvalidPriceAlertError
    class InvalidPeriodError
    class InvalidConstantError
    class InvalidPriceExprError
    class MarketContextError
    class InvalidStrategyDefinitionError
    class InvalidStrategyTransitionError
    class InvalidOrderError
    class InvalidFillError
    class InvalidPositionError
    class InvalidExecutionModelError
    class InvalidPortfolioError
    class InvalidRiskError
    class TradingSessionError
    class ReplayError
    class TestForwardError
    class MarketClockError
    class InvalidTradeError
    class BacktestError
    class ExperimentError
    class MetricsError
    class OptimizationError
    class RobustnessError
    class InvalidRowsError
    class InvalidValueAreaPctError
    class InvalidProfileRangeError

    class MarketDataError
    class CorruptedStorageError

    DomainError <|-- InvalidCandlesError
    DomainError <|-- InvalidTimeframeError
    DomainError <|-- InvalidCsvError
    DomainError <|-- InvalidInstrumentError
    DomainError <|-- InvalidPriceAlertError
    DomainError <|-- InvalidPeriodError
    DomainError <|-- InvalidConstantError
    DomainError <|-- InvalidPriceExprError
    DomainError <|-- MarketContextError
    DomainError <|-- InvalidStrategyDefinitionError
    DomainError <|-- InvalidStrategyTransitionError
    DomainError <|-- InvalidOrderError
    DomainError <|-- InvalidFillError
    DomainError <|-- InvalidPositionError
    DomainError <|-- InvalidExecutionModelError
    DomainError <|-- InvalidPortfolioError
    DomainError <|-- InvalidRiskError
    DomainError <|-- TradingSessionError
    DomainError <|-- ReplayError
    DomainError <|-- TestForwardError
    DomainError <|-- MarketClockError
    DomainError <|-- InvalidTradeError
    DomainError <|-- BacktestError
    DomainError <|-- ExperimentError
    DomainError <|-- MetricsError
    DomainError <|-- OptimizationError
    DomainError <|-- RobustnessError
    DomainError <|-- InvalidRowsError
    DomainError <|-- InvalidValueAreaPctError
    DomainError <|-- InvalidProfileRangeError
    DomainError <|-- MarketDataError
    DomainError <|-- CorruptedStorageError
```

Los 29 del dominio, por paquete:

| Paquete         | Errores                                                                                                            |
| --------------- | ------------------------------------------------------------------------------------------------------------------ |
| `candles`       | `InvalidCandlesError`, `InvalidTimeframeError`, `InvalidCsvError`                                                  |
| `instruments`   | `InvalidInstrumentError`                                                                                           |
| `alerts`        | `InvalidPriceAlertError`                                                                                           |
| `indicators`    | `InvalidPeriodError`, `InvalidConstantError`                                                                       |
| `volumeProfile` | `InvalidRowsError`, `InvalidValueAreaPctError`, `InvalidProfileRangeError`                                         |
| `strategies`    | `InvalidPriceExprError`, `MarketContextError`, `InvalidStrategyDefinitionError`, `InvalidStrategyTransitionError`  |
| `execution`     | `InvalidOrderError`, `InvalidFillError`, `InvalidPositionError`, `InvalidExecutionModelError`, `InvalidTradeError` |
| `portfolio`     | `InvalidPortfolioError`, `InvalidRiskError`                                                                        |
| `trading`       | `TradingSessionError`                                                                                              |
| `time`          | `MarketClockError`                                                                                                 |
| `backtest`      | `BacktestError`, `ExperimentError`, `MetricsError`, `OptimizationError`, `RobustnessError`                         |
| `replay`        | `ReplayError`                                                                                                      |
| `testforward`   | `TestForwardError`                                                                                                 |

Fuera de `src/domain/`: `MarketDataError` (`src/api/marketDataProvider.ts`, fallos del proveedor de
velas) y `CorruptedStorageError` (`src/storage/errors.ts`, payload corrupto en `Storage`; se
re-exporta desde `candleRepository`).

> **Cambio respecto a versiones anteriores de este documento:** `SplitError` ya **no existe** — el
> test-forward automático por split dev/eval (`splitCandles`, `runTestForward`) se eliminó completo
> al implementar el test-forward interactivo (2026-11-14).

## 4. Flujo de ejecución (árbol de arriba abajo)

```mermaid
flowchart TB
    Candles["Candle[] — vela visible"] -->|"alimenta"| Runner["StrategyRunner.onCandle"]
    Runner -->|"1. avance"| Broker["Broker.advance"]
    Runner -->|"2. decisión"| Strategy["Strategy.evaluate"]
    Runner -->|"3. tamaño + envío"| Submit["submitDecisionOrder (compartido)"]
    Submit -->|"sizing"| Risk["RiskManager.entryQty / addQty"]
    Submit -->|"transición"| Instance["StrategyInstance.apply / onFill"]
    Submit -->|"construye"| Create["createOrder (presencia de precio ⇔ Limit)"]
    Create -->|"envía"| Broker
    Broker -->|evalúa| Model["ExecutionModel.evaluate"]
    Model -->|produce| Fill["Fill (price, fee)"]
    Fill -->|transiciones| Order["Order → Filled / Rejected"]
    Fill -->|efectivo| Portfolio["Portfolio.applyFill"]
    Portfolio -->|posición| Position["Position (avgEntry, PnL)"]
    Instance -->|eventos| Events["ExecutionEvent[]"]
```

**Invariante anti look-ahead:** dentro de `onCandle`, el **1. avance** (rellenos de órdenes previas)
ocurre antes de la **2. decisión** (cierre de la vela actual) y el envío después; una orden decidida
en la vela N solo puede rellenar en N+1 o después.

**Primitiva de envío única (refactor 2026-11-16):** `StrategyRunner.submitDecisionOrder` concentra
sizing, transición de instancia, construcción (`createOrder`) y envío. La usan `submitEntry`/
`submitExit` del propio runner y `TradingSession.submitDecisionOrder`, del que beben los caminos
manuales del replay y las órdenes aceptadas por el usuario en test-forward: misma semántica de
sizing/precio/orden en todos los caminos.

**Costes únicos (refactor 2026-12-01):** el cierre opcional al final del backtest
(`closePositionAtEnd`) rellena con `ExecutionModel.fillMarketAt`, no con una fórmula propia: el
slippage y la fee los decide siempre el modelo (`TradingSession.executionModel`), dentro o fuera
del ciclo de velas.

### Ciclo del replay interactivo (Fase 5, §7B)

```mermaid
flowchart TB
    User["Usuario (UI)"] -->|"Reproducir / Paso"| Engine["MarketReplayEngine.step"]
    Engine -->|"una vela"| Session["TradingSession.advance"]
    Session --> Runner["StrategyRunner.onCandle (mismo stack que el backtest)"]
    Runner -->|eventos| Engine
    Engine -->|"ReplayStep con events y log"| UI["Log + progreso + lectura"]
    User -->|"Comprar / Vender (fracción)"| Manual["manualBuy / manualSell"]
    Manual -->|"RiskManager + orden market"| Session
    Session -->|cursor| Chart["App recorta CandleChart e indicadores"]
```

El motor de reproducción es **uno** (§7): `runBacktest` lo recorre entero de golpe y
`MarketReplayEngine` vela a vela bajo control del usuario; la estrategia no distingue ambos casos
y nunca ve más allá de la vela procesada.

### Ciclo del test-forward interactivo (§2)

```mermaid
flowchart TB
    Start["TestForwardSession.start / jump"] -->|"elige punto aleatorio"| Points["confirmationPoints(strategy, candles)"]
    Points --> Loop["bucle de advance() vela a vela"]
    Loop --> Eval["TestForwardStrategy.evaluate"]
    Eval -->|"señal de entrada/salida"| Conf["Confirmation (pausa)"]
    Eval -->|"TP / SL / triggers / veto"| Auto["se ejecutan solos"]
    Conf -->|"status = awaiting"| User["Usuario decide"]
    User -->|"decide(true)"| Take["submitTake → submitDecisionOrder"]
    User -->|"decide(false)"| Discard["descarta / mantiene"]
    Take -->|"relleno en N+1"| Broker["TestForwardBroker.advance notifica el fill"]
    Broker -->|"actualiza la instancia"| Loop
    Loop -->|"sin velas pendientes"| Done["status = finished"]
```

La diferencia con el backtest es **quién decide**: el motor es el mismo `TradingSession`, pero las
señales de entrada/salida se convierten en `confirmation` que espera a `decide(take)`, mientras que
TP/SL, triggers y veto se ejecutan solos (§2.1.5).

## 5. Funciones libres y tipos no dibujados

No son clases, pero viven en `src/domain/` (y, para el barrido compartido del `Storage` y la
elección de proveedor de velas, en `src/storage/`):

| Archivo                             | Exporta                                                                                                                                                                                                                                                                                                    |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `errors.ts`                         | `formatValue(value)`, `invalidMessage(prefix, reason, raw)`, `describeError(error)` — fuente única del mensaje de un error capturado (la reutiliza toda la UI)                                                                                                                                             |
| `storage/store.ts`                  | `storeKeys(storage)`, `prefixedKeys(storage, prefix)`, `parseStoredJson(raw, key)`, `removeStored(storage, key)`, `clearPrefix(storage, prefix)` — claves/borrado/JSON compartidos por los repositorios con `Storage`                                                                                      |
| `storage/candleStoreChoice.ts`      | `loadCandleStore(storage)`, `saveCandleStore(storage, id)`, `DEFAULT_CANDLE_STORE` — elección del almacén de velas persistida en `ui:candle-store` (selector en la UI)                                                                                                                                     |
| `storage/providerChoice.ts`         | `loadProviderChoice(storage)`, `saveProviderChoice(storage, id)` — elección del proveedor de datos persistida en `ui:market-provider` (selector en la UI)                                                                                                                                                  |
| `storage/providerKeys.ts`           | `loadProviderKeys(storage)`, `saveProviderKeys(storage, keys)` — API keys del usuario por proveedor en `ui:provider-keys` (plan `live-feed-plan.md` D8; blob validado con `isProviderId`, fallo ⇒ `{}`)                                                                                                    |
| `storage/marketDatabase.ts`         | `openMarketDatabase(factory)`, `MARKET_DB_NAME`, `CANDLES_STORE` (legado), `CANDLES_BY_PROVIDER_STORE`, `INSTRUMENTS_STORE`, `toPromise`, `transactionDone` — apertura/upgrade v2 de la base de datos de mercado (velas + catálogos; la reutilizan los repositorios y los tests para sembrar datos crudos) |
| `providers/providerId.ts`           | `PROVIDER_IDS`, `DEFAULT_PROVIDER`, `isProviderId(value)`, `ProviderKeys` (tipo) — identidad de proveedor de datos (`ProviderId`) y sus keys, hoja consumida por `src/api` y `storage`                                                                                                                     |
| `alerts/priceAlert.ts`              | `crossesAlert(prev, next, price)` — ¿cruzó el objetivo entre dos precios consecutivos? (cualquier dirección, D2); `nextAlertId()`/`syncAlertSequence(alerts)` — secuencia de ids al patrón `syncBoxSequence` (solo sube y se re-adelanta a las restauradas)                                                |
| `numbers.ts`                        | `isUnitFraction(value)` — hoja compartida por `strategies`/`portfolio`/`replay`                                                                                                                                                                                                                            |
| `guards.ts`                         | `isRecord(value)`, `isFiniteNumber(value)`, `isPositiveNumber(value)` — predicados de forma compartidos por `strategies`, `storage`, `trading` y `backtest`                                                                                                                                                |
| `candles/normalize.ts`              | `normalizeCandles(raw)` — deduplica y ordena                                                                                                                                                                                                                                                               |
| `indicators/indicator.ts`           | `assertPeriod(period)`, `sortedByTime(candles)`                                                                                                                                                                                                                                                            |
| `volumeProfile/volumeProfile.ts`    | `buildVolumeProfile(candles, params)` — histograma FRVP puro (reparto por solape + POC/value area)                                                                                                                                                                                                         |
| `volumeProfile/valueArea.ts`        | `computeValueArea(volumes, valueAreaPct)`, `indexOfMax(values)` — algoritmo de value area de TradingView                                                                                                                                                                                                   |
| `volumeProfile/profileTimeframe.ts` | `resolveProfileWindow(from, toExclusive, maxBars?)`, `PROFILE_MAX_BARS` — temporalidad de cálculo del FRVP según la longitud del rango (plan `frvp-lower-timeframe-plan.md` D2/D3; sin TFs de segundos ni `30m` en el catálogo)                                                                            |
| `strategies/rules.ts`               | `resolveRef(context, ref, back)` — alias o constante                                                                                                                                                                                                                                                       |
| `strategies/priceExpr.ts`           | `series(id)`, `times(a, b)`, `formatPriceExpr(expr)`, `assertPriceExpr(expr)`, `evaluatePriceExpr(expr, context)`                                                                                                                                                                                          |
| `strategies/levelWarning.ts`        | `levelWarning(spec, candles)` — aviso de niveles invertidos (enmienda 16)                                                                                                                                                                                                                                  |
| `strategies/specContract.ts`        | `isOrderExecution(value)`, `requiresFraction(action)`, `fractionProblem(action, fraction)` — contrato (§1.4) compartido por `spec/validate` y `strategy`, para que forma y semántica no divergan                                                                                                           |
| `strategies/previewLevels.ts`       | `evaluatePreviewLevels(candles, spec)`, `indicatorIssue(spec, index, error)` — niveles de operación evaluados en la última vela, sin color ni etiqueta (los pinta la UI)                                                                                                                                   |
| `strategies/spec/types.ts`          | formas serializables: `StrategySpec`, `RuleSpec`, `IndicatorSpec`, `EntrySpec`, `TriggerSpec`, `ConditionOp`, `SeriesClass`, `SeriesClasses`, `OperationContext`, `TriggerAction`                                                                                                                          |
| `strategies/spec/validate.ts`       | `assertStrategySpec(value)`, `parseStrategySpec(value)`, `assertRuleSpec(value)` — forma → `InvalidStrategyDefinitionError`                                                                                                                                                                                |
| `strategies/spec/build.ts`          | `buildStrategy(spec)`, `buildRule(spec, classes)`, `buildIndicator(spec)` — semántica → `Strategy`                                                                                                                                                                                                         |
| `strategies/spec/aliases.ts`        | `operationAliases(context)`, `compatibleClasses(a, b)`, `seriesClasses(spec)`, `priceOperandAliases(classes, operations)`, `ruleOperandAliases(...)`, `classOfKind(kind)`                                                                                                                                  |
| `strategies/fingerprint.ts`         | `canonicalJson(value)`, `strategyFingerprint(strategy)`, `canonicalHash(value)` (§12C)                                                                                                                                                                                                                     |
| `execution/costs.ts`                | `withSlippage(price, bps)`, `withFee(price, bps)`, `feeFor(notional, bps)`, `BPS`                                                                                                                                                                                                                          |
| `execution/order.ts`                | `createOrder(spec)` — regla de tipo compartida (`null` ⇔ Market)                                                                                                                                                                                                                                           |
| `drawings/positionBox.ts`           | `positionFromClick(click)`, `positionWithLevels(box, levels)`, `positionLevels(box)`, `riskRewardRatio(box)`, `resizePositionLevel(box, level, price)` — reglas puras de las posiciones dibujadas                                                                                                          |
| `trading/config.ts`                 | `findConfigProblem(config)` — validación compartida de la config de sesión (§7)                                                                                                                                                                                                                            |
| `trading/logFormat.ts`              | `formatOrderSent(order)`, `formatManualOrderSent(order)`, `formatFill(fill, manual)`, `formatOrderRejected(...)`, `formatOrderCancelled(id)` (además el helper interno `formatAmount`)                                                                                                                     |
| `trading/sessionStack.ts`           | `buildSessionStack(config, decorateBroker?)` — composition root del stack de una sesión (§5/§7), fuente única de las piezas que ensambla `TradingSession`                                                                                                                                                  |
| `replay/speed.ts`                   | `replayIntervalMs(timeframe, speed)`, `REPLAY_SPEEDS`, `MIN_REPLAY_INTERVAL_MS`, `MAX_REPLAY_INTERVAL_MS`                                                                                                                                                                                                  |
| `testforward/confirmationPoints.ts` | `confirmationPoints(strategy, candles)` — índices de pausa posibles (§2.2)                                                                                                                                                                                                                                 |
| `backtest/backtest.ts`              | `runBacktest(config)`                                                                                                                                                                                                                                                                                      |
| `backtest/compare.ts`               | `compareExperiments(snapshots)`, `rankBy(rows, metric)` (§9)                                                                                                                                                                                                                                               |
| `backtest/metrics.ts`               | `netProfit`, `roi`, `maxDrawdown`, `sharpe`, `profitFactor`, `winRate`, `avgTrade`, `expectancy`, `computeMetrics(input)`                                                                                                                                                                                  |
| `backtest/ranking.ts`               | `sortByMetricDesc(items, metric)` — orden único del ranking (§9/§13): lo usan `rankBy`, la optimización y la UI                                                                                                                                                                                            |     |
| `backtest/optimization.ts`          | `runOptimization(config)`, `MAX_OPTIMIZATION_RUNS` (§13)                                                                                                                                                                                                                                                   |
| `backtest/robustness.ts`            | `analyzeRobustness(result, options)` (§13)                                                                                                                                                                                                                                                                 |

Tipos (alias/DTO de construcción): `CandleFields`, `CandleRange`, `CandleStoreId`, `ProviderId`, `ProviderKeys`, `StoredCatalog`, `TimeframeCode`, `CsvDelimiter`,
`CsvTimestampFormat`, `CsvColumnRef`, `CsvCandlesImporterOptions`, `SeriesRef`, `PriceSeriesRef`,
`PriceExpr`, `PriceLevel`, `OrderExecution`, `SignalAction`, `SignalConfig`, `StrategyDefinition`,
`StrategySpec`, `RuleSpec`, `IndicatorSpec`, `EntrySpec`, `TriggerSpec`, `TriggerAction`,
`ConditionOp`, `SeriesClass`, `SeriesClasses`, `OperationContext`, `OperationLevels`,
`BuiltinField`, `MarketContextData`, `StrategyDecision`, `StrategyEvent`, `StrategyTransition`,
`Indicator`, `IndicatorValue`, `VolumeProfile`, `ProfileRow`, `VolumeProfileParams`,
`ProfileWindow`, `ValueAreaBounds`, `Rule`, `OrderData`, `OrderSpec`, `FillData`, `ExecutionModel`, `MarketFillSpec`,
`ExecutionModelConfig`, `Account`, `Broker`, `TradeData`, `RiskConfig`, `TradingSessionConfig`, `SessionRiskConfig`, `ConfigProblem`, `BrokerDecorator`,
`SessionStack`, `SessionLogEntry`,
`CandleStep`, `ExecutionEvent`, `DecisionOrderRequest`, `DecisionOrderSubmission`, `BacktestConfig`,
`BacktestResult`, `Metrics`, `MetricsInput`, `EquityPoint`,
`ExperimentSnapshot`, `ComparisonField`, `ComparisonRow`, `ComparisonTable`, `OptimizationConfig`,
`OptimizationRun`, `OptimizationResult`, `StrategyFactory`, `RobustnessReport`, `SensitivityEntry`,
`ReplayStatus`, `ReplayLogKind`, `ReplayLogEntry`, `ReplayStep`, `TestForwardStatus`,
`ConfirmationKind`, `Confirmation`, `TestForwardLogKind`, `TestForwardLogEntry`, `PendingTakeHost`,
`PositionSide`, `PositionClick`, `PositionDraft`, `PositionLevels`, `LeveledBox`, `BoxLevelHandle`,
`StrategyLevelKind`, `StrategyLevel`, `EvaluatedLevels`, `FractionProblem`,
`AlertStatus`, `PriceAlertFields`.

> **Cambio respecto a versiones anteriores:** `TestForwardConfig` y `TestForwardRun` **ya no
> existen** (eran del test-forward automático por split, eliminado en 2026-11-14) y
> `SignalConfig.limitPrice: SeriesRef` se sustituyó por `SignalConfig.price: PriceExpr`
> (decisión 9: sin precios absolutos).

## 6. Convenciones del diagrama

- **Jerarquía vertical**: todos los diagramas usan `direction TB`/`flowchart TB` — raíz arriba,
  hijos debajo (herencia de padre a hijos, flujo de datos hacia abajo).
- **Visibilidad**: `+` público, `-` privado. Los `getters` se dibujan como campos (`state`, `cash`…).
- **Constructores estáticos** (`from`, `of`, `parse`, `detectDelimiter`) se muestran como métodos
  ordinarios.
- **Valores anulables** se escriben sin `|` (Mermaid no admite pipes en miembros); son `null` cuando
  el código lo indica: `Order.price`, `StrategyDecision.fraction/price/reason`,
  `IndicatorValue.value` (calentamiento), `Portfolio.position`, `Strategy.invalidationRule`,
  `Experiment.instrument`, `RiskManager.entryQty/addQty` y `TradingSession.addQty` (devuelven
  `number | null`), `MarketClock.now` (antes del primer avance), `StrategyRunner.submitDecisionOrder`
  (devuelve `null` si la operación no es admisible) y todos los campos `null`-ables de `Metrics`
  (`sharpe`, `profitFactor`, `winRate`, `avgTrade`, `expectancy` → se muestran como "—").
- `<<union>>` marca tipos de unión (`StrategyEvent`, `ExecutionEvent`, `PriceExpr`, `ReplayStatus`,
  `ReplayLogKind`, `TestForwardStatus`, `ComparisonField`); `<<enumeration>>` enums; `<<interned>>`
  value objects con caché (`Instrument`, `Timeframe`); `<<valueObject>>` VO inmutable;
  `<<function>>` funciones de caso de uso (`runBacktest`, `compareExperiments`/`rankBy`,
  `runOptimization`, `analyzeRobustness`, `createOrder`, `replayIntervalMs`, `confirmationPoints`).
- El diagrama de paquetes distingue **pertenencia** (sólida, raíz → paquete) de **dependencia de
  importación** (discontinua, paquete → paquete); no hay ciclos (el `execution ↔ portfolio` quedó
  eliminado con el puerto `Account` y `replay`/`testforward` dejaron de depender de `backtest` al
  mover `Trade`/`RecordingBroker` a `execution`). La jerarquía de errores va aparte (sección 3).
- Verificado con el parser real de Mermaid (`mermaid.parse`); las etiquetas de arista que contienen
  paréntesis u otros caracteres especiales van entre comillas dobles.
