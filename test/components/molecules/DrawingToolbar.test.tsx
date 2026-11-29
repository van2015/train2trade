import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DrawingToolbar } from '@/components/molecules/DrawingToolbar'

describe('DrawingToolbar', () => {
  it('expone las herramientas con su nombre completo', () => {
    render(<DrawingToolbar tool={null} onToolChange={vi.fn()} />)

    expect(screen.getByRole('toolbar', { name: 'Herramientas de dibujo' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Rango FRVP' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Caja' })).toBeInTheDocument()
  })

  it('elegir una herramienta la arma (D6: una sola a la vez)', () => {
    const onToolChange = vi.fn()
    render(<DrawingToolbar tool={null} onToolChange={onToolChange} />)

    fireEvent.click(screen.getByRole('button', { name: 'Rango FRVP' }))

    expect(onToolChange).toHaveBeenCalledWith('profile')
  })

  it('pulsar la herramienta activa la desarma y así se marca', () => {
    const onToolChange = vi.fn()
    render(<DrawingToolbar tool="box" onToolChange={onToolChange} />)
    expect(screen.getByRole('button', { name: 'Caja' })).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(screen.getByRole('button', { name: 'Caja' }))

    expect(onToolChange).toHaveBeenCalledWith(null)
  })

  it('muestra la pista de la herramienta armada y nada si no hay ninguna', () => {
    const { rerender } = render(<DrawingToolbar tool={null} onToolChange={vi.fn()} />)
    expect(screen.queryByText(/fijar el inicio/)).not.toBeInTheDocument()

    rerender(<DrawingToolbar tool="profile" onToolChange={vi.fn()} />)
    expect(screen.getByText(/fijar el inicio/)).toBeInTheDocument()
  })
})
