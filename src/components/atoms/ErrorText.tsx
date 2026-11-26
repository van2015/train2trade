export interface ErrorTextProps {
  /** Mensaje ya formateado; `null` no pinta nada. */
  error: string | null
  /** `data-testid` del párrafo (uno por panel). */
  testId: string
}

/** Párrafo de error de panel (clase `status status--error`, `role="status"`). */
export function ErrorText({ error, testId }: ErrorTextProps) {
  if (error === null) return null
  return (
    <p className="status status--error" role="status" data-testid={testId}>
      {error}
    </p>
  )
}
