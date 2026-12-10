import { createServerFn } from '@tanstack/react-start'

/*
 * Proof of consent (CONSENT_LOG=true): the browser posts each choice here
 * (same-origin only: the CSRF middleware in src/start.ts) and this server
 * relays it to Strapi's POST /api/consent with the visitor's IP, which
 * Strapi rate-limits on (and hashes only with CONSENT_LOG_IP=hash).
 */
export interface ConsentRecordBody {
  id: string
  version: number
  choices: { preferences: boolean; analytics: boolean; marketing: boolean }
  gpc: boolean
  locale: string
}

function recordInput(input: unknown): ConsentRecordBody {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) throw new Error('Invalid consent record')
  return input as ConsentRecordBody
}

export const recordConsentFn = createServerFn({ method: 'POST' })
  .validator(recordInput)
  .handler(async ({ data }): Promise<{ ok: boolean }> => {
    if (process.env.CONSENT_LOG !== 'true') return { ok: false }
    const { getRequestHeader, getRequestIP } = await import('@tanstack/react-start/server')
    const { visitorIp } = await import('@/lib/contact/send.server')
    const { strapiInternalUrl } = await import('@/lib/session/session.server')
    const ip = visitorIp(getRequestHeader('x-forwarded-for'), getRequestIP())
    try {
      const response = await fetch(`${strapiInternalUrl().replace(/\/+$/, '')}/api/consent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(ip ? { 'x-forwarded-for': ip } : {}) },
        body: JSON.stringify(data),
        signal: AbortSignal.timeout(5000),
      })
      return { ok: response.ok }
    } catch {
      return { ok: false }
    }
  })
