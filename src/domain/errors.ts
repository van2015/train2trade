/** Formatea un valor desconocido para mostrarlo en un mensaje de error. */
export function formatValue(value: unknown): string {
  if (typeof value === 'string') return `"${value}"`
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'un array'
  if (typeof value === 'object') return 'un objeto'
  return String(value)
}

/** Mensaje de un error capturado: `Error.message` o la representación del valor. */
export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Mensaje estándar de validación: `${prefix}: ${reason} (recibido: ${formatValue(raw)})`. */
export function invalidMessage(prefix: string, reason: string, raw: unknown): string {
  return `${prefix}: ${reason} (recibido: ${formatValue(raw)})`
}

/** Base de los errores de dominio: fija `this.name` y admite `cause` (ES2022). */
export abstract class DomainError extends Error {
  constructor(name: string, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = name
  }
}
