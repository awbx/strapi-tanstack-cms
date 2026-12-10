import { createServerFn } from '@tanstack/react-start'

import type { ContactResult } from './result'

/*
 * The contact form posts here (same-origin only: the CSRF middleware in
 * src/start.ts), and this server posts to Strapi's /api/contact. The input is
 * only checked to be a small plain object: Strapi validates it with the same
 * schema as the form and its field errors come back as they are.
 */
function contactInput(input: unknown): Record<string, unknown> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) throw new Error('Invalid contact form input')
  return input as Record<string, unknown>
}

export const submitContactFn = createServerFn({ method: 'POST' })
  .validator(contactInput)
  .handler(async ({ data }): Promise<ContactResult> => {
    const { getRequestHeader, getRequestIP } = await import('@tanstack/react-start/server')
    const { sendContactMessage, visitorIp } = await import('./send.server')
    const { strapiInternalUrl } = await import('@/lib/session/session.server')
    return sendContactMessage(
      data,
      {
        ip: visitorIp(getRequestHeader('x-forwarded-for'), getRequestIP()),
        userAgent: getRequestHeader('user-agent'),
        acceptLanguage: getRequestHeader('accept-language'),
      },
      { strapiUrl: strapiInternalUrl() },
    )
  })
