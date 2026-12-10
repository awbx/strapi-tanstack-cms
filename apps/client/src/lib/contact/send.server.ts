import '@tanstack/react-start/server-only'

import { contactResult, GENERIC_CONTACT_ERROR, type ContactResult } from './result'

/*
 * The server function's work: POST the message to Strapi on the internal
 * network, as the visitor. Strapi applies every rule (validation, spam,
 * rate limits); this only relays and translates the answer.
 *
 * The visitor's IP goes in X-Forwarded-For, as the only entry. Strapi, with
 * IS_PROXIED=true and PROXY_MAX_IPS_COUNT=1, reads its client IP from the last
 * entry, so it limits the visitor rather than this server.
 */

export interface SendContactDeps {
  strapiUrl: string
  fetch?: typeof fetch
}

export interface Visitor {
  ip?: string
  userAgent?: string
  acceptLanguage?: string
}

/**
 * The visitor's IP as this server sees it: the last X-Forwarded-For entry,
 * the one the gateway in front of us wrote (nginx sets it to the address it
 * resolved, the the platform ingress appends the peer). Earlier entries come from the
 * browser side and can be forged. No header: the socket's peer (no proxy).
 */
export function visitorIp(forwardedFor: string | undefined | null, socketIp: string | undefined | null) {
  const entries = (forwardedFor ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
  const ip = entries.at(-1) ?? socketIp ?? undefined
  // Only something that looks like an address goes on (no header injection, no junk).
  return ip && /^[0-9a-fA-F:.]{2,45}$/.test(ip) ? ip : undefined
}

export async function sendContactMessage(body: unknown, visitor: Visitor, deps: SendContactDeps): Promise<ContactResult> {
  const headers: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json' }
  if (visitor.ip) headers['x-forwarded-for'] = visitor.ip
  if (visitor.userAgent) headers['user-agent'] = visitor.userAgent.slice(0, 300)
  if (visitor.acceptLanguage) headers['accept-language'] = visitor.acceptLanguage.slice(0, 200)

  let response: Response
  try {
    response = await (deps.fetch ?? fetch)(`${deps.strapiUrl.replace(/\/+$/, '')}/api/contact`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    })
  } catch {
    return { ok: false, kind: 'error', message: GENERIC_CONTACT_ERROR }
  }
  let json: unknown = null
  try {
    json = await response.json()
  } catch {
    // Not JSON (a gateway error page): the status decides.
  }
  return contactResult(response.status, json, response.headers.get('retry-after'))
}
