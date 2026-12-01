import { Button } from '@/components/atoms/Button'
import { Field } from '@/components/atoms/Field'
import { Hint } from '@/components/atoms/Hint'
import { riskRewardRatio } from '@/domain/drawings/positionBox'
import type { BoxStyle, ChartBox } from '@/components/utils/boxDrawing'

export interface BoxPanelProps {
  boxes: readonly ChartBox[]
  /** Estilo por defecto de las cajas nuevas (si no hay seleccionada). */
  boxStyle: BoxStyle
  selectedBoxId: string | null
  onBoxesChange?: (boxes: ChartBox[]) => void
  onBoxStyleChange?: (style: BoxStyle) => void
  onSelectedBoxChange?: (id: string | null) => void
}

/** Etiqueta de opacidad en porcentaje (`25 %`). */
function percent(opacity: number): string {
  return `${Math.round(opacity * 100)} %`
}

/** Sección de cajas: lista dibujada + estilo de la seleccionada o por defecto. */
export function BoxPanel({
  boxes,
  boxStyle,
  selectedBoxId,
  onBoxesChange,
  onBoxStyleChange,
  onSelectedBoxChange,
}: BoxPanelProps) {
  const selectedBox = boxes.find((box) => box.id === selectedBoxId) ?? null
  /** Estilo que muestran los controles: el de la caja seleccionada o el por defecto. */
  const style = selectedBox !== null ? selectedBox.style : boxStyle

  /** Ratio riesgo/beneficio de la posición seleccionada (si lo es). */
  const ratio = selectedBox === null ? null : riskRewardRatio(selectedBox)

  const updateStyle = (patch: Partial<BoxStyle>) => {
    if (selectedBox === null) {
      onBoxStyleChange?.({ ...boxStyle, ...patch })
      return
    }
    onBoxesChange?.(
      boxes.map((box) =>
        box.id === selectedBox.id ? { ...box, style: { ...box.style, ...patch } } : box,
      ),
    )
  }

  return (
    <div className="box-panel" aria-label="Cajas">
      <div className="indicator-row">
        <span className="indicator-row__name">Cajas</span>
      </div>

      {boxes.length === 0 ? (
        <Hint>Sin cajas dibujadas.</Hint>
      ) : (
        <ul className="box-list" data-testid="box-list">
          {boxes.map((box, index) => (
            <li
              key={box.id}
              className={box.id === selectedBoxId ? 'box-list__item is-selected' : 'box-list__item'}
            >
              <button
                type="button"
                className="box-list__select"
                aria-pressed={box.id === selectedBoxId}
                onClick={() => onSelectedBoxChange?.(box.id)}
              >
                Caja {index + 1}
              </button>
              <Button
                variant="ghost"
                aria-label={`Borrar caja ${index + 1}`}
                onClick={() => onBoxesChange?.(boxes.filter((other) => other.id !== box.id))}
              >
                ✕
              </Button>
            </li>
          ))}
        </ul>
      )}

      {ratio !== null && (
        <p className="box-panel__ratio" data-testid="box-ratio">
          Riesgo/Beneficio <b>{ratio.toFixed(2)}</b>
        </p>
      )}
      <span className="box-style__title">
        {selectedBox !== null ? 'Estilo de la caja seleccionada' : 'Estilo por defecto'}
      </span>
      <Field label={`Relleno ${percent(style.fillOpacity)}`}>
        <input
          type="color"
          value={style.fill}
          onChange={(event) => updateStyle({ fill: event.target.value })}
        />
      </Field>
      <Field label={`Contorno ${percent(style.strokeOpacity)}`}>
        <input
          type="color"
          value={style.stroke}
          onChange={(event) => updateStyle({ stroke: event.target.value })}
        />
      </Field>
      <Field label="Opacidad del interior">
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={style.fillOpacity}
          onChange={(event) => updateStyle({ fillOpacity: Number(event.target.value) })}
        />
      </Field>
      <Field label="Opacidad del contorno">
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={style.strokeOpacity}
          onChange={(event) => updateStyle({ strokeOpacity: Number(event.target.value) })}
        />
      </Field>
    </div>
  )
}
