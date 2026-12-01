import { useEffect, useState } from 'react'
import { describeError } from '@/domain/errors'
import { Candle } from '@/domain/candles/candle'
import { evaluatePriceExpr } from '@/domain/strategies/priceExpr'
import { Strategy } from '@/domain/strategies/strategy'
import { TestForwardSession } from '@/domain/testforward/session'
import { formatChartPrice, formatChartTime } from '@/components/utils/chartFormat'
import { Field } from '@/components/atoms/Field'
import { Button } from '@/components/atoms/Button'
import { ErrorText } from '@/components/atoms/ErrorText'
import { Hint } from '@/components/atoms/Hint'
import { SessionLog } from '@/components/molecules/SessionLog'
import { SessionReadout } from '@/components/molecules/SessionReadout'

export interface TestForwardSessionViewProps {
  session: TestForwardSession | null
  /** Velas completas: si cambian, la sesión se descarta (patrón Replay). */
  candles: readonly Candle[]
  onProgress: (cursor: number | null) => void
}

const STATUS_LABELS = {
  idle: 'En curso',
  awaiting: 'Esperando decisión',
  finished: 'Terminado',
} as const

/**
 * UI de la sesión de test-forward (§2.3, patrón Replay): se monta **siempre**
 * en la pestaña Test-Forward (oculta fuera de ella) para no perder la sesión.
 * Decide confirmaciones (tomar/descartar · cerrar/mantener), avanza paso a
 * paso o salta al azar, gestiona los overrides de TP/SL y pinta progreso,
 * cuenta y log. La lógica vive en `TestForwardSession`; aquí solo se coordina
 * el estado de React.
 */
export function TestForwardSessionView({
  session,
  candles,
  onProgress,
}: TestForwardSessionViewProps) {
  const [error, setError] = useState<string | null>(null)
  // Mutaciones in-place del dominio: este contador fuerza el re-render.
  const [, setTick] = useState(0)
  const [tpInput, setTpInput] = useState('')
  const [slInput, setSlInput] = useState('')

  useEffect(() => {
    if (session !== null && session.session.candles !== candles) {
      onProgress(null)
    }
  }, [session, candles, onProgress])

  if (session === null) {
    return (
      <section className="tf-session" aria-label="Sesión de test-forward">
        <Hint data-testid="tf-session-empty">
          Sin sesión: inicia un test-forward desde Experimentos.
        </Hint>
      </section>
    )
  }

  const runAction = (action: () => void) => {
    try {
      action()
      setError(null)
      onProgress(session.cursor)
      setTick((value) => value + 1)
    } catch (caught) {
      setError(describeError(caught))
    }
  }

  const cursor = session.cursor
  const awaiting = session.status === 'awaiting'
  const finished = session.status === 'finished'
  const confirmation = session.confirmation
  const strategy: Strategy = session.strategy
  const overrides = session.levelOverrides

  const lastCandle = cursor > 0 ? candles[cursor - 1] : candles[0]
  const markPrice = lastCandle?.close ?? 0
  const position = session.session.portfolio.position ?? null
  const pending = session.session.broker.pendingOrders().length
  const pendingPoints = session.points.filter((point) => point >= cursor).length

  /** Valor automático del nivel (la expresión de la estrategia sobre lo visto). */
  const levelAutoValue = (kind: 'tp' | 'sl'): number | null => {
    const level = kind === 'tp' ? strategy.takeProfit : strategy.stopLoss
    if (level === null || cursor === 0) return null
    const context = strategy.buildContext(candles.slice(0, cursor), {
      entry: position !== null && position.isOpen ? position.avgEntryPrice : null,
    })
    return evaluatePriceExpr(level.price, context)
  }

  const applyLevel = (kind: 'tp' | 'sl', price: number | null, enabled: boolean) => {
    if (kind === 'tp') session.setTakeProfit(price, enabled)
    else session.setStopLoss(price, enabled)
  }

  const applyManualLevel = (kind: 'tp' | 'sl') => {
    const label = kind === 'tp' ? 'Take profit' : 'Stop loss'
    const raw = kind === 'tp' ? tpInput : slInput
    const value = Number(raw)
    if (raw.trim() === '' || !Number.isFinite(value)) {
      setError(`${label}: indica un precio numérico`)
      return
    }
    runAction(() => applyLevel(kind, value, true))
  }

  /** Bloque de control de un nivel: solo si la estrategia lo declara (§1.5). */
  const levelBlock = (kind: 'tp' | 'sl') => {
    const level = kind === 'tp' ? strategy.takeProfit : strategy.stopLoss
    if (level === null) return null

    const label = kind === 'tp' ? 'Take profit' : 'Stop loss'
    const override = kind === 'tp' ? overrides.tp : overrides.sl
    const mode = override === undefined ? 'auto' : override === null ? 'off' : 'manual'
    const effective =
      mode === 'manual' && typeof override === 'number' ? override : levelAutoValue(kind)
    const display =
      mode === 'off'
        ? 'desactivado'
        : effective !== null
          ? `${formatChartPrice(effective)}${mode === 'manual' ? ' (manual)' : ''}`
          : 'automático'

    return (
      <div className="tf-level" data-testid={`tf-${kind}`}>
        <span data-testid={`tf-${kind}-value`}>
          {label}: {display}
        </span>
        <Field label={<>{label} manual</>}>
          <input
            type="number"
            step="any"
            aria-label={`${label} precio manual`}
            value={kind === 'tp' ? tpInput : slInput}
            onChange={(event) =>
              kind === 'tp' ? setTpInput(event.target.value) : setSlInput(event.target.value)
            }
          />
        </Field>
        <Button
          variant="ghost"
          aria-label={`Fijar ${label}`}
          onClick={() => applyManualLevel(kind)}
        >
          Fijar
        </Button>
        <Button
          variant="ghost"
          aria-label={`${label} automático`}
          onClick={() => runAction(() => applyLevel(kind, null, true))}
        >
          Auto
        </Button>
        <Button
          variant="ghost"
          aria-label={`Desactivar ${label}`}
          onClick={() => runAction(() => applyLevel(kind, null, false))}
        >
          Desactivar
        </Button>
      </div>
    )
  }

  return (
    <section className="tf-session" aria-label="Sesión de test-forward" data-testid="tf-session">
      <div className="replay-controls">
        <Button
          data-testid="tf-step"
          onClick={() => runAction(() => session.step())}
          disabled={awaiting || finished}
        >
          Paso
        </Button>
        <Button
          data-testid="tf-jump"
          onClick={() => runAction(() => session.jump())}
          disabled={awaiting || finished}
        >
          Saltar (aleatorio)
        </Button>
        <Button data-testid="tf-reset" onClick={() => runAction(() => session.reset())}>
          Reiniciar
        </Button>
      </div>

      {awaiting && confirmation !== null && (
        <div className="tf-decision" data-testid="tf-decision">
          <span>
            {confirmation.kind === 'entry' ? 'Entrada' : 'Salida'}: {confirmation.decision.reason}
          </span>
          {confirmation.kind === 'entry' ? (
            <>
              <Button data-testid="tf-take" onClick={() => runAction(() => session.decide(true))}>
                Tomar
              </Button>
              <Button
                data-testid="tf-discard"
                onClick={() => runAction(() => session.decide(false))}
              >
                Descartar
              </Button>
            </>
          ) : (
            <>
              <Button data-testid="tf-close" onClick={() => runAction(() => session.decide(true))}>
                Cerrar
              </Button>
              <Button data-testid="tf-keep" onClick={() => runAction(() => session.decide(false))}>
                Mantener
              </Button>
            </>
          )}
        </div>
      )}

      <p className="replay-progress" data-testid="tf-progress">
        {cursor} / {candles.length} velas
        {lastCandle !== undefined && cursor > 0 ? <> · {formatChartTime(lastCandle.time)}</> : null}
        {' · '}
        {STATUS_LABELS[session.status]}
      </p>

      <SessionReadout
        prefix="tf"
        stateTestId="tf-state"
        equity={session.session.portfolio.equity(markPrice)}
        cash={session.session.portfolio.cash}
        position={position}
        strategyState={session.session.instance.state}
        pending={pending}
        extra={
          <div>
            <dt>Puntos pendientes</dt>
            <dd data-testid="tf-points">{pendingPoints}</dd>
          </div>
        }
      />

      <div className="tf-levels">
        {levelBlock('tp')}
        {levelBlock('sl')}
      </div>

      <ErrorText error={error} testId="tf-session-error" />

      <SessionLog entries={session.log} testId="tf-log" />
    </section>
  )
}
