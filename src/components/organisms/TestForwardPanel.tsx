import { useState } from 'react'
import { describeError } from '@/domain/errors'
import { Candle } from '@/domain/candles/candle'
import { Timeframe } from '@/domain/candles/timeframe'
import { buildStrategy, StrategySpec } from '@/domain/strategies/spec'
import { TestForwardSession } from '@/domain/testforward/session'
import { DEFAULT_PARAMS, fundingOf, Params, validate } from '@/components/utils/backtestForm'
import { Button } from '@/components/atoms/Button'
import { ErrorText } from '@/components/atoms/ErrorText'
import { ExperimentParamsForm } from '@/components/molecules/ExperimentParamsForm'
import { NoCandlesHint } from '@/components/molecules/NoCandlesHint'
import { StrategyHint } from '@/components/molecules/StrategyHint'

export interface TestForwardPanelProps {
  candles: readonly Candle[]
  /** Para la anualización del Sharpe de la sesión. */
  timeframe: Timeframe
  /** Estrategia activa (§1.9); indicadores, reglas y precios viven en la spec. */
  strategy: StrategySpec | null
  /** Nueva sesión (§2.3): el gráfico se corta y se abre su pestaña. */
  onStart: (session: TestForwardSession) => void
}

/**
 * Formulario de test-forward interactivo (§2.3): estrategia activa +
 * capital/fee/slippage e **Iniciar sesión**. La sesión arranca con el salto
 * inicial al azar (§2.1.2) y su UI (tomar/descartar, paso, salto, TP/SL) vive
 * en la pestaña Test-Forward (`TestForwardSessionView`, patrón Replay). La
 * sesión **no** genera `ExperimentSnapshot` (decisiones humanas + `Math.random`,
 * riesgo §): sus resultados son el log y la equity en la pestaña.
 */
export function TestForwardPanel({ candles, timeframe, strategy, onStart }: TestForwardPanelProps) {
  const [params, setParams] = useState<Params>(DEFAULT_PARAMS)
  const [error, setError] = useState<string | null>(null)

  const update = (key: keyof Params, value: string) =>
    setParams((previous) => ({ ...previous, [key]: value }))

  const handleStart = () => {
    if (strategy === null) return
    const parsed = validate(params)
    if (!parsed.ok) {
      setError(parsed.error)
      return
    }

    try {
      const session = new TestForwardSession({
        strategy: buildStrategy(strategy),
        candles,
        timeframe,
        ...fundingOf(parsed),
      })
      session.start() // salto inicial a un punto aleatorio (§2.1.2)
      setError(null)
      onStart(session)
    } catch (caught) {
      setError(describeError(caught))
    }
  }

  return (
    <section className="testforward-panel" aria-label="Test-Forward">
      <h2 className="panel-title">Test-Forward</h2>

      {candles.length === 0 && (
        <NoCandlesHint testId="tf-empty" purpose="ejecutar un test-forward" />
      )}

      <StrategyHint strategy={strategy} prefix="tf" />

      <ExperimentParamsForm value={params} onChange={update} />

      <Button onClick={handleStart} disabled={candles.length === 0 || strategy === null}>
        Iniciar sesión
      </Button>

      <ErrorText error={error} testId="tf-error" />
    </section>
  )
}
