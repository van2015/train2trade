/**
 * Abstracción mínima del cliente `WebSocket` (como `FetchLike` en `http.ts`)
 * para poder inyectarla en tests: el navegador real es `globalThis.WebSocket`.
 * Los manejadores se declaran sin parámetros (el evento no se usa).
 */
export interface WebSocketLike {
  onopen: (() => void) | null
  onmessage: ((event: { data: string }) => void) | null
  onerror: ((event: unknown) => void) | null
  onclose: (() => void) | null
  send(data: string): void
  close(): void
}

export type WebSocketFactory = (url: string) => WebSocketLike

/**
 * `WebSocket` del navegador como fábrica por defecto: devuelve un wrapper con
 * los handlers propios (los eventos nativos se traducen con
 * `addEventListener`, sin duplicar invocaciones).
 */
export const openWebSocket: WebSocketFactory = (url) => {
  const socket = new WebSocket(url)
  const wrapper: WebSocketLike = {
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
    send: (data) => socket.send(data),
    close: () => socket.close(),
  }
  socket.addEventListener('open', () => wrapper.onopen?.())
  socket.addEventListener('message', (event) => wrapper.onmessage?.({ data: String(event.data) }))
  socket.addEventListener('error', (event) => wrapper.onerror?.(event))
  socket.addEventListener('close', () => wrapper.onclose?.())
  return wrapper
}
