import { SessionLogEntry } from '@/domain/trading/sessionLog'
import { formatChartTime } from '@/components/utils/chartFormat'

/** Entradas que se pintan: el dominio guarda todas. */
const VISIBLE_LOG_ENTRIES = 100

export interface SessionLogProps {
  entries: readonly SessionLogEntry[]
  /** `data-testid` del contenedor (`tf-log` | `replay-log`). */
  testId: string
}

/** Últimas entradas del log de una sesión, en orden. */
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
