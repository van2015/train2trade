/** Entero dentro de `[min, max]`; cualquier otra entrada se ignora (campo controlado). */
export function clampInt(raw: string, min: number, max: number): number | null {
  const value = Number(raw)
  if (!Number.isInteger(value) || value < min || value > max) return null
  return value
}
