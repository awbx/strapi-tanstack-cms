/**
 * The focal point an editor sets on an image in Strapi's Media Library
 * (Edit image > Focal point). Strapi stores it on the upload file as JSON,
 * `{ x, y }`, each a percentage from the top-left corner (0 to 100), or null
 * when none was set. A crop (`object-fit: cover`) keeps that point in view:
 * `object-position: x% y%`.
 */
export interface FocalPoint {
  x: number
  y: number
}

const percent = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : undefined

/** The focal point of a media's `focalPoint` field, or null (none, or not the expected shape). */
export function parseFocalPoint(value: unknown): FocalPoint | null {
  if (!value || typeof value !== 'object') return null
  const x = percent((value as { x?: unknown }).x)
  const y = percent((value as { y?: unknown }).y)
  if (x === undefined || y === undefined) return null
  return { x, y }
}

const round = (value: number) => Math.round(value * 100) / 100

/**
 * The CSS `object-position` for a focal point, or undefined for the centre
 * (no focal point, or 50% 50%: the browser's default needs no style).
 */
export function focalObjectPosition(value: unknown): string | undefined {
  const point = parseFocalPoint(value)
  if (!point || (point.x === 50 && point.y === 50)) return undefined
  return `${round(point.x)}% ${round(point.y)}%`
}
