/**
 * Herramienta de dibujo activa en la toolbar (plan `position-boxes-plan.md`, D6):
 * una sola armada a la vez; `null` = ninguna (solo seleccionar/redimensionar).
 * `long`/`short` se crean con un clic (T4) y la toolbar los expone en T5.
 */
export type DrawingTool = 'profile' | 'box' | 'long' | 'short'
