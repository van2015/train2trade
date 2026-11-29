import { useEffect, useState } from 'react'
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

/** Variantes del grupo «Posición»: se eligen desde el desplegable. */
const POSITIONS: readonly ToolEntry[] = [
  { id: 'long', label: 'Long', name: 'Long position' },
  { id: 'short', label: 'Short', name: 'Short position' },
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
 * activa la desarma. Las posiciones (long/short) van agrupadas en un menú.
 */
export function DrawingToolbar({ tool, onToolChange, hint }: DrawingToolbarProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const positionsActive = tool === 'long' || tool === 'short'
  const caption = hint ?? (tool !== null ? HINTS[tool] : null)

  // Escape cierra el menú (el desarme lo hace el chart, que también escucha).
  useEffect(() => {
    if (!menuOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [menuOpen])

  const pick = (id: DrawingTool) => {
    onToolChange?.(id)
    setMenuOpen(false)
  }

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

      <div className="chart-toolbar__group">
        <Button
          variant="ghost"
          className="chart-toolbar__button"
          aria-label="Posiciones"
          title="Posiciones"
          aria-expanded={menuOpen}
          aria-pressed={positionsActive}
          onClick={() => setMenuOpen((open) => !open)}
        >
          Posición
        </Button>
        {menuOpen && (
          <ul className="chart-toolbar__menu" role="menu" data-testid="drawing-menu">
            {POSITIONS.map((entry) => (
              <li key={entry.id}>
                <Button
                  variant="ghost"
                  className={`chart-toolbar__menu-item chart-toolbar__menu-item--${entry.id}`}
                  role="menuitem"
                  aria-pressed={tool === entry.id}
                  onClick={() => pick(entry.id)}
                >
                  {entry.label}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {caption !== null && <p className="chart-toolbar__hint">{caption}</p>}
    </div>
  )
}
