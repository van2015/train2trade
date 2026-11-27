import { Fill } from '@/domain/execution/fill'
import { Order, OrderStatus } from '@/domain/execution/order'
import { StrategyState, type StrategyInstance } from '@/domain/strategies/strategyInstance'
import { formatFill, formatOrderSent } from '@/domain/trading/logFormat'
import type { DecisionOrderRequest, DecisionOrderSubmission } from '@/domain/trading/strategyRunner'
import type {
  Confirmation,
  ConfirmationKind,
  TestForwardLogKind,
} from '@/domain/testforward/session'

/** Lo que la máquina necesita de su sesión para mover la orden propia. */
export interface PendingTakeHost {
  /** Envía la orden con el sizing compartido del runner (§6/§8). */
  submitDecisionOrder(
    request: Omit<DecisionOrderRequest, 'referencePrice' | 'time'>,
  ): DecisionOrderSubmission | null
  cancelOrder(orderId: string): void
  /** Instancia de la sesión, leída en cada evento (el stack se reconstruye en `reset`). */
  instance(): StrategyInstance
  blockOwnOrder(kind: ConfirmationKind): void
  releaseOwnOrder(kind: ConfirmationKind): void
  releaseOwnOrders(): void
  log(kind: TestForwardLogKind, text: string): void
}

/**
 * Ciclo de vida de la **orden propia** de test-forward (§2.1): la que nace de
 * una confirmación aceptada por el usuario. Es el paralelo del "orden pendiente"
 * de `StrategyRunner`, pero resuelta aquí porque decide el usuario: envío →
 * relleno → resolución (o veto que la retira), con el log de cada paso.
 *
 * `null` de partida: no hay orden en vuelo. `reset()` la retira al reiniciar.
 */
export class PendingTake {
  private order: Order | null = null
  private kind: ConfirmationKind | null = null
  private fill: Fill | null = null
  private seq = 0

  constructor(private readonly host: PendingTakeHost) {}

  /** Orden propia aceptada por el usuario (mismo sizing/precio que el runner). */
  submit(confirmation: Confirmation): void {
    const isEntry = confirmation.kind === 'entry'

    const submission = this.host.submitDecisionOrder({
      decision: confirmation.decision,
      kind: confirmation.kind,
      nextId: () => {
        this.seq += 1
        return `t${this.seq}`
      },
    })

    if (submission === null) {
      const text = isEntry ? 'Entrada no admitida (riesgo)' : 'Salida no admitida (sin posición)'
      this.host.log('decision', text)
      return
    }

    this.host.log('decision', isEntry ? 'Entrada tomada' : 'Salida ejecutada')
    if (submission.transition.event !== null) this.host.log('event', submission.transition.event)

    this.order = submission.order
    this.kind = confirmation.kind
    this.host.blockOwnOrder(confirmation.kind)

    this.host.log('order', formatOrderSent(submission.order))
  }

  /**
   * Relleno notificado por `TestForwardBroker.advance` durante el paso 3 del
   * runner (antes de evaluar): la instancia queda abierta/cerrada para la
   * misma vela del relleno (sin hueco anti look-ahead).
   */
  handleFill(fill: Fill): void {
    if (this.order === null || fill.orderId !== this.order.id) return

    const expected =
      this.kind === 'entry' ? StrategyState.WaitingForEntryFill : StrategyState.WaitingForExitFill
    const instance = this.host.instance()
    if (instance.state !== expected) return // el veto u otro motivo ya movió el ciclo

    const transition = instance.onFill()
    this.fill = fill
    if (transition.event !== null) this.host.log('event', transition.event)
  }

  /** Resolución tras cada avance (relleno, rechazo o retirada por veto). */
  resolve(events: readonly string[]): void {
    const order = this.order
    if (order === null) return

    if (order.isPending) {
      // El veto retira la orden de entrada aceptada (misma semántica que el runner).
      if (this.kind === 'entry' && events.includes('EntryCancelled')) {
        this.host.cancelOrder(order.id)
        this.clear()
        this.host.releaseOwnOrder('entry')
        this.host.log('rejection', `Orden de entrada retirada por veto (${order.id})`)
      }
      return
    }

    if (order.status === OrderStatus.Filled) {
      const fill = this.fill
      this.fill = null
      if (fill !== null) {
        this.host.log('fill', formatFill(fill))
      }
    } else {
      const reason = order.rejectReason ?? order.status
      this.host.log('rejection', `Orden no ejecutada (${order.id}): ${reason}`)
    }
    this.clear()
    this.host.releaseOwnOrders()
  }

  /** Orden fuera de vuelo y contador de ids a cero (reset de la sesión). */
  reset(): void {
    this.clear()
    this.seq = 0
  }

  private clear(): void {
    this.order = null
    this.kind = null
    this.fill = null
  }
}
