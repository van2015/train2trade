import type { WebSocketFactory, WebSocketLike } from '@/api/webSocket'

/**
 * WebSocket falso para tests (plan `live-feed-plan.md`, T1–T4): registra la
 * URL, los mensajes enviados y expone emisores para que el test simule
 * apertura, mensajes y cortes. Sin temporizadores ni red reales.
 */
export class FakeWebSocket implements WebSocketLike {
  onopen: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  onerror: ((event: unknown) => void) | null = null
  onclose: (() => void) | null = null
  readonly sent: string[] = []
  closed = false

  constructor(readonly url: string) {}

  send(data: string): void {
    this.sent.push(data)
  }

  close(): void {
    this.closed = true
  }

  /** Simula la apertura (dispara `onopen`). */
  open(): void {
    this.onopen?.()
  }

  /** Simula un mensaje de texto (objeto serializado o string crudo). */
  message(body: unknown): void {
    this.onmessage?.({ data: typeof body === 'string' ? body : JSON.stringify(body) })
  }

  /** Simula un corte de red (dispara `onclose`). */
  drop(): void {
    this.onclose?.()
  }
}

/** Fábrica que registra todos los sockets abiertos, en orden. */
export function fakeWebSocketFactory(): {
  factory: WebSocketFactory
  sockets: FakeWebSocket[]
} {
  const sockets: FakeWebSocket[] = []
  const factory: WebSocketFactory = (url) => {
    const socket = new FakeWebSocket(url)
    sockets.push(socket)
    return socket
  }
  return { factory, sockets }
}
