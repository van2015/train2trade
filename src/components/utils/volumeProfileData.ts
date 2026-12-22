import { Candle } from '@/domain/candles/candle'
import { buildVolumeProfile, ProfileRow, VolumeProfile } from '@/domain/volumeProfile/volumeProfile'

export type VolumeProfileMode = 'total' | 'updown' | 'delta'
export type VolumeProfilePlacement = 'left' | 'right'

/**
 * Rango dibujado por el usuario en el gráfico: un **periodo**
 * `[from, toExclusive)` (ms, inicio inclusivo, fin exclusivo) cuyos extremos
 * son aperturas de vela ancladas al snapeo (plan
 * `frvp-lower-timeframe-plan.md`, D5).
 *
 * `toExclusive` se fija al crear y al mover el extremo final como
 * `to + ancho del ancla`, de modo que la última vela ancla queda **dentro** del
 * periodo aunque el perfil se recalcule con una temporalidad más fina (con `to`
 * solo esas velas se caían y el histograma cambiaba al cambiar de TF).
 */
export interface VolumeProfileSpec {
  id: string
  from: number
  /** Apertura de la última vela ancla (la usan la caja, los tiradores y el hit-test). */
  to: number
  /** Fin del periodo, exclusivo. */
  toExclusive: number
}

/** Ajustes globales del indicador (aplican a todos los rangos dibujados). */
export interface VolumeProfileSettings {
  /** Número de filas del histograma (entero >= 1). */
  rows: number
  /** % de volumen de la value area (0–100). */
  valueAreaPct: number
  mode: VolumeProfileMode
  /** Ancho de la fila más larga, en % del ancho del rango dibujado. */
  widthPct: number
  placement: VolumeProfilePlacement
  showPoc: boolean
  showVah: boolean
  showVal: boolean
  showBox: boolean
}

export const DEFAULT_VOLUME_PROFILE_SETTINGS: VolumeProfileSettings = {
  rows: 24,
  valueAreaPct: 70,
  mode: 'total',
  widthPct: 40,
  placement: 'left',
  showPoc: true,
  showVah: true,
  showVal: true,
  showBox: true,
}

/** Barra ya normalizada: `weight` es la fracción del máximo (0–1) que manda el ancho. */
export interface ProfileBar {
  priceFrom: number
  priceTo: number
  weight: number
  /** Fracción 0–1 de la fila que es volumen up (segmenta el modo `updown`). */
  upShare: number
}

export type ProfileLineKind = 'poc' | 'vah' | 'val'

export interface ProfileLine {
  kind: ProfileLineKind
  price: number
}

/** Modelo de dibujo de un perfil: datos de dominio normalizados, sin coordenadas. */
export interface ProfileRender {
  id: string
  from: number
  to: number
  minPrice: number
  maxPrice: number
  /** En orden de precio ascendente. */
  bars: readonly ProfileBar[]
  /** Orden de pintado: value area debajo, POC encima. */
  lines: readonly ProfileLine[]
  showBox: boolean
  mode: VolumeProfileMode
  widthPct: number
  placement: VolumeProfilePlacement
}

/**
 * Render de un perfil: calcula el dominio del rango y lo normaliza para pintar.
 * Un rango sin velas (o con ajustes a medias) devuelve `null` en vez de
 * lanzar: el perfil no debe tumbar el render del gráfico (patrón
 * `strategyPreview`, una entrada rota degrada a "no se pinta").
 */
export function buildProfileRender(
  candles: readonly Candle[],
  spec: VolumeProfileSpec,
  settings: VolumeProfileSettings,
): ProfileRender | null {
  let profile: VolumeProfile
  try {
    profile = buildVolumeProfile(candles, {
      from: spec.from,
      // El spec es el periodo [from, toExclusive) y el dominio trabaja con
      // aperturas inclusivas: el último ms del periodo. Los tiempos son ms
      // enteros, así que `time <= toExclusive - 1` ⇔ `time < toExclusive`.
      to: spec.toExclusive - 1,
      rows: settings.rows,
      valueAreaPct: settings.valueAreaPct,
    })
  } catch {
    return null
  }

  const lines: ProfileLine[] = []
  if (settings.showVah) lines.push({ kind: 'vah', price: profile.vah })
  if (settings.showVal) lines.push({ kind: 'val', price: profile.val })
  if (settings.showPoc) lines.push({ kind: 'poc', price: profile.poc })

  return {
    id: spec.id,
    from: spec.from,
    to: spec.to,
    minPrice: profile.minPrice,
    maxPrice: profile.maxPrice,
    bars: toProfileBars(profile.rows, settings.mode),
    lines,
    showBox: settings.showBox,
    mode: settings.mode,
    widthPct: settings.widthPct,
    placement: settings.placement,
  }
}

/**
 * Normaliza las filas a `weight` (fracción del máximo según el modo) y
 * `upShare`. En `total`/`updown` el ancho es volumen relativo; en `delta` es
 * |up − down| relativo al mayor delta (con signo en el color, al pintar).
 */
function toProfileBars(rows: readonly ProfileRow[], mode: VolumeProfileMode): ProfileBar[] {
  let maxVolume = 0
  let maxAbsDelta = 0
  for (const row of rows) {
    if (row.volume > maxVolume) maxVolume = row.volume
    const delta = Math.abs(row.upVolume - row.downVolume)
    if (delta > maxAbsDelta) maxAbsDelta = delta
  }

  return rows.map((row) => {
    const delta = Math.abs(row.upVolume - row.downVolume)
    const weight =
      mode === 'delta'
        ? maxAbsDelta === 0
          ? 0
          : delta / maxAbsDelta
        : maxVolume === 0
          ? 0
          : row.volume / maxVolume
    return {
      priceFrom: row.priceFrom,
      priceTo: row.priceTo,
      weight,
      upShare: row.volume === 0 ? 0 : row.upVolume / row.volume,
    }
  })
}
