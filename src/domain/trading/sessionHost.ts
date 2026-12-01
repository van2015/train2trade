import { Broker } from '@/domain/execution/broker'
import { BrokerDecorator, TradingSessionConfig } from '@/domain/trading/config'
import { TradingSession } from '@/domain/trading/tradingSession'

/**
 * Esqueleto de los motores que gobiernan el tiempo sobre `TradingSession` (§7):
 * conservan config y decorador y (re)construyen el stack con la config
 * **derivada** del motor (test-forward envuelve la estrategia, replay no).
 * Vive en `trading/` porque el motor de experimentación no reimplementa otro
 * Trading Engine (§14), solo lo gobierna.
 *
 * El subtipo monta el stack en su `super(...)` (3.er argumento) y `rebuild()`
 * lo rehace en `reset()` (§12C: misma config → mismo recorrido).
 */
export abstract class SessionHost<B extends Broker = Broker> {
  /** Config de origen: base con la que cada motor deriva la suya. */
  protected readonly config: TradingSessionConfig
  private readonly decorateBroker: BrokerDecorator<B>
  protected sessionValue: TradingSession<B>

  protected constructor(
    config: TradingSessionConfig,
    decorateBroker: BrokerDecorator<B>,
    derived: TradingSessionConfig = config,
  ) {
    this.config = config
    this.decorateBroker = decorateBroker
    this.sessionValue = new TradingSession(derived, decorateBroker)
  }

  get session(): TradingSession<B> {
    return this.sessionValue
  }

  /** Velas procesadas; 0 antes del primer avance. */
  get cursor(): number {
    return this.sessionValue.cursor
  }

  protected rebuild(derived: TradingSessionConfig = this.config): void {
    this.sessionValue = new TradingSession(derived, this.decorateBroker)
  }
}
