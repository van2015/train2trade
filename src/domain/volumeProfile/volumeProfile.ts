import { Candle } from '@/domain/candles/candle'
import { DomainError, invalidMessage } from '@/domain/errors'
import { computeValueArea, indexOfMax } from '@/domain/volumeProfile/valueArea'

/** Porcentaje de volumen de la value area por defecto (igual que TradingView). */
export const DEFAULT_VALUE_AREA_PCT = 70

export interface VolumeProfileParams {
  /** Timestamp (ms) de apertura de la primera vela del rango, inclusive. */
  from: number
  /** Timestamp (ms) de apertura de la última vela del rango, inclusive. */
  to: number
  /** Número de filas del histograma (entero >= 1). */
  rows: number
  /** % de volumen de la value area (0–100, por defecto `DEFAULT_VALUE_AREA_PCT`). */
  valueAreaPct?: number
}

export interface ProfileRow {
  priceFrom: number
  priceTo: number
  volume: number
  upVolume: number
  downVolume: number
}

export interface VolumeProfile {
  /** Filas ordenadas de menor a mayor precio. */
  rows: ProfileRow[]
  /** Σ `rows[].volume` (= Σ volumen de las velas del rango). */
  totalVolume: number
  minPrice: number
  maxPrice: number
  /** Precio medio de la fila de máximo volumen (POC). */
  poc: number
  /** Borde superior de la value area (VAH). */
  vah: number
  /** Borde inferior de la value area (VAL). */
  val: number
  candleCount: number
}

export class InvalidRowsError extends DomainError {
  constructor(rows: unknown) {
    super('InvalidRowsError', invalidMessage('Filas inválidas', 'se esperaba un entero >= 1', rows))
  }
}

export class InvalidValueAreaPctError extends DomainError {
  constructor(valueAreaPct: unknown) {
    super(
      'InvalidValueAreaPctError',
      invalidMessage('Value area inválida', 'se esperaba un número entre 0 y 100', valueAreaPct),
    )
  }
}

export class InvalidProfileRangeError extends DomainError {
  constructor(reason: string, from: number, to: number) {
    super(
      'InvalidProfileRangeError',
      invalidMessage('Rango de perfil inválido', reason, `${from}..${to}`),
    )
  }
}

/**
 * Fixed Range Volume Profile: distribuye el volumen de las velas del rango
 * `[from, to]` (por tiempo, límites inclusivos) en `rows` bandas de precio
 * iguales entre `min(low)` y `max(high)`, repartiendo cada vela
 * proporcionalmente al solape de su `[low, high]` con cada banda. Con
 * `high === low` todo el volumen va a la fila que contiene ese precio.
 *
 * Es una función **pura del prefijo de velas**: no tiene memoria ni estado, el
 * orden de entrada es irrelevante y no se puede usar en reglas de estrategia
 * (no es una serie alineada con las velas; el contrato `Indicator` no aplica).
 *
 * Las cinco fases viven en helpers: validar → filtrar → medir → repartir →
 * agregar.
 */
export function buildVolumeProfile(
  candles: readonly Candle[],
  params: VolumeProfileParams,
): VolumeProfile {
  const { rowCount, valueAreaPct } = assertParams(params)
  const inRange = candlesInRange(candles, params)
  const { minPrice, maxPrice } = priceBounds(inRange)
  // Rango de precios nulo (todo a un precio) → banda única degenerada.
  const rows = emptyRows(minPrice === maxPrice ? 1 : rowCount, minPrice, maxPrice)
  accumulateVolume(rows, inRange, {
    minPrice,
    rowHeight: (maxPrice - minPrice) / rowCount,
    rowCount,
  })
  return buildResult(rows, inRange, { minPrice, maxPrice, valueAreaPct })
}

/** Fase 1: nº de filas, % de value area y rango temporal válidos. */
function assertParams(params: VolumeProfileParams): {
  rowCount: number
  valueAreaPct: number
} {
  const rowCount = assertRows(params.rows)
  const valueAreaPct = params.valueAreaPct ?? DEFAULT_VALUE_AREA_PCT
  assertValueAreaPct(valueAreaPct)
  if (!Number.isFinite(params.from) || !Number.isFinite(params.to) || params.from > params.to) {
    throw new InvalidProfileRangeError(
      'se esperaba from <= to con tiempos finitos',
      params.from,
      params.to,
    )
  }
  return { rowCount, valueAreaPct }
}

/** Fase 2: velas cuyo tiempo cae en el rango (límites inclusivos); vacío → error. */
function candlesInRange(
  candles: readonly Candle[],
  params: VolumeProfileParams,
): readonly Candle[] {
  const inRange = candles.filter((candle) => candle.time >= params.from && candle.time <= params.to)
  if (inRange.length === 0) {
    throw new InvalidProfileRangeError('no hay velas en el rango', params.from, params.to)
  }
  return inRange
}

/** `min(low)` y `max(high)` de las velas del rango (los límites de las bandas). */
function priceBounds(inRange: readonly Candle[]): { minPrice: number; maxPrice: number } {
  let minPrice = Infinity
  let maxPrice = -Infinity
  for (const candle of inRange) {
    if (candle.low < minPrice) minPrice = candle.low
    if (candle.high > maxPrice) maxPrice = candle.high
  }
  return { minPrice, maxPrice }
}

/** Fase 3: reparte el volumen de cada vela en las bandas que solapa. */
function accumulateVolume(
  rows: ProfileRow[],
  inRange: readonly Candle[],
  bounds: { minPrice: number; rowHeight: number; rowCount: number },
): void {
  const { minPrice, rowHeight, rowCount } = bounds

  /** Índice de fila de un precio, clampado al rango (defensivo ante redondeos). */
  const rowIndex = (price: number): number => {
    if (rowHeight === 0) return 0
    return Math.min(Math.max(Math.floor((price - minPrice) / rowHeight), 0), rowCount - 1)
  }

  for (const candle of inRange) {
    const startIndex = rowIndex(candle.low)
    const endIndex = rowIndex(candle.high)
    if (startIndex === endIndex) {
      addVolume(rows[startIndex] as ProfileRow, candle.volume, candle.isBullish)
      continue
    }
    const priceRange = candle.high - candle.low
    for (let index = startIndex; index <= endIndex; index += 1) {
      const row = rows[index] as ProfileRow
      const overlap = Math.min(candle.high, row.priceTo) - Math.max(candle.low, row.priceFrom)
      if (overlap > 0) addVolume(row, (overlap / priceRange) * candle.volume, candle.isBullish)
    }
  }
}

/** Fase 4: agrega POC/value area/total sobre las bandas ya repartidas. */
function buildResult(
  rows: ProfileRow[],
  inRange: readonly Candle[],
  bounds: { minPrice: number; maxPrice: number; valueAreaPct: number },
): VolumeProfile {
  const { minPrice, maxPrice, valueAreaPct } = bounds
  const volumes = rows.map((row) => row.volume)
  const pocIndex = indexOfMax(volumes)
  const { top, bottom } = computeValueArea(volumes, valueAreaPct)
  const pocRow = rows[pocIndex] as ProfileRow

  let totalVolume = 0
  for (const candle of inRange) totalVolume += candle.volume

  return {
    rows,
    totalVolume,
    minPrice,
    maxPrice,
    poc: (pocRow.priceFrom + pocRow.priceTo) / 2,
    vah: (rows[top] as ProfileRow).priceTo,
    val: (rows[bottom] as ProfileRow).priceFrom,
    candleCount: inRange.length,
  }
}

/** `rowCount` bandas iguales de `minPrice` a `maxPrice` (con altura 0 si coinciden). */
function emptyRows(rowCount: number, minPrice: number, maxPrice: number): ProfileRow[] {
  const height = (maxPrice - minPrice) / rowCount
  return Array.from({ length: rowCount }, (_, index) => ({
    priceFrom: minPrice + index * height,
    priceTo: minPrice + (index + 1) * height,
    volume: 0,
    upVolume: 0,
    downVolume: 0,
  }))
}

/** Reparte `volume` entre `volume`/`upVolume`/`downVolume` según la dirección de la vela. */
function addVolume(row: ProfileRow, volume: number, bullish: boolean): void {
  row.volume += volume
  if (bullish) row.upVolume += volume
  else row.downVolume += volume
}

function assertRows(rows: unknown): number {
  if (typeof rows !== 'number' || !Number.isInteger(rows) || rows < 1) {
    throw new InvalidRowsError(rows)
  }
  return rows
}

function assertValueAreaPct(valueAreaPct: unknown): number {
  if (
    typeof valueAreaPct !== 'number' ||
    !Number.isFinite(valueAreaPct) ||
    valueAreaPct < 0 ||
    valueAreaPct > 100
  ) {
    throw new InvalidValueAreaPctError(valueAreaPct)
  }
  return valueAreaPct
}
