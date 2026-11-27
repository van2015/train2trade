import { RecordingBroker } from '@/domain/execution/recordingBroker'
import { Candle } from '@/domain/candles/candle'
import { DomainError, invalidMessage } from '@/domain/errors'
import { Account } from '@/domain/execution/account'
import { Broker } from '@/domain/execution/broker'
import { Fill } from '@/domain/execution/fill'
import { MarketContext, OperationLevels } from '@/domain/strategies/marketContext'
import { Strategy, StrategyAction, StrategyDecision } from '@/domain/strategies/strategy'
import { SessionHost } from '@/domain/trading/sessionHost'
import { SessionLog, SessionLogEntry } from '@/domain/trading/sessionLog'
import { TradingSessionConfig } from '@/domain/trading/tradingSession'
import { confirmationPoints } from '@/domain/testforward/confirmationPoints'
import { PendingTake } from '@/domain/testforward/pendingTake'

/** Estado de la sesión (§2.1): `awaiting` = pausada esperando `decide()`. */
export type TestForwardStatus = 'idle' | 'awaiting' | 'finished'

export type ConfirmationKind = 'entry' | 'exit'

/** Confirmación pausada: la señal de la estrategia que el usuario debe decidir. */
export interface Confirmation {
  kind: ConfirmationKind
  decision: StrategyDecision
}

export type TestForwardLogKind =
  'confirmation' | 'decision' | 'order' | 'fill' | 'rejection' | 'event'

export interface TestForwardLogEntry extends SessionLogEntry {
  kind: TestForwardLogKind
}

export class TestForwardError extends DomainError {
  constructor(reason: string, raw?: unknown) {
    super('TestForwardError', invalidMessage('Sesión de test-forward inválida', reason, raw))
  }
}

const NONE: StrategyDecision = {
  action: StrategyAction.None,
  fraction: null,
  price: null,
  reason: null,
}

/**
 * Estrategia de la sesión (§2.1/§2.2): envuelve la definición del usuario y
 *
 * 1. inyecta los overrides de TP/SL de la sesión en el contexto (`sl`/`tp`
 *    efectivos; sin override → automático);
 * 2. **suprime** las señales de la estrategia (entrada y salida por regla) y
 *    las convierte en `confirmation` para que el usuario decida (§2.1.3);
 * 3. deja pasar TP/SL, triggers y veto tal cual (§2.1.5: se ejecutan solos).
 *
 * La fuente de la decisión se identifica por `reason === signal.name`
 * (formato `"acción: regla"`; los triggers usan `"acción @ expresión"` — sin
 * colisión posible), de modo que la prioridad la sigue decidiendo
 * `Strategy.evaluate` sin replicarla.
 */
class TestForwardStrategy extends Strategy {
  /** Confirmación detectada en la última evaluación (null si no hubo). */
  private confirmationValue: Confirmation | null = null
  /** Override de sesión: undefined = automático, null = desactivado, número = manual. */
  private slOverride: number | null | undefined = undefined
  private tpOverride: number | null | undefined = undefined
  /** Orden propia (entrada/salida aceptada) en vuelo → silencia nuevas señales. */
  private entryBlocked = false
  private exitBlocked = false

  constructor(base: Strategy) {
    super({
      name: base.name,
      version: base.version,
      indicators: base.indicators,
      signals: base.signals,
      invalidationRule: base.invalidationRule ?? undefined,
      takeProfit: base.takeProfit ?? undefined,
      stopLoss: base.stopLoss ?? undefined,
      triggers: base.triggers,
    })
  }

  /** Confirmación pausada pendiente de `decide()`; null si no la hubo (§2.1). */
  get confirmation(): Confirmation | null {
    return this.confirmationValue
  }

  /** Overrides de niveles (undefined = automático, null = desactivado, número = manual). */
  get levelOverrides(): { sl: number | null | undefined; tp: number | null | undefined } {
    return { sl: this.slOverride, tp: this.tpOverride }
  }

  /** Fija el override de un nivel (`sl`/`tp`) desde los controles de la sesión (§2.3). */
  setLevelOverride(kind: 'sl' | 'tp', value: number | null | undefined): void {
    if (kind === 'sl') this.slOverride = value
    else this.tpOverride = value
  }

  /** Orden propia aceptada en vuelo → no se piden nuevas del mismo tipo (§2.1). */
  blockOwnOrder(kind: ConfirmationKind): void {
    if (kind === 'entry') this.entryBlocked = true
    else this.exitBlocked = true
  }

  /** Resolución de la orden propia de `kind` → vuelve a admitir señales. */
  releaseOwnOrder(kind: ConfirmationKind): void {
    if (kind === 'entry') this.entryBlocked = false
    else this.exitBlocked = false
  }

  /** Resolución de la orden propia → ninguna queda silenciada. */
  releaseOwnOrders(): void {
    this.entryBlocked = false
    this.exitBlocked = false
  }

  override evaluate(context: MarketContext, open: boolean): StrategyDecision {
    const decision = super.evaluate(this.injectLevels(context), open)
    this.confirmationValue = null

    if (
      decision.action !== StrategyAction.RequestEntry &&
      decision.action !== StrategyAction.RequestExit
    ) {
      return decision
    }
    if (!this.fromSignal(decision)) return decision // trigger u otra fuente → sola

    const kind = decision.action === StrategyAction.RequestEntry ? 'entry' : 'exit'
    const blocked = kind === 'entry' ? this.entryBlocked : this.exitBlocked
    if (!blocked) this.confirmationValue = { kind, decision }
    return NONE // la ejecución de la señal la decide el usuario
  }

  /** ¿La decisión salió de una señal (regla) y no de un trigger o nivel? */
  private fromSignal(decision: StrategyDecision): boolean {
    return this.signals.some(
      (signal) => signal.action === decision.action && signal.name === decision.reason,
    )
  }

  /** Contexto con los overrides de sesión inyectados (fusiona con los actuales). */
  private injectLevels(context: MarketContext): MarketContext {
    const levels: OperationLevels = {}
    if (this.slOverride !== undefined) levels.sl = this.slOverride
    if (this.tpOverride !== undefined) levels.tp = this.tpOverride
    return context.withLevels(levels)
  }
}

/**
 * Decorador que notifica a la sesión los rellenos **durante** `advance` (paso 3
 * del runner, antes de evaluar): así la instancia de las órdenes aceptadas por
 * el usuario transiciona con exactitud de una vela y los SL/TP/exitRule de la
 * vela del relleno ya la ven abierta (sin hueco anti look-ahead).
 */
export class TestForwardBroker extends RecordingBroker {
  private readonly onFillHook: (fill: Fill) => void

  constructor(inner: Broker, account: Account, onFillHook: (fill: Fill) => void) {
    super(inner, account)
    this.onFillHook = onFillHook
  }

  override advance(candle: Candle): Fill[] {
    const fills = super.advance(candle)
    for (const fill of fills) this.onFillHook(fill)
    return fills
  }
}

/**
 * Test-forward interactivo (§2.1/§2.2): controla el tiempo sobre el motor
 * compartido `TradingSession` (§7 — mismo motor que backtest y replay) con la
 * diferencia de que **las señales de entrada/salida de la estrategia esperan
 * al usuario** (`decide(take)`), mientras TP/SL, triggers y veto se ejecutan
 * solos.
 *
 * - `start`/`jump` eligen un punto futuro de `confirmationPoints` con el RNG
 *   inyectado (§2.1.2); `step` procesa una vela. Las salidas por regla
 *   interrumpen cualquier avance; las entradas intermedias de un `jump` se
 *   descartan (el destino manda, §2.1.4).
 * - **Anti look-ahead**: `decide(true)` en la vela N envía la orden (mismo
 *   sizing/precio que el runner) y rellena en la apertura de N+1.
 * - Determinista con RNG inyectado (§12C): `reset()` reconstruye el stack.
 */
export class TestForwardSession extends SessionHost<TestForwardBroker> {
  private readonly random: () => number
  private readonly pointsValue: readonly number[]

  private strategyValue: TestForwardStrategy
  private statusValue: TestForwardStatus = 'idle'
  private confirmationValue: Confirmation | null = null
  private readonly logEntries = new SessionLog<TestForwardLogEntry>()
  /** Orden propia aceptada por el usuario: su ciclo de vida vive en `PendingTake`. */
  private readonly pendingTake = new PendingTake({
    submitDecisionOrder: (request) => this.sessionValue.submitDecisionOrder(request),
    cancelOrder: (orderId) => this.sessionValue.cancelOrder(orderId),
    instance: () => this.sessionValue.instance,
    blockOwnOrder: (kind) => this.strategyValue.blockOwnOrder(kind),
    releaseOwnOrder: (kind) => this.strategyValue.releaseOwnOrder(kind),
    releaseOwnOrders: () => this.strategyValue.releaseOwnOrders(),
    log: (kind, text) => this.pushLog(kind, text),
  })

  constructor(config: TradingSessionConfig, random: () => number = Math.random) {
    // Antes del `super()`: la sesión nace ya con la estrategia envuelta.
    const strategy = new TestForwardStrategy(config.strategy)
    super(
      config,
      (inner, account) =>
        new TestForwardBroker(inner, account, (fill) => this.pendingTake.handleFill(fill)),
      { ...config, strategy },
    )
    this.strategyValue = strategy
    this.random = random
    this.pointsValue = confirmationPoints(config.strategy, config.candles)
  }

  get status(): TestForwardStatus {
    return this.statusValue
  }

  /** Confirmación pausa pendiente; null en cualquier otro estado. */
  get confirmation(): Confirmation | null {
    return this.confirmationValue
  }

  /** Puntos de entrada estadoless (§2.2): destinos posibles de `jump`. */
  get points(): readonly number[] {
    return [...this.pointsValue]
  }

  /** Estrategia en ejecución (declara `takeProfit`/`stopLoss` para los controles, §2.3). */
  get strategy(): Strategy {
    return this.strategyValue
  }

  /** Overrides de niveles (undefined = automático, null = desactivado, número = manual). */
  get levelOverrides(): { sl: number | null | undefined; tp: number | null | undefined } {
    return this.strategyValue.levelOverrides
  }

  /** Log de decisiones (§2.1), en orden; copia estable para la UI. */
  get log(): readonly TestForwardLogEntry[] {
    return this.logEntries.snapshot()
  }

  /**
   * Salta a un punto de confirmación futuro al azar y pausa en él (§2.1.2).
   * Sin candidatos → procesa el resto y termina.
   */
  start(): void {
    this.jump()
  }

  /**
   * Decide la confirmación pausada: `true` = tomar (entrada) / cerrar (salida);
   * `false` = descartar / mantener. Sin pausa → `TestForwardError`.
   */
  decide(take: boolean): void {
    const confirmation = this.confirmationValue
    if (this.statusValue !== 'awaiting' || confirmation === null) {
      throw new TestForwardError('no hay confirmación pendiente que decidir', this.statusValue)
    }
    this.confirmationValue = null
    this.statusValue = 'idle'

    if (!take) {
      const text = confirmation.kind === 'entry' ? 'Entrada descartada' : 'Salida mantenida'
      this.pushLog('decision', text)
      this.syncFinished()
      return
    }
    this.pendingTake.submit(confirmation)
    this.syncFinished()
  }

  /** Procesa exactamente una vela; pausa ante cualquier confirmación (§2.1.4). */
  step(): void {
    this.assertAdvance()
    this.advanceOne(this.sessionValue.cursor)
  }

  /** Salta a un punto futuro al azar; sin candidatos → corre hasta el final. */
  jump(): void {
    this.assertAdvance()
    const target = this.pickTarget()
    if (target === null) {
      this.runToEnd()
      return
    }
    while (this.sessionValue.cursor <= target && !this.sessionValue.finished) {
      this.advanceOne(target)
      if (this.statusValue === 'awaiting') break
    }
    this.syncFinished()
  }

  /**
   * Reinicia con la misma config: stack nuevo, `idle`, log vacío y overrides
   * a automático (§12C: misma config → mismo recorrido con el mismo RNG).
   */
  reset(): void {
    this.strategyValue = new TestForwardStrategy(this.config.strategy)
    this.rebuild({ ...this.config, strategy: this.strategyValue })
    this.statusValue = 'idle'
    this.confirmationValue = null
    this.pendingTake.reset()
    this.logEntries.reset()
  }

  /**
   * Take-profit: `enabled=false` → desactivado; `price=null` con `enabled` →
   * automático (la expresión de la estrategia); número → override manual.
   * Solo surte efecto si la estrategia declara el nivel (§1.5).
   */
  setTakeProfit(price: number | null, enabled: boolean): void {
    this.strategyValue.setLevelOverride('tp', this.levelOverride(price, enabled, 'takeProfit'))
  }

  /** Igual que `setTakeProfit` para el stop-loss. */
  setStopLoss(price: number | null, enabled: boolean): void {
    this.strategyValue.setLevelOverride('sl', this.levelOverride(price, enabled, 'stopLoss'))
  }

  private levelOverride(
    price: number | null,
    enabled: boolean,
    field: string,
  ): number | null | undefined {
    if (!enabled) return null
    if (price === null) return undefined
    if (typeof price !== 'number' || !Number.isFinite(price)) {
      throw new TestForwardError(`${field}: el precio debe ser un número finito`, price)
    }
    return price
  }

  /** Transiciones inválidas: pausa pendiente o sesión terminada. */
  private assertAdvance(): void {
    if (this.statusValue === 'awaiting') {
      throw new TestForwardError(
        'hay una confirmación pendiente: usa decide() antes de continuar',
        'awaiting',
      )
    }
    if (this.statusValue === 'finished' || this.sessionValue.finished) {
      throw new TestForwardError('la sesión ya terminó; reinicia para volver a empezar', 'finished')
    }
  }

  /** Siguiente punto futuro al azar; `null` si no quedan candidatos. */
  private pickTarget(): number | null {
    const cursor = this.sessionValue.cursor
    const candidates = this.pointsValue.filter((point) => point >= cursor)
    if (candidates.length === 0) return null
    const index = Math.min(Math.floor(this.random() * candidates.length), candidates.length - 1)
    return candidates[index] ?? null
  }

  /** Procesa una vela y gestiona la confirmación resultante. */
  private advanceOne(entryTarget: number | null): void {
    const step = this.sessionValue.advance()
    this.pendingTake.resolve(step.events)

    const found = this.strategyValue.confirmation
    if (found !== null) {
      const index = this.sessionValue.cursor - 1
      const pauseHere = found.kind === 'exit' || (entryTarget !== null && index === entryTarget)
      if (pauseHere) this.pause(found)
    }
    this.syncFinished()
  }

  /** Pausa la sesión sobre una confirmación (§2.1.2). */
  private pause(found: Confirmation): void {
    this.confirmationValue = found
    this.statusValue = 'awaiting'
    const label = found.kind === 'entry' ? 'entrada' : 'salida'
    this.pushLog('confirmation', `Confirmación de ${label}: ${found.decision.reason ?? 'señal'}`)
  }

  /** Corre el resto de velas; una salida por regla interrumpe (§2.2). */
  private runToEnd(): void {
    while (!this.sessionValue.finished) {
      this.advanceOne(null)
      if (this.statusValue === 'awaiting') return
    }
    this.statusValue = 'finished'
  }

  /** `idle` + sin velas pendientes → `finished`. */
  private syncFinished(): void {
    if (this.statusValue === 'idle' && this.sessionValue.finished) {
      this.statusValue = 'finished'
    }
  }

  private pushLog(kind: TestForwardLogKind, text: string): void {
    this.logEntries.push({ time: this.sessionValue.referenceTime(), kind, text })
  }
}
