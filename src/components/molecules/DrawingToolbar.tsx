import { Button } from '@/components/atoms/Button'
import type { DrawingTool } from '@/components/utils/drawingTool'

export interface DrawingToolbarProps {
  tool: DrawingTool | null
  onToolChange?: (tool: DrawingTool | null) => void
  /** Pista de uso; por defecto la de la herramienta armada (D13). */
  hint?: string
}

interface ToolEntry {
  id: DrawingTool
  /** Etiqueta corta del botón. */
  label: string
  /** Nombre completo (tooltip y `aria-label`). */
  name: string
}

const TOOLS: readonly ToolEntry[] = [
  { id: 'profile', label: 'Rango', name: 'Rango FRVP' },
  { id: 'box', label: 'Caja', name: 'Caja' },
]

const HINTS: Record<DrawingTool, string> = {
  profile: 'Haz clic en el gráfico para fijar el inicio y otro para cerrar el rango (Esc cancela).',
  box: 'Haz clic en el gráfico para fijar una esquina y otro para cerrar la caja (Esc cancela).',
  long: 'Haz clic en el gráfico para fijar la entrada (Esc cancela).',
  short: 'Haz clic en el gráfico para fijar la entrada (Esc cancela).',
}

/**
 * Selector de herramienta de dibujo: barra flotante sobre el chart (D1) que
 * sustituye a los botones del sidebar (D3). Una herramienta a la vez: elegir la
 * activa la desarma.
 */
export function DrawingToolbar({ tool, onToolChange, hint }: DrawingToolbarProps) {
  const caption = hint ?? (tool !== null ? HINTS[tool] : null)

  return (
    <div
      className="chart-toolbar"
      role="toolbar"
      aria-orientation="vertical"
      aria-label="Herramientas de dibujo"
      data-testid="drawing-toolbar"
    >
      {TOOLS.map((entry) => (
        <Button
          key={entry.id}
          variant="ghost"
          className="chart-toolbar__button"
          aria-label={entry.name}
          title={entry.name}
          aria-pressed={tool === entry.id}
          onClick={() => onToolChange?.(tool === entry.id ? null : entry.id)}
        >
          {entry.label}
        </Button>
      ))}
      {caption !== null && <p className="chart-toolbar__hint">{caption}</p>}
    </div>
  )
}
