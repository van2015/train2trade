import { StrategyDecision } from '@/domain/strategies/strategy'
import { SessionLogEntry } from '@/domain/trading/sessionLog'

/**
 * Tipos del protocolo de test-forward (§2.1), en su propio módulo: `session`
 * (el orquestador) y `pendingTake` (la máquina de la orden propia) los
 * comparten y declararlos en el orquestador cerraría un ciclo de imports.
 */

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
