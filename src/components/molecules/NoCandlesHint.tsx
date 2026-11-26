import { Hint } from '@/components/atoms/Hint'

export interface NoCandlesHintProps {
  /** `data-testid` del aviso (uno por panel). */
  testId: string
  /** Qué impide hacer la falta de velas, p. ej. «ejecutar un backtest». */
  purpose: string
}

/** Aviso de panel sin datos: la descarga/importación es previa a cualquier acción. */
export function NoCandlesHint({ testId, purpose }: NoCandlesHintProps) {
  return <Hint data-testid={testId}>Sin velas: descarga o importa datos para {purpose}.</Hint>
}
