/**
 * Paleta del gráfico (velas, series, perfiles, cajas y demás vistas): fuente
 * única de color para que el chart, los primitives y el preview coincidan.
 */
export const CHART_COLORS = {
  background: '#131722',
  grid: '#1e222d',
  text: '#d1d4dc',
  border: '#2a2e39',
  up: '#26a69a',
  down: '#ef5350',
  volumeUp: 'rgba(38, 166, 154, 0.5)',
  volumeDown: 'rgba(239, 83, 80, 0.5)',
  sma: '#2962ff',
  ema: '#ff9800',
  rsi: '#ab47bc',
  lowestLow: '#26c6da',
  constant: '#787b86',
  alert: '#ffeb3b',
  equity: '#7e57c2',
  vpTotal: '#2962ff',
  vpUp: '#26a69a',
  vpDown: '#ef5350',
  vpPoc: '#ef5350',
  vpVah: '#42a5f5',
  vpVal: '#42a5f5',
  vpBox: 'rgba(66, 165, 245, 0.08)',
  vpDraft: 'rgba(66, 165, 245, 0.15)',
  boxSelection: '#d1d4dc',
} as const
