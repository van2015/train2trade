import { describe, expect, it, vi } from 'vitest'
import { fireEvent } from '@testing-library/react'
import { bindChartPointer } from '@/components/utils/chartPointer'

function setup() {
  const target = document.createElement('div')
  document.body.append(target)
  const timeAt = vi.fn<(x: number) => number | null>((x) => x)
  const onHover = vi.fn()
  const onSelect = vi.fn()
  const unbind = bindChartPointer(target, { timeAt, onHover, onSelect })
  return { target, timeAt, onHover, onSelect, unbind }
}

describe('bindChartPointer', () => {
  it('pointermove llama a onHover con el tiempo de la coordenada', () => {
    const { target, timeAt, onHover } = setup()

    fireEvent.pointerMove(target, { clientX: 42, clientY: 7 })

    expect(timeAt).toHaveBeenCalledWith(42)
    expect(onHover).toHaveBeenCalledWith({ time: 42, x: 42, y: 7 })
  })

  it('el punto del hover es relativo al contenedor del chart', () => {
    const { target, onHover } = setup()
    vi.spyOn(target, 'getBoundingClientRect').mockReturnValue({
      left: 5,
      top: 3,
      right: 0,
      bottom: 0,
      width: 0,
      height: 0,
      x: 5,
      y: 3,
      toJSON: () => ({}),
    })

    fireEvent.pointerMove(target, { clientX: 25, clientY: 13 })

    // timeAt es la identidad en este test: el tiempo sale de la x relativa.
    expect(onHover).toHaveBeenCalledWith({ time: 20, x: 20, y: 10 })
  })

  it('pointerleave pone el hover a null', () => {
    const { target, onHover } = setup()

    fireEvent.pointerLeave(target)

    expect(onHover).toHaveBeenCalledWith(null)
  })

  it('pointerdown + click sin movimiento selecciona', () => {
    const { target, onSelect } = setup()

    fireEvent.pointerDown(target, { clientX: 10, clientY: 20 })
    fireEvent.click(target, { clientX: 10, clientY: 20 })

    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onSelect).toHaveBeenCalledWith({ time: 10, x: 10, y: 20 })
  })

  it('un arrastre (≥5 px) no selecciona; por debajo sí', () => {
    const { target, onSelect } = setup()

    fireEvent.pointerDown(target, { clientX: 10, clientY: 20 })
    fireEvent.click(target, { clientX: 16, clientY: 20 })
    expect(onSelect).not.toHaveBeenCalled()

    fireEvent.pointerDown(target, { clientX: 10, clientY: 20 })
    fireEvent.click(target, { clientX: 14, clientY: 20 })
    expect(onSelect).toHaveBeenCalledTimes(1)
  })

  it('un click sin pointerdown previo se ignora', () => {
    const { target, onSelect } = setup()

    fireEvent.click(target, { clientX: 5, clientY: 5 })

    expect(onSelect).not.toHaveBeenCalled()
  })

  it('si timeAt no tiene tiempo no selecciona (y el hover recibe null)', () => {
    const target = document.createElement('div')
    document.body.append(target)
    const onSelect = vi.fn()
    const onHover = vi.fn()
    bindChartPointer(target, { timeAt: () => null, onHover, onSelect })

    fireEvent.pointerMove(target, { clientX: 1, clientY: 1 })
    expect(onHover).toHaveBeenCalledWith(null)

    fireEvent.pointerDown(target, { clientX: 1, clientY: 1 })
    fireEvent.click(target, { clientX: 1, clientY: 1 })
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('unbind desvincula todos los listeners', () => {
    const { target, onHover, onSelect, unbind } = setup()
    unbind()

    fireEvent.pointerMove(target, { clientX: 42, clientY: 7 })
    fireEvent.pointerLeave(target)
    fireEvent.pointerDown(target, { clientX: 1, clientY: 1 })
    fireEvent.click(target, { clientX: 1, clientY: 1 })

    expect(onHover).not.toHaveBeenCalled()
    expect(onSelect).not.toHaveBeenCalled()
  })
})
