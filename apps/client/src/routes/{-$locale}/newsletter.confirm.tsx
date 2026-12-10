/**
 * The confirmation email's link: `/newsletter/confirm?token=`. The loader
 * confirms with Strapi (GET /api/newsletter/confirm) and redirects to the
 * confirmed page, or to the error page with the reason. Never rendered, so
 * nothing about the visitor is ever in a cached page.
 */
import { createFileRoute, redirect } from '@tanstack/react-router'

import { fetchClient } from '@/lib/api'
import { linkErrorReason } from '@/lib/newsletter/links'

export const Route = createFileRoute('/{-$locale}/newsletter/confirm')({
  validateSearch: (search: Record<string, unknown>) => ({
    token: typeof search.token === 'string' ? search.token : undefined,
  }),
  loaderDeps: ({ search }) => ({ token: search.token }),
  loader: async ({ deps, params }) => {
    let reason: 'invalid' | 'expired' | 'error' = 'invalid'
    if (deps.token) {
      const { data, error, response } = await fetchClient.GET('/newsletter/confirm', { params: { query: { token: deps.token } } })
      if (data) throw redirect({ to: '/{-$locale}/newsletter/confirmed', params, replace: true })
      reason = linkErrorReason(response.status, error)
    }
    throw redirect({ to: '/{-$locale}/newsletter/error', params, search: { reason }, replace: true })
  },
  head: () => ({ meta: [{ name: 'robots', content: 'noindex' }, { name: 'referrer', content: 'no-referrer' }] }),
})
