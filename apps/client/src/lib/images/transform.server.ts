import { createHash } from 'node:crypto'

import { IMAGE_FORMATS, IMAGE_MIME, IMAGE_WIDTHS, type ImageFormat, type ImageWidth } from './sources'
import type { VariantCache } from './variant-cache.server'

/**
 * GET /api/image?src=<upload URL>&w=<width>&f=<avif|webp>[&v=<version>]:
 * an uploaded image as AVIF or WebP at one of `IMAGE_WIDTHS` (README "Images").
 *
 * - Only our uploads: `src` is Strapi's `/uploads/…` (read from Strapi on the
 *   internal network), or an absolute URL under the uploads of Strapi's public
 *   URL, of the site (SITE_URL + /uploads/: the bucket on the platform) or of a
 *   prefix in IMAGE_SOURCES. Anything else is 400: no open proxy.
 * - Only listed widths and formats, quality fixed per format: a bounded set
 *   of variants per file, cached on disk (variant-cache.server.ts).
 * - Never enlarges; keeps the aspect ratio; applies the EXIF orientation.
 * - When the original cannot be read or converted (not an image, too large,
 *   the source is down), 302 to the original: the browser still shows it.
 * - `v` (the file's `updatedAt`) changes when a file is replaced in the Media
 *   Library at the same URL. With it the response is immutable for a year;
 *   without it, a day.
 * - Bounded work (security audit M3): the cache key is the file (its URL in a
 *   canonical form, `src` with a query or fragment refused), width and format,
 *   not `v`, so made-up versions or query strings do not make new variants.
 *   `v` only says how new the variant must be: a cached variant made before
 *   that time is made again, at most once a minute per variant (a forged
 *   future `v` is ignored). At most `concurrency` conversions run and
 *   `maxQueue` wait; past that the request gets the original (302).
 */

export interface ImageRequest {
  src: string
  width: ImageWidth
  format: ImageFormat
  version?: string
}

export interface ImageSourceSettings {
  /** Strapi as the browser reaches it (VITE_STRAPI_URL): its `/uploads/` are read from `strapiInternalUrl`. */
  strapiPublicUrl?: string
  /** Strapi on the internal network (STRAPI_INTERNAL_URL). */
  strapiInternalUrl?: string
  /** The site's public URL (SITE_URL): its `/uploads/` (the bucket behind the site's host on the platform). */
  siteUrl?: string
  /** More URL prefixes to read from (IMAGE_SOURCES, comma-separated): a CDN, another bucket. */
  extraSources?: string[]
}

export interface ResolvedSource {
  /** Where the server reads the original from. */
  fetchUrl: string
  /** Where a browser reads it (the 302 when conversion fails). */
  publicUrl: string
}

const QUALITY: Record<ImageFormat, { quality: number; effort: number }> = {
  // AVIF effort 0-9 (default 4): 3 keeps a first request under a second for a large photo.
  avif: { quality: 50, effort: 3 },
  webp: { quality: 75, effort: 4 },
}

const trim = (value: string) => value.replace(/\/+$/, '')

export function parseImageRequest(url: URL): ImageRequest | null {
  const src = url.searchParams.get('src')
  const width = Number(url.searchParams.get('w'))
  const format = url.searchParams.get('f')
  const version = url.searchParams.get('v') ?? undefined
  if (!src || src.length > 2048) return null
  // One file has one URL: a query or fragment would only make more cache keys.
  if (src.includes('?') || src.includes('#')) return null
  if (!(IMAGE_WIDTHS as readonly number[]).includes(width)) return null
  if (!(IMAGE_FORMATS as readonly string[]).includes(format ?? '')) return null
  if (version !== undefined && !/^[a-z0-9]{1,16}$/.test(version)) return null
  return { src, width: width as ImageWidth, format: format as ImageFormat, version }
}

function parseHttpUrl(value: string): URL | null {
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    if (url.username || url.password) return null
    return url
  } catch {
    return null
  }
}

/**
 * The path with each segment percent-encoded one way (`%61` and `a` are the
 * same file), or null when a segment decodes to a separator.
 */
function canonicalPath(pathname: string): string | null {
  const segments: string[] = []
  for (const segment of pathname.split('/')) {
    let decoded: string
    try {
      decoded = decodeURIComponent(segment)
    } catch {
      return null
    }
    if (decoded.includes('/') || decoded.includes('\\') || decoded === '..' || decoded === '.') return null
    segments.push(encodeURIComponent(decoded))
  }
  return segments.join('/')
}

function canonical(url: URL): URL | null {
  const path = canonicalPath(url.pathname)
  if (path === null) return null
  url.pathname = path
  return url
}

/** `url` (normalised: no `..`) is under `prefix` (a URL ending in `/`). */
function under(url: URL, prefix: string) {
  const base = parseHttpUrl(prefix)
  if (!base) return false
  const basePath = base.pathname.endsWith('/') ? base.pathname : `${base.pathname}/`
  return url.origin === base.origin && url.pathname.startsWith(basePath)
}

/** Where to read `src` from, or null when it is not one of our uploads. */
export function resolveImageSource(src: string, settings: ImageSourceSettings): ResolvedSource | null {
  const strapiPublic = settings.strapiPublicUrl ? trim(settings.strapiPublicUrl) : undefined
  const strapiInternal = trim(settings.strapiInternalUrl || settings.strapiPublicUrl || 'http://localhost:1337')

  if (src.startsWith('/') && !src.startsWith('//')) {
    // Strapi's local provider: a path on Strapi.
    const parsed = parseHttpUrl(`${strapiInternal}${src}`)
    const url = parsed && canonical(parsed)
    if (!url || !under(url, `${strapiInternal}/uploads/`)) return null
    const path = url.href.slice(strapiInternal.length)
    return { fetchUrl: url.href, publicUrl: `${strapiPublic ?? strapiInternal}${path}` }
  }

  const parsed = parseHttpUrl(src)
  const url = parsed && canonical(parsed)
  if (!url) return null
  if (strapiPublic && parseHttpUrl(strapiPublic) && under(url, `${strapiPublic}/uploads/`)) {
    const path = url.href.slice(strapiPublic.length)
    return { fetchUrl: `${strapiInternal}${path}`, publicUrl: url.href }
  }
  const prefixes = [settings.siteUrl ? `${trim(settings.siteUrl)}/uploads/` : '', ...(settings.extraSources ?? [])]
  if (prefixes.some((prefix) => prefix && under(url, prefix))) return { fetchUrl: url.href, publicUrl: url.href }
  return null
}

export function imageSourceSettings(env: Record<string, string | undefined> = process.env): ImageSourceSettings {
  return {
    strapiPublicUrl: env.VITE_STRAPI_URL || import.meta.env?.VITE_STRAPI_URL,
    strapiInternalUrl: env.STRAPI_INTERNAL_URL,
    siteUrl: env.SITE_URL,
    extraSources: (env.IMAGE_SOURCES ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean),
  }
}

/** The cache key of a variant: the file where it is read from, the width and format (not the version). */
export function variantKey(source: ResolvedSource, request: Pick<ImageRequest, 'width' | 'format'>): string {
  return createHash('sha256')
    .update([source.fetchUrl, request.width, request.format].join('\n'))
    .digest('hex')
    .slice(0, 32)
}

/** The time a version token stands for (`versionOf` in sources.ts: base 36 milliseconds). */
export function versionTime(version: string | undefined): number | undefined {
  if (!version) return undefined
  const time = parseInt(version, 36)
  return Number.isSafeInteger(time) ? time : undefined
}

/** Converts an original to `format` at most `width` wide (never wider than the original). */
export async function encodeVariant(original: Uint8Array, width: number, format: ImageFormat): Promise<Uint8Array> {
  const { default: sharp } = await import('sharp')
  // ~100 megapixels at most (a 12000×8000 scan); a bomb is refused, not decoded.
  const pipeline = sharp(original, { limitInputPixels: 100_000_000 })
    .rotate()
    .resize({ width, withoutEnlargement: true })
  const output = format === 'avif' ? pipeline.avif(QUALITY.avif) : pipeline.webp(QUALITY.webp)
  return new Uint8Array(await output.toBuffer())
}

const MAX_SOURCE_BYTES = 25 * 1024 * 1024
const FETCH_TIMEOUT_MS = 15_000

/** Reads an original: 200 and at most MAX_SOURCE_BYTES, redirects not followed. */
export async function fetchOriginal(url: string, fetchImpl: typeof fetch = fetch): Promise<Uint8Array> {
  const response = await fetchImpl(url, { redirect: 'manual', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
  if (response.status !== 200 || !response.body) throw new Error(`original: HTTP ${response.status}`)
  const length = Number(response.headers.get('content-length'))
  if (length > MAX_SOURCE_BYTES) throw new Error('original: too large')
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > MAX_SOURCE_BYTES) {
      await reader.cancel()
      throw new Error('original: too large')
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks)
}

export class QueueFullError extends Error {
  constructor() {
    super('too many conversions waiting')
  }
}

/** At most `limit` conversions at a time (they take the CPU); at most `maxWaiting` wait, the rest are refused (QueueFullError). */
export function limiter(limit: number, maxWaiting = Infinity) {
  let running = 0
  const waiting: (() => void)[] = []
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (running >= limit) {
      if (waiting.length >= maxWaiting) throw new QueueFullError()
      await new Promise<void>((resolve) => waiting.push(resolve))
    }
    running++
    try {
      return await task()
    } finally {
      running--
      waiting.shift()?.()
    }
  }
}

export interface ImageHandlerDeps {
  settings: ImageSourceSettings
  cache: VariantCache
  fetchOriginal?: (url: string) => Promise<Uint8Array>
  encode?: (original: Uint8Array, width: number, format: ImageFormat) => Promise<Uint8Array>
  concurrency?: number
  /** Conversions that may wait for a slot; past it the original is sent (default 32). */
  maxQueue?: number
  log?: (message: string) => void
  now?: () => number
}

const YEAR = 365 * 24 * 60 * 60
const DAY = 24 * 60 * 60
/** A cached variant older than the version asked for is made again at most this often. */
const REMAKE_AFTER_MS = 60_000
/** Clock drift allowed between Strapi (which sets `updatedAt`) and this server. */
const FUTURE_SKEW_MS = 5 * 60_000

export function createImageHandler(deps: ImageHandlerDeps) {
  const read = deps.fetchOriginal ?? ((url: string) => fetchOriginal(url))
  const encode = deps.encode ?? encodeVariant
  const log = deps.log ?? console.warn
  const now = deps.now ?? Date.now
  const run = limiter(deps.concurrency ?? 2, deps.maxQueue ?? 32)
  // One conversion per variant at a time: concurrent requests share it.
  const inFlight = new Map<string, Promise<Uint8Array>>()

  return async function handleImage(request: Request): Promise<Response> {
    const method = request.method.toUpperCase()
    if (method !== 'GET' && method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } })
    }
    const parsed = parseImageRequest(new URL(request.url))
    if (!parsed) return new Response('Bad image request', { status: 400, headers: { 'cache-control': 'no-store' } })
    const source = resolveImageSource(parsed.src, deps.settings)
    if (!source) return new Response('Not an upload of this site', { status: 400, headers: { 'cache-control': 'no-store' } })

    const key = variantKey(source, parsed)
    const clock = now()
    // A version from the future is forged (or a clock far off): treated as none.
    const asked = versionTime(parsed.version)
    const version = asked !== undefined && asked <= clock + FUTURE_SKEW_MS ? asked : undefined

    let storedAt = await deps.cache.storedAt(key)
    let body = storedAt === undefined ? undefined : await deps.cache.get(key)
    if (!body) storedAt = undefined
    // Made before the version asked for (the file was replaced since): make it again, unless just made.
    const stale = storedAt !== undefined && version !== undefined && storedAt < version
    const remake = stale && clock - storedAt! >= REMAKE_AFTER_MS

    if (!body || remake) {
      let pending = inFlight.get(key)
      if (!pending) {
        const madeAt = clock
        pending = run(async () => encode(await read(source.fetchUrl), parsed.width, parsed.format))
        inFlight.set(key, pending)
        pending
          .then(
            (bytes) => deps.cache.set(key, bytes, madeAt),
            () => undefined,
          )
          .finally(() => inFlight.delete(key))
      }
      try {
        body = await pending
        storedAt = clock
      } catch (error) {
        if (!(error instanceof QueueFullError)) {
          log(`[image] ${parsed.src} (${parsed.width} ${parsed.format}): ${error instanceof Error ? error.message : String(error)}; serving the original`)
        }
        // Not cached anywhere: a later request tries again.
        return new Response(null, { status: 302, headers: { location: source.publicUrl, 'cache-control': 'no-store' } })
      }
    }

    const current = !(stale && !remake)
    const etag = `"${key}-${storedAt!.toString(36)}"`
    const cacheControl = !current
      ? // Maybe the old file: not kept under the new version's URL.
        `public, max-age=${REMAKE_AFTER_MS / 1000}`
      : version !== undefined
        ? `public, max-age=${YEAR}, immutable`
        : `public, max-age=${DAY}`
    const headers = {
      'content-type': IMAGE_MIME[parsed.format],
      'cache-control': cacheControl,
      etag,
      'x-content-type-options': 'nosniff',
    }
    if (request.headers.get('if-none-match') === etag) {
      return new Response(null, { status: 304, headers })
    }
    return new Response(method === 'HEAD' ? null : (body as Uint8Array<ArrayBuffer>), {
      status: 200,
      headers: { ...headers, 'content-length': String(body.byteLength) },
    })
  }
}
