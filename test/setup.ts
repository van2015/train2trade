import '@testing-library/jest-dom/vitest'

// jsdom no implementa `PointerEvent`: sin este alias testing-library caería a
// `Event` y los eventos pointer perderían `clientX`/`clientY` (los usa
// `bindChartPointer`, el módulo de puntero del gráfico).
if (typeof window.PointerEvent === 'undefined') {
  ;(window as { PointerEvent?: typeof PointerEvent }).PointerEvent =
    window.MouseEvent as unknown as typeof PointerEvent
}
