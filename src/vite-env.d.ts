/// <reference types="vite/client" />

/**
 * Variables de entorno expuestas al cliente (prefijo `VITE_`, inyectadas por
 * Vite **en tiempo de build**).
 */
interface ImportMetaEnv {
  /**
   * URL base de las velas de SimpleFX. Ausente o vacía ⇒ el host directo
   * (`candles-core`, cuyo CORS solo permite localhost); en producción
   * (`.env.production`) vale `/sfx` y apunta al proxy same-origin del
   * despliegue (plan `simplefx-catalog-cors-plan.md`, D5/D6).
   */
  readonly VITE_SIMPLEFX_BASE_URL?: string
}
