import '@tanstack/react-start/server-only'

/*
 * `/api/newsletter/unsubscribe?token=`: the URL in every newsletter email's
 * `List-Unsubscribe` header (Strapi writes it, src/utils/newsletter/emails.ts).
 *
 * - POST (RFC 8058: the mail client's own unsubscribe button, body
 *   `List-Unsubscribe=One-Click`): relayed to Strapi's
 *   POST /api/newsletter/unsubscribe on the internal network.
 * - GET (a client that opens the header's URL in a browser): 303 to the
 *   site's unsubscribe page, whose button does the rest. A GET never
 *   unsubscribes.
 */

const TOKEN = /^[A-Za-z0-9._-]{16,512}$/

export interface OneClickDeps {
  strapiUrl: string
  fetch?: typeof fetch
}

const text = (status: number, body: string) =>
  new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } })

export async function oneClickUnsubscribe(request: Request, deps: OneClickDeps): Promise<Response> {
  const url = new URL(request.url)
  const token = url.searchParams.get('token') ?? ''
  if (!TOKEN.test(token)) return text(400, 'This unsubscribe link is not valid.')

  if (request.method === 'GET' || request.method === 'HEAD') {
    return new Response(null, {
      status: 303,
      headers: { location: `/newsletter/unsubscribe?token=${encodeURIComponent(token)}`, 'cache-control': 'no-store' },
    })
  }

  let response: Response
  try {
    response = await (deps.fetch ?? fetch)(
      `${deps.strapiUrl.replace(/\/+$/, '')}/api/newsletter/unsubscribe?token=${encodeURIComponent(token)}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body: 'List-Unsubscribe=One-Click',
        signal: AbortSignal.timeout(10_000),
      },
    )
  } catch {
    return text(502, 'Unsubscribing failed. Please try again later.')
  }
  await response.body?.cancel()
  if (response.ok) return text(200, 'You are unsubscribed.')
  if (response.status === 400) return text(400, 'This unsubscribe link is not valid.')
  return text(502, 'Unsubscribing failed. Please try again later.')
}
