/**
 * The `alt` of a Strapi image. Editors write it in the media library
 * ("Alternative text"); an image without one is decorative: `alt=""`, so
 * screen readers skip it. Never the file name: "IMG_2041.jpg" is noise, so
 * alternative text that is the file's name, or looks like a file name, counts
 * as none (the dashboard's content-health widget lists those images).
 */

export interface AltSource {
  alternativeText?: string | null
  /** The upload's file name, when the query returns it. */
  name?: string | null
}

const FILE_NAME = /^[^\s/\\]+\.(?:avif|bmp|gif|heic|heif|ico|jfif|jpe?g|png|svg|tiff?|webp)$/i

/** Whether `text` is a usable description, not empty and not a file name. */
export function isMeaningfulAlt(text: string | null | undefined, fileName?: string | null): text is string {
  const value = text?.trim()
  if (!value) return false
  if (fileName && value.toLowerCase() === fileName.trim().toLowerCase()) return false
  return !FILE_NAME.test(value)
}

/**
 * `override` when given (a component that knows better, '' for an image it
 * knows is decorative), else the media's own alternative text, else ''.
 */
export function altTextOf(media: AltSource | null | undefined, override?: string | null): string {
  if (override !== undefined && override !== null) return override
  const text = media?.alternativeText
  return isMeaningfulAlt(text, media?.name) ? text.trim() : ''
}
