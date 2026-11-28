/** `localStorage` del navegador; inaccesible (sandbox/cuota) → null y la UI sigue en memoria. */
export function browserStorage(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}
