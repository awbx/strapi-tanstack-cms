/*
 * What the OAuth return page shows (`/auth/callback/<provider>?error=`): the
 * provider's or Strapi's failure, by what the user can do about it, never
 * Strapi's message itself. Set by the relay (./oauth-relay.server.ts),
 * translated under `auth.oauth.errors.*`.
 */
export const OAUTH_ERRORS = [
  'cancelled',
  'email_not_verified',
  'account_disabled',
  'account_exists',
  'already_linked',
  'sign_up_disabled',
  'session_expired',
  'signed_out',
  'rate_limited',
  'oauth_unavailable',
  'failed',
] as const
export type OAuthErrorKey = (typeof OAUTH_ERRORS)[number]

/** A Strapi error answer (`details.code`) as the return page's error. */
export function oauthErrorFor(status: number, body: unknown): OAuthErrorKey {
  const details = (body as { error?: { details?: { code?: unknown; reason?: unknown } } } | null)?.error?.details
  switch (details?.code) {
    case 'EMAIL_NOT_VERIFIED':
      return 'email_not_verified'
    case 'BLOCKED':
      return 'account_disabled'
    case 'ACCOUNT_EXISTS':
      return 'account_exists'
    case 'ALREADY_LINKED':
      return 'already_linked'
    case 'SIGN_UP_DISABLED':
      return 'sign_up_disabled'
    case 'RATE_LIMITED':
      return 'rate_limited'
    case 'OAUTH_FAILED':
      return details.reason === 'state_used' || details.reason === 'expired_transaction' ? 'session_expired' : 'failed'
  }
  if (status === 401) return 'signed_out'
  if (status === 429) return 'rate_limited'
  if (status >= 500) return 'oauth_unavailable'
  return 'failed'
}
