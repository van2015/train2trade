import { describe, expect, it, vi } from 'vitest'
import { fireEvent } from '@testing-library/react'
import { bindChartPointer, type ChartDragSession } from '@/components/utils/chartPointer'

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

describe('sesión de arrastre (grabAt)', () => {
  function setupDrag(
    grabAt: (point: { time: number; x: number; y: number }) => ChartDragSession | null,
  ) {
    const target = document.createElement('div')
    document.body.append(target)
    const timeAt = vi.fn<(x: number) => number | null>((x) => x)
    const onHover = vi.fn()
    const onSelect = vi.fn()
    const unbind = bindChartPointer(target, { timeAt, onHover, onSelect, grabAt })
    return { target, onHover, onSelect, unbind }
  }

  function session() {
    return { move: vi.fn(), end: vi.fn() }
  }

  it('pointerdown sobre un tirador abre la sesión y la alimenta con move/end', () => {
    const drag = session()
    const { target, onSelect } = setupDrag(() => drag)

    fireEvent.pointerDown(target, { clientX: 10, clientY: 20 })
    fireEvent.pointerMove(target, { clientX: 30, clientY: 20 })
    fireEvent.pointerUp(window, { clientX: 30, clientY: 20 })

    expect(drag.move).toHaveBeenCalledWith({ time: 30, x: 30, y: 20 })
    expect(drag.end).toHaveBeenCalledWith({ time: 30, x: 30, y: 20 })
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('el click que sigue a un arrastre no selecciona', () => {
    const drag = session()
    const { target, onSelect } = setupDrag(() => drag)

    fireEvent.pointerDown(target, { clientX: 10, clientY: 20 })
    fireEvent.pointerMove(target, { clientX: 40, clientY: 20 })
    fireEvent.pointerUp(window, { clientX: 40, clientY: 20 })
    fireEvent.click(target, { clientX: 40, clientY: 20 })

    expect(onSelect).not.toHaveBeenCalled()
    expect(drag.end).toHaveBeenCalledTimes(1)
  })

  it('pointerleave no corta el arrastre: lo cierra el pointerup', () => {
    const drag = session()
    const { target } = setupDrag(() => drag)

    fireEvent.pointerDown(target, { clientX: 10, clientY: 20 })
    fireEvent.pointerLeave(target)
    expect(drag.end).not.toHaveBeenCalled()

    fireEvent.pointerUp(window, { clientX: 50, clientY: 5 })
    expect(drag.end).toHaveBeenCalledTimes(1)
  })

  it('mientras arrastra no se actualiza el hover', () => {
    const drag = session()
    const { target, onHover } = setupDrag(() => drag)

    fireEvent.pointerDown(target, { clientX: 10, clientY: 20 })
    fireEvent.pointerMove(target, { clientX: 12, clientY: 20 })

    expect(onHover).not.toHaveBeenCalled()
    expect(drag.move).toHaveBeenCalledTimes(1)
  })

  it('si grabAt devuelve null el puntero sigue siendo un clic normal', () => {
    const { target, onSelect } = setupDrag(() => null)

    fireEvent.pointerDown(target, { clientX: 10, clientY: 20 })
    fireEvent.click(target, { clientX: 10, clientY: 20 })

    expect(onSelect).toHaveBeenCalledTimes(1)
  })

  it('si el pointerup no tiene punto válido se cierra con el último', () => {
    const drag = session()
    const target = document.createElement('div')
    document.body.append(target)
    bindChartPointer(target, {
      timeAt: (x) => (x > 40 ? null : x),
      onHover: vi.fn(),
      onSelect: vi.fn(),
      grabAt: () => drag,
    })

    fireEvent.pointerDown(target, { clientX: 10, clientY: 20 })
    fireEvent.pointerMove(target, { clientX: 30, clientY: 20 })
    fireEvent.pointerUp(window, { clientX: 60, clientY: 20 })

    expect(drag.end).toHaveBeenCalledWith({ time: 30, x: 30, y: 20 })
  })

  it('unbind durante un arrastre lo abandona sin cerrarlo', () => {
    const drag = session()
    const { target, unbind } = setupDrag(() => drag)

    fireEvent.pointerDown(target, { clientX: 10, clientY: 20 })
    unbind()
    fireEvent.pointerUp(window, { clientX: 10, clientY: 20 })

    expect(drag.end).not.toHaveBeenCalled()
  })
})
