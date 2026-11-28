import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { MainViewId } from '@/components/atoms/MainTabs'
import { useMainView } from '@/components/hooks/useMainView'

describe('useMainView', () => {
  it('sin semilla arranca en la pestaña Gráfico', () => {
    const { result } = renderHook(() => useMainView())

    expect(result.current.view).toBe('chart')
  })

  it('una pestaña persistida se adopta', () => {
    const { result } = renderHook(() => useMainView('optimization'))

    expect(result.current.view).toBe('optimization')
  })

  it('un id desconocido cae en la pestaña Gráfico', () => {
    const { result } = renderHook(() => useMainView('invented' as MainViewId))

    expect(result.current.view).toBe('chart')
  })

  it('los cambios del usuario siguen conmutando de pestaña', () => {
    const { result } = renderHook(() => useMainView())

    act(() => {
      result.current.onChange('history')
    })

    expect(result.current.view).toBe('history')
  })

  it('abrir el editor o un experimento sigue forzando su pestaña', () => {
    const { result } = renderHook(() => useMainView('history'))

    act(() => {
      result.current.onBacktestResult({} as never)
    })

    expect(result.current.view).toBe('backtest')
  })
})
