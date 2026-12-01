import { useRef, useState } from 'react'
import { CsvCandlesImporter, type CsvTimestampFormat } from '@/domain/candles/csv'
import type { Candle } from '@/domain/candles/candle'
import { describeError } from '@/domain/errors'
import { Field } from '@/components/atoms/Field'
import { Button } from '@/components/atoms/Button'

const TIMESTAMP_FORMATS: readonly { value: CsvTimestampFormat; label: string }[] = [
  { value: 'unixMs', label: 'Unix (ms)' },
  { value: 'unixSeconds', label: 'Unix (s)' },
  { value: 'iso8601', label: 'ISO 8601' },
]

/** FileReader en vez de `file.text()`: disponible también en jsdom (tests). */
function readFileText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(reader.error ?? new Error('No se pudo leer el fichero'))
    reader.readAsText(file)
  })
}

export interface CsvImportPanelProps {
  /** Destino de la importación, p. ej. `BTC/USDT · 1h` (solo informativo). */
  target: string
  disabled?: boolean
  onImport: (candles: readonly Candle[]) => void | Promise<void>
  onError: (message: string) => void
}

/**
 * Importación de velas desde CSV: lee, parsea con `CsvCandlesImporter` (dominio
 * puro) y entrega velas validadas. El guardado lo decide el padre.
 */
export function CsvImportPanel({
  target,
  disabled = false,
  onImport,
  onError,
}: CsvImportPanelProps) {
  const [fileName, setFileName] = useState<string | null>(null)
  const [timestampFormat, setTimestampFormat] = useState<CsvTimestampFormat>('unixMs')
  const [hasHeader, setHasHeader] = useState(true)
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement | null>(null)

  const handleImport = async () => {
    const input = inputRef.current
    if (input === null || busy) return

    const file = input.files?.[0]
    if (file === undefined) return

    setBusy(true)
    try {
      const text = await readFileText(file)
      const candles = new CsvCandlesImporter({ timestampFormat, hasHeader }).parse(text)
      if (candles.length === 0) {
        onError('El CSV no contiene velas válidas')
        return
      }
      await onImport(candles)
      setFileName(null)
      input.value = ''
    } catch (error) {
      onError(describeError(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="csv-panel" aria-label="Importar CSV">
      <h2 className="panel-title">Importar CSV</h2>
      <p className="csv-panel__target">
        Destino: <b data-testid="csv-target">{target}</b>
      </p>

      <Field htmlFor="csv-panel__file" label="Fichero">
        <input
          id="csv-panel__file"
          ref={inputRef}
          type="file"
          accept=".csv,text/csv,text/plain"
          disabled={disabled}
          onChange={(event) => setFileName(event.target.files?.[0]?.name ?? null)}
        />
        {fileName !== null && <p className="csv-panel__file">{fileName}</p>}
      </Field>

      <Field htmlFor="csv-panel__timestamp" label="Formato de tiempo">
        <select
          id="csv-panel__timestamp"
          value={timestampFormat}
          disabled={disabled}
          onChange={(event) => setTimestampFormat(event.target.value as CsvTimestampFormat)}
        >
          {TIMESTAMP_FORMATS.map((format) => (
            <option key={format.value} value={format.value}>
              {format.label}
            </option>
          ))}
        </select>
      </Field>

      <Field check htmlFor="csv-panel__header" label="La primera fila es cabecera">
        <input
          id="csv-panel__header"
          type="checkbox"
          checked={hasHeader}
          disabled={disabled}
          onChange={(event) => setHasHeader(event.target.checked)}
        />
      </Field>

      <p className="csv-panel__hint">Columnas esperadas: time, open, high, low, close, volume</p>

      <Button disabled={disabled || busy || fileName === null} onClick={handleImport}>
        {busy ? 'Importando…' : 'Importar'}
      </Button>
    </section>
  )
}
