const ORIGINAL_TZ = process.env.TZ

/**
 * Ejecuta `run` con el huso dado y lo restaura siempre (plan
 * `local-timezone-plan.md`, D6): Node e `Intl` leen `process.env.TZ` en cada
 * consulta, así que un test puede cambiarlo para probar el desfase real.
 */
export function withTz<T>(tz: string, run: () => T): T {
  process.env.TZ = tz
  try {
    return run()
  } finally {
    restoreTz()
  }
}

/** Vuelve al huso con el que arrancó el worker (por si un test lo dejó cambiado). */
export function restoreTz(): void {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ
  else process.env.TZ = ORIGINAL_TZ
}
