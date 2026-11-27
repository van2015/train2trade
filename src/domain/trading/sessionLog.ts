/** Formato común de una entrada de log de sesión (§12D). */
export interface SessionLogEntry {
  /** Tiempo de simulación (§12A). */
  readonly time: number
  readonly text: string
}

/**
 * Log append-only: `snapshot` devuelve copia estable para la UI y `reset` lo
 * vacía al reiniciar (§12C). Replay lo extiende con el barrido de órdenes y
 * test-forward lo usa tal cual.
 */
export class SessionLog<T extends SessionLogEntry> {
  private entries: T[] = []

  snapshot(): readonly T[] {
    return [...this.entries]
  }

  get length(): number {
    return this.entries.length
  }

  slice(fromIndex: number): readonly T[] {
    return this.entries.slice(fromIndex)
  }

  push(entry: T): void {
    this.entries.push(entry)
  }

  reset(): void {
    this.entries = []
  }
}
