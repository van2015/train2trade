import { isUnitFraction } from '@/domain/numbers'

/**
 * Contrato de una definición de estrategia (§1.4) **compartido** por la capa
 * de forma (`spec/validate.ts`, que lee el DTO serializable) y la semántica
 * (`strategy.ts`, que construye los objetos de dominio): mismas reglas en los
 * dos formatos de entrada, en un solo sitio para que no divergan.
 *
 * Hoja: no importa de `strategy` (rompería el árbol `strategies` hacia su
 * orquestador) ni de `spec/`.
 */

/** Ejecución de una orden (decisión 6): `limit` lleva el precio, `market` no. */
export type OrderExecution = 'limit' | 'market'

/** `true` si `value` es una ejecución conocida (`limit` o `market`). */
export function isOrderExecution(value: unknown): value is OrderExecution {
  return value === 'limit' || value === 'market'
}

/**
 * Fracción obligatoria solo en `request_add`/`request_reduce` (§8): el resto
 * de acciones no admite fracción.
 */
export function requiresFraction(action: string): boolean {
  return action === 'request_add' || action === 'request_reduce'
}

/** Qué incumple la regla de fracción de `action`; `null` si la cumple. */
export type FractionProblem = 'missing' | 'forbidden'

/**
 * Regla de `fraction` por acción: exigida en (0, 1] cuando la acción la pide
 * y prohibida en el resto. Cada capa traduce el problema a su propio mensaje.
 */
export function fractionProblem(action: string, fraction: unknown): FractionProblem | null {
  const required = requiresFraction(action)
  if (required && !isUnitFraction(fraction)) return 'missing'
  if (!required && fraction !== undefined) return 'forbidden'
  return null
}
