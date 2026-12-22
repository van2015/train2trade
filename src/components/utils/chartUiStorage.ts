import type { TimeRange } from '@/api/marketDataProvider'
import type { MainViewId } from '@/components/atoms/MainTabs'
import type { WindowKind } from '@/components/hooks/useChartWindow'
import {
  DEFAULT_INDICATOR_SETTINGS,
  type IndicatorSettings,
  type IndicatorToggle,
} from '@/components/utils/indicatorLines'
import {
  DEFAULT_VOLUME_PROFILE_SETTINGS,
  type VolumeProfileMode,
  type VolumeProfilePlacement,
  type VolumeProfileSettings,
  type VolumeProfileSpec,
} from '@/components/utils/volumeProfileData'
import {
  DEFAULT_BOX_STYLE,
  type BoxKind,
  type BoxStyle,
  type ChartBox,
} from '@/components/utils/boxDrawing'
import type { PositionLevels } from '@/domain/drawings/positionBox'
import { Timeframe, type TimeframeCode } from '@/domain/candles/timeframe'
import { isFiniteNumber, isRecord } from '@/domain/guards'
import { Instrument } from '@/domain/instruments/instrument'
import type { ProviderId } from '@/domain/providers/providerId'

/**
 * Sesión global del usuario: lo que **sobrevive a cambiar de par o proveedor**
 * (plan `pair-chart-state-plan.md`, D2/D3). El contenido del par —indicadores,
 * cajas/posiciones y rangos— vive en su propia entrada (`PairChartUi`), y el
 * parser **ignora** esos campos: un blob v1 completo se reinterpreta como
 * sesión y su contenido se descarta (sin migración, D3).
 */
export interface SessionChartUi {
  /** Versión del esquema: distinta ⇒ el blob entero se descarta (§12C). */
  v: 1
  /** Par activo (`BTC/USDT`), validado con `Instrument.from`. */
  instrument: string
  timeframe: TimeframeCode
  view: MainViewId
  /** FRVP: global por especificación (D2). */
  profiles: readonly VolumeProfileSpec[]
  profileSettings: VolumeProfileSettings
  /** Estilo de la herramienta de caja: global (D2). */
  boxStyle: BoxStyle
}

/**
 * Contenido del par `par:proveedor` (plan `pair-chart-state-plan.md`, D1/D2):
 * indicadores, cajas (incluidas posiciones) y rangos por ventana.
 */
export interface PairChartUi {
  /** Versión del esquema: distinta ⇒ la entrada se descarta (§12C). */
  v: 1
  indicators: IndicatorSettings
  boxes: readonly ChartBox[]
  ranges: Partial<Record<WindowKind, TimeRange>>
}

/** Clave de la sesión global (sin cambio respecto al blob único anterior). */
export const CHART_UI_KEY = 'ui:chart-state'
/** Prefijo de las entradas por par (D1): `ui:pair-state:BTC/USDT:binance`. */
export const PAIR_UI_PREFIX = 'ui:pair-state:'

/** Piezas vivas de las que se serializa el estado (`v` y la clave se derivan). */
export interface ChartUiPieces {
  instrument: Instrument
  timeframe: Timeframe
  view: MainViewId
  profiles: readonly VolumeProfileSpec[]
  profileSettings: VolumeProfileSettings
  boxStyle: BoxStyle
  /** Proveedor activo: forma parte de la clave del contenido (D1). */
  providerId: ProviderId
  indicators: IndicatorSettings
  boxes: readonly ChartBox[]
  ranges: Partial<Record<WindowKind, TimeRange>>
}

const SCHEMA_VERSION = 1
const DEFAULT_INSTRUMENT = Instrument.of('BTC', 'USDT').toString()
const WINDOW_KINDS = ['chart', 'replay', 'testforward'] as const satisfies readonly WindowKind[]
const MAIN_VIEWS = {
  chart: true,
  backtest: true,
  replay: true,
  testforward: true,
  optimization: true,
  history: true,
} as const satisfies Record<MainViewId, true>
const PROFILE_MODES = ['total', 'updown', 'delta'] as const satisfies readonly VolumeProfileMode[]
const PROFILE_PLACEMENTS = ['left', 'right'] as const satisfies readonly VolumeProfilePlacement[]

/** Clave de la entrada de contenido: `ui:pair-state:{instrumento}:{proveedor}` (D1). */
export function pairChartKey(instrument: Instrument, provider: ProviderId): string {
  return `${PAIR_UI_PREFIX}${instrument.toString()}:${provider}`
}

/** Sesión persistida a partir de las piezas vivas (solo campos globales). */
export function buildSessionChartUi(pieces: ChartUiPieces): SessionChartUi {
  return {
    v: SCHEMA_VERSION,
    instrument: pieces.instrument.toString(),
    timeframe: pieces.timeframe.code,
    view: pieces.view,
    profiles: pieces.profiles,
    profileSettings: pieces.profileSettings,
    boxStyle: pieces.boxStyle,
  }
}

/** Contenido del par persistido a partir de las piezas vivas (D1/D2). */
export function buildPairChartUi(pieces: ChartUiPieces): PairChartUi {
  return {
    v: SCHEMA_VERSION,
    indicators: pieces.indicators,
    boxes: pieces.boxes,
    ranges: pieces.ranges,
  }
}

/**
 * Carga la sesión. **Tolerante** (patrón `sidebarState`, D3): sin storage,
 * JSON roto, versión desconocida o forma ajena ⇒ `null` (defaults); un campo
 * inválido se sustituye por su default sin tirar el resto. Los campos de
 * contenido de un blob v1 se ignoran (D3).
 */
export function loadSessionChartUi(storage: Storage | null): SessionChartUi | null {
  if (storage === null) return null
  try {
    const raw = storage.getItem(CHART_UI_KEY)
    if (raw === null) return null
    return parseSessionChartUi(JSON.parse(raw))
  } catch {
    return null
  }
}

/** Escribe la sesión; cualquier fallo (cuota, modo privado) ⇒ no-op. */
export function saveSessionChartUi(storage: Storage | null, state: SessionChartUi): void {
  if (storage === null) return
  try {
    storage.setItem(CHART_UI_KEY, JSON.stringify(state))
  } catch {
    // Storage no disponible: la UI sigue funcionando con el estado en memoria.
  }
}

/** Carga el contenido del par; sin entrada o ilegible ⇒ `null` (defaults). */
export function loadPairChartUi(
  storage: Storage | null,
  instrument: Instrument,
  provider: ProviderId,
): PairChartUi | null {
  if (storage === null) return null
  try {
    const raw = storage.getItem(pairChartKey(instrument, provider))
    if (raw === null) return null
    return parsePairChartUi(JSON.parse(raw))
  } catch {
    return null
  }
}

/** Escribe el contenido del par bajo su clave; cualquier fallo ⇒ no-op. */
export function savePairChartUi(storage: Storage | null, key: string, state: PairChartUi): void {
  if (storage === null) return
  try {
    storage.setItem(key, JSON.stringify(state))
  } catch {
    // Storage no disponible: la UI sigue funcionando con el estado en memoria.
  }
}

function parseSessionChartUi(value: unknown): SessionChartUi | null {
  if (!isRecord(value) || value.v !== SCHEMA_VERSION) return null
  const timeframe = parseTimeframe(value.timeframe)
  return {
    v: SCHEMA_VERSION,
    instrument: parseInstrument(value.instrument),
    timeframe,
    view: parseView(value.view),
    profiles: parseProfiles(value.profiles, Timeframe.from(timeframe).ms),
    profileSettings: parseProfileSettings(value.profileSettings),
    boxStyle: parseBoxStyle(value.boxStyle),
  }
}

function parsePairChartUi(value: unknown): PairChartUi | null {
  if (!isRecord(value) || value.v !== SCHEMA_VERSION) return null
  return {
    v: SCHEMA_VERSION,
    indicators: parseIndicatorSettings(value.indicators),
    boxes: parseBoxes(value.boxes),
    ranges: parseRanges(value.ranges),
  }
}

function parseInstrument(value: unknown): string {
  if (typeof value !== 'string') return DEFAULT_INSTRUMENT
  try {
    return Instrument.from(value).toString()
  } catch {
    return DEFAULT_INSTRUMENT
  }
}

function parseTimeframe(value: unknown): TimeframeCode {
  return Timeframe.isCode(value) ? value : Timeframe.HOUR.code
}

function parseView(value: unknown): MainViewId {
  if (typeof value !== 'string' || !(value in MAIN_VIEWS)) return 'chart'
  return value as MainViewId
}

function parseIndicatorSettings(value: unknown): IndicatorSettings {
  if (!isRecord(value)) return DEFAULT_INDICATOR_SETTINGS
  const sma = parseToggle(value.sma)
  const ema = parseToggle(value.ema)
  const rsi = parseToggle(value.rsi)
  const lowestLow = parseToggle(value.lowestLow)
  if (sma === null || ema === null || rsi === null || lowestLow === null) {
    return DEFAULT_INDICATOR_SETTINGS
  }
  return { sma, ema, rsi, lowestLow }
}

function parseToggle(value: unknown): IndicatorToggle | null {
  if (!isRecord(value) || typeof value.enabled !== 'boolean') return null
  if (!isPositiveInteger(value.period)) return null
  return { enabled: value.enabled, period: value.period }
}

function parseProfiles(value: unknown, anchorMs: number): readonly VolumeProfileSpec[] {
  if (!Array.isArray(value)) return []
  const profiles: VolumeProfileSpec[] = []
  for (const entry of value) {
    const profile = normalizeProfileSpec(entry, anchorMs)
    if (profile !== null) profiles.push(profile)
  }
  return profiles
}

/**
 * Spec validado; un blob anterior al plan `frvp-lower-timeframe-plan.md` no
 * traía `toExclusive` (o lo traía no finito) y se ancla al TF de la sesión —
 * mejor esfuerzo: si el perfil se dibujó en otro TF, el primer redimensionado
 * lo re-ancla bien. Un registro inválido se descarta solo él.
 */
function normalizeProfileSpec(value: unknown, anchorMs: number): VolumeProfileSpec | null {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    value.id === '' ||
    !isFiniteNumber(value.from) ||
    !isFiniteNumber(value.to)
  ) {
    return null
  }
  const toExclusive = isFiniteNumber(value.toExclusive) ? value.toExclusive : value.to + anchorMs
  return { id: value.id, from: value.from, to: value.to, toExclusive }
}

function parseProfileSettings(value: unknown): VolumeProfileSettings {
  if (!isRecord(value)) return DEFAULT_VOLUME_PROFILE_SETTINGS
  const { rows, valueAreaPct, mode, widthPct, placement, showPoc, showVah, showVal, showBox } =
    value
  if (!isPositiveInteger(rows)) return DEFAULT_VOLUME_PROFILE_SETTINGS
  if (!isFiniteNumber(valueAreaPct) || valueAreaPct < 0 || valueAreaPct > 100) {
    return DEFAULT_VOLUME_PROFILE_SETTINGS
  }
  if (typeof mode !== 'string' || !(PROFILE_MODES as readonly string[]).includes(mode)) {
    return DEFAULT_VOLUME_PROFILE_SETTINGS
  }
  if (!isPositiveInteger(widthPct)) return DEFAULT_VOLUME_PROFILE_SETTINGS
  if (
    typeof placement !== 'string' ||
    !(PROFILE_PLACEMENTS as readonly string[]).includes(placement)
  ) {
    return DEFAULT_VOLUME_PROFILE_SETTINGS
  }
  if (
    typeof showPoc !== 'boolean' ||
    typeof showVah !== 'boolean' ||
    typeof showVal !== 'boolean' ||
    typeof showBox !== 'boolean'
  ) {
    return DEFAULT_VOLUME_PROFILE_SETTINGS
  }
  return {
    rows,
    valueAreaPct,
    mode: mode as VolumeProfileMode,
    widthPct,
    placement: placement as VolumeProfilePlacement,
    showPoc,
    showVah,
    showVal,
    showBox,
  }
}

function parseBoxes(value: unknown): readonly ChartBox[] {
  if (!Array.isArray(value)) return []
  const boxes: ChartBox[] = []
  for (const entry of value) {
    const box = normalizeBox(entry)
    if (box !== null) boxes.push(box)
  }
  return boxes
}

/**
 * Caja validada (D8 del plan original): `kind` por defecto `'box'` — un blob v1
 * no lo traía y un valor desconocido se trata como caja normal — y una posición
 * con niveles incompletos o no finitos se descarta **solo ella**, sin tirar el
 * resto.
 */
function normalizeBox(value: unknown): ChartBox | null {
  if (!isRecord(value)) return null
  const { id, from, to, top, bottom, style } = value
  if (
    typeof id !== 'string' ||
    id === '' ||
    !isFiniteNumber(from) ||
    !isFiniteNumber(to) ||
    !isFiniteNumber(top) ||
    !isFiniteNumber(bottom) ||
    !isBoxStyle(style)
  ) {
    return null
  }

  const levels = normalizeLevels(value)
  if (levels === null) return null

  return { id, from, to, top, bottom, style, kind: normalizeKind(value.kind), ...levels }
}

function normalizeKind(value: unknown): BoxKind {
  return value === 'long' || value === 'short' ? value : 'box'
}

/** `null` = posición incompleta o con niveles no finitos (se descarta la caja). */
function normalizeLevels(value: Record<string, unknown>): Partial<PositionLevels> | null {
  const declared = (['entry', 'stop', 'target'] as const).filter((key) => value[key] !== undefined)
  if (declared.length === 0) return {}
  if (declared.length !== 3) return null

  const { entry, stop, target } = value
  if (!isFiniteNumber(entry) || !isFiniteNumber(stop) || !isFiniteNumber(target)) return null
  return { entry, stop, target }
}

function parseBoxStyle(value: unknown): BoxStyle {
  return isBoxStyle(value) ? value : DEFAULT_BOX_STYLE
}

function isBoxStyle(value: unknown): value is BoxStyle {
  if (!isRecord(value)) return false
  const { fill, fillOpacity, stroke, strokeOpacity } = value
  return (
    typeof fill === 'string' &&
    typeof stroke === 'string' &&
    isFiniteNumber(fillOpacity) &&
    fillOpacity >= 0 &&
    fillOpacity <= 1 &&
    isFiniteNumber(strokeOpacity) &&
    strokeOpacity >= 0 &&
    strokeOpacity <= 1
  )
}

function parseRanges(value: unknown): Partial<Record<WindowKind, TimeRange>> {
  if (!isRecord(value)) return {}
  const ranges: Partial<Record<WindowKind, TimeRange>> = {}
  for (const kind of WINDOW_KINDS) {
    const range = parseTimeRange(value[kind])
    if (range !== null) ranges[kind] = range
  }
  return ranges
}

function parseTimeRange(value: unknown): TimeRange | null {
  if (!isRecord(value)) return null
  const range: TimeRange = {}
  if (value.from !== undefined) {
    if (!isFiniteNumber(value.from)) return null
    range.from = value.from
  }
  if (value.to !== undefined) {
    if (!isFiniteNumber(value.to)) return null
    range.to = value.to
  }
  return range
}

function isPositiveInteger(value: unknown): value is number {
  return isFiniteNumber(value) && Number.isInteger(value) && value >= 1
}
