import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent } from '@testing-library/react'
import type { TimeRange } from '@/api/marketDataProvider'
import { bindViewportGate, ZOOM_QUIET_MS } from '@/components/utils/viewportGate'

function setup() {
  const target = document.createElement('div')
  document.body.append(target)
  const deliver = vi.fn<(range: TimeRange) => void>()
  const gate = bindViewportGate(target, deliver)
  return { target, deliver, gate }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('bindViewportGate', () => {
  it('sin gesto el rango se entrega al instante', () => {
    const { deliver, gate } = setup()

    gate.push({ from: 1_000, to: 3_000 })

    expect(deliver).toHaveBeenCalledTimes(1)
    expect(deliver).toHaveBeenCalledWith({ from: 1_000, to: 3_000 })
  })

  it('con el puntero abajo nada hasta soltar: una sola entrega con el último rango', () => {
    const { target, deliver, gate } = setup()

    fireEvent.pointerDown(target, { clientX: 10, clientY: 10 })
    gate.push({ from: 1_000, to: 3_000 })
    gate.push({ from: 1_000, to: 5_000 })
    expect(deliver).not.toHaveBeenCalled()

    fireEvent.pointerUp(window, { clientX: 10, clientY: 10 })

    expect(deliver).toHaveBeenCalledTimes(1)
    expect(deliver).toHaveBeenCalledWith({ from: 1_000, to: 5_000 })
  })

  it('el clic cierra el gesto aunque no llegue el pointerup', () => {
    const { target, deliver, gate } = setup()

    fireEvent.pointerDown(target, { clientX: 10, clientY: 10 })
    gate.push({ from: 1_000, to: 3_000 })
    fireEvent.click(target, { clientX: 10, clientY: 10 })

    expect(deliver).toHaveBeenCalledTimes(1)
  })

  it('una ráfaga de rueda coalesce en una entrega tras el silencio', () => {
    vi.useFakeTimers()
    const { target, deliver, gate } = setup()

    fireEvent.wheel(target, { deltaY: -100 })
    gate.push({ from: 1_000, to: 3_000 })
    fireEvent.wheel(target, { deltaY: -100 })
    gate.push({ from: 1_000, to: 5_000 })
    expect(deliver).not.toHaveBeenCalled()

    vi.advanceTimersByTime(ZOOM_QUIET_MS)

    expect(deliver).toHaveBeenCalledTimes(1)
    expect(deliver).toHaveBeenCalledWith({ from: 1_000, to: 5_000 })
  })

  it('al desvincular lo pendiente se descarta', () => {
    const { target, deliver, gate } = setup()

    fireEvent.pointerDown(target, { clientX: 10, clientY: 10 })
    gate.push({ from: 1_000, to: 3_000 })
    gate.unbind()
    fireEvent.pointerUp(window, { clientX: 10, clientY: 10 })

    expect(deliver).not.toHaveBeenCalled()
  })
})
