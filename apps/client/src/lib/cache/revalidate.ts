import { timingSafeEqual } from 'node:crypto'

/**
 * POST /api/revalidate, called by Strapi when content changes
 * (apps/strapi/src/utils/revalidate.ts): `Authorization: Bearer
 * <REVALIDATE_SECRET>`. Drops every cached page and Strapi read of this
 * process, and the redirect table (lib/redirects). Everything, not the changed type only: a page embeds the
 * navigation, the global settings and related entries, so no narrower purge
 * is safe. The body (`{ uid, action }`, and for a shared section the
 * documents that place it, `referencedBy`) is only logged.
 *
 * 404 when REVALIDATE_SECRET is not set (the route does not exist), 401 for
 * a missing or wrong secret, 405 for another method.
 */
function sameSecret(given: string, expected: string) {
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

const json = (status: number, body: unknown) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store' } })

export async function handleRevalidate(
  request: Request,
  { secret, purge, log = console.info }: { secret: string | undefined; purge: () => void; log?: (message: string) => void },
): Promise<Response> {
  if (!secret) return json(404, { error: 'Not Found' })
  if (request.method.toUpperCase() !== 'POST') {
    return new Response(null, { status: 405, headers: { allow: 'POST', 'cache-control': 'no-store' } })
  }
  const token = /^Bearer\s+(.+)$/i.exec(request.headers.get('authorization') ?? '')?.[1]?.trim()
  if (!token || !sameSecret(token, secret)) return json(401, { error: 'Unauthorized' })

  let reason = ''
  try {
    const body = (await request.json()) as { uid?: unknown; action?: unknown; referencedBy?: unknown }
    // A shared section lists the documents that place it.
    const used = Array.isArray(body?.referencedBy) ? `, used by ${body.referencedBy.length} document(s)` : ''
    if (typeof body?.uid === 'string') reason = ` (${String(body.action ?? 'change')} ${body.uid}${used})`.slice(0, 200)
  } catch {
    // No or not a JSON body: purge anyway.
  }
  purge()
  log(`[cache] purged${reason}`)
  return json(200, { purged: true })
}
