import { MarketDataError } from '@/api/marketDataProvider'

/** Abstracción mínima de `fetch` para poder inyectarla en tests. */
export type FetchLike = (url: string) => Promise<Response>

export interface GetJsonOptions {
  /** Host citado en el mensaje de fallo de red. */
  baseUrl: string
  fetch?: FetchLike
  /** Cuerpo de un HTTP de error → detalle legible (mejor esfuerzo). */
  describeErrorBody?: (body: unknown) => string
}

/**
 * GET que devuelve el cuerpo ya parseado con los fallos traducidos a
 * `MarketDataError`: red caída, HTTP de error y cuerpo que no es JSON. Es el
 * plumbing común a cualquier proveedor REST; el contrato, el parseo de filas y
 * el detalle del error de cada exchange son del proveedor.
 */
export async function getJson(url: string, options: GetJsonOptions): Promise<unknown> {
  const { baseUrl, describeErrorBody } = options
  const fetchImpl = options.fetch ?? ((target: string) => fetch(target))

  let response: Response
  try {
    response = await fetchImpl(url)
  } catch (error) {
    throw new MarketDataError(`No se pudo contactar con el exchange (${baseUrl})`, error)
  }

  if (!response.ok) {
    const detail = await errorDetail(response, describeErrorBody)
    const suffix = detail === '' ? '' : `: ${detail}`
    throw new MarketDataError(`El exchange respondió ${response.status}${suffix}`)
  }

  try {
    return await response.json()
  } catch (error) {
    throw new MarketDataError('La respuesta del exchange no es JSON válido', error)
  }
}

/** Detalle del cuerpo de un HTTP de error; `''` si no hay descripción o es ilegible. */
async function errorDetail(
  response: Response,
  describe: ((body: unknown) => string) | undefined,
): Promise<string> {
  if (describe === undefined) return ''
  try {
    return describe(await response.json())
  } catch {
    // Cuerpo no JSON o descripción fallida: seguimos sin detalle.
    return ''
  }
}
