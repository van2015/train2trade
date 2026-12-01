import '@testing-library/jest-dom/vitest'
// jsdom no implementa IndexedDB: el proveedor IndexedDB del repositorio de
// velas necesita su implementación (los tests le inyectan una fábrica aislada).
import 'fake-indexeddb/auto'

// jsdom no implementa `PointerEvent`: sin este alias testing-library caería a
// `Event` y los eventos pointer perderían `clientX`/`clientY` (los usa
// `bindChartPointer`, el módulo de puntero del gráfico).
if (typeof window.PointerEvent === 'undefined') {
  ;(window as { PointerEvent?: typeof PointerEvent }).PointerEvent =
    window.MouseEvent as unknown as typeof PointerEvent
}
