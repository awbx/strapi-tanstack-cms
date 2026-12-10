/**
 * What a failed confirm or unsubscribe link means for the visitor, from
 * Strapi's answer: a 400 carries `details.reason` (`invalid` or `expired`);
 * anything else is our failure, not the link's.
 */
export type LinkError = 'invalid' | 'expired' | 'error'

export function linkErrorReason(status: number, body: unknown): LinkError {
  if (status !== 400) return 'error'
  const reason = (body as { error?: { details?: { reason?: unknown } } } | null)?.error?.details?.reason
  return reason === 'expired' ? 'expired' : 'invalid'
}

export function parseLinkError(value: unknown): LinkError {
  return value === 'expired' || value === 'error' ? value : 'invalid'
}
