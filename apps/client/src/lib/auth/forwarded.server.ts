import '@tanstack/react-start/server-only'

import { visitorIp } from '@/lib/contact/send.server'

/*
 * Headers of the visitor's request that auth calls pass on to Strapi: the
 * user agent (the session's device name) and the visitor's IP as the only
 * X-Forwarded-For entry. Strapi (IS_PROXIED, PROXY_MAX_IPS_COUNT=1) then
 * rate-limits sign-ins per visitor; without it every visitor would share this
 * server's address, and one could lock everyone out.
 */
export function visitorHeaders(header: (name: string) => string | undefined | null, socketIp: string | undefined | null) {
  const headers: Record<string, string> = {}
  const userAgent = header('user-agent')
  if (userAgent) headers['user-agent'] = userAgent
  const ip = visitorIp(header('x-forwarded-for'), socketIp)
  if (ip) headers['x-forwarded-for'] = ip
  return headers
}
