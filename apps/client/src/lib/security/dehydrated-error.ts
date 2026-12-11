import { createSerializationAdapter } from '@tanstack/react-router'

/**
 * What a route error looks like in the page's dehydrated state (security
 * audit, Info). A loader's error is sent to the browser with the page, and by
 * default with its message: internal host names, Strapi's error text. In a
 * production build the server sends a generic message instead, and only the
 * statuses the error page tells apart (401, 403, 404). The error is still
 * reported in full on the server (GlitchTip); the error page shows the
 * message only in development.
 *
 * On the router only (src/router.tsx), not on server functions: their
 * errors are the forms' messages.
 */
export const PUBLIC_ERROR_MESSAGE = 'The server could not complete the request.'

type PublicError = { message: string; status?: number }

const EXPECTED = new Set([401, 403, 404])

function statusOf(error: Error): number | undefined {
  for (const candidate of [error, (error as { cause?: unknown }).cause]) {
    const record = candidate as { status?: unknown; error?: { status?: unknown } } | null | undefined
    const status = typeof record?.status === 'number' ? record.status : record?.error?.status
    if (typeof status === 'number' && EXPECTED.has(status)) return status
  }
  return undefined
}

export function publicErrorAdapter(where: { production: boolean; server: boolean }) {
  return createSerializationAdapter({
    key: 'cms-public-error',
    test: (value: unknown): value is Error => where.production && where.server && value instanceof Error,
    toSerializable: (error: Error): PublicError => {
      const status = statusOf(error)
      return status === undefined ? { message: PUBLIC_ERROR_MESSAGE } : { message: PUBLIC_ERROR_MESSAGE, status }
    },
    fromSerializable: ({ message, status }: PublicError): Error =>
      status === undefined ? new Error(message) : Object.assign(new Error(message), { status }),
  })
}
