import { formatChartTime } from '@/components/utils/chartData'

/** Entradas del log que se pintan (el dominio guarda todas). */
const VISIBLE_LOG_ENTRIES = 100

/** Lo que la UI necesita de una entrada de log de sesión (replay o test-forward). */
export interface SessionLogEntry {
  readonly time: number
  readonly text: string
}

export interface SessionLogProps {
  entries: readonly SessionLogEntry[]
  /** `data-testid` del contenedor (`tf-log` | `replay-log`). */
  testId: string
}

/** Log de decisiones de una sesión: las últimas entradas visibles, en orden. */
export function SessionLog({ entries, testId }: SessionLogProps) {
  const start = Math.max(0, entries.length - VISIBLE_LOG_ENTRIES)
  return (
    <ul className="replay-log" role="log" data-testid={testId}>
      {entries.slice(start).map((entry, index) => (
        <li key={start + index}>
          <span className="replay-log__time">{formatChartTime(entry.time)}</span> {entry.text}
        </li>
      ))}
    </ul>
  )
}
