/**
 * Wires lib/analytics to the page: the consent in force (loads or unloads
 * the provider as it changes, no reload) and a pageview on every resolved
 * navigation (the router's `onResolved` event), plus the first page.
 * Browser only; renders nothing.
 */
import * as React from 'react'
import { useRouter } from '@tanstack/react-router'

import { getAnalytics } from '@/lib/analytics'
import { runtimeConfig } from '@/lib/app-config'
import { useConsent } from '@/lib/consent/context'

const absolute = (href: string) => new URL(href, window.location.origin).href

export function AnalyticsTracker() {
  const router = useRouter()
  const { managed, choices } = useConsent()

  React.useEffect(() => {
    getAnalytics(runtimeConfig()).setConsent(managed ? choices : null)
  }, [managed, choices])

  React.useEffect(() => {
    const analytics = getAnalytics(runtimeConfig())
    analytics.pageview(absolute(router.state.location.href), document.title)
    return router.subscribe('onResolved', ({ toLocation, pathChanged }) => {
      // After the head update, so the title is the new page's.
      if (pathChanged) requestAnimationFrame(() => analytics.pageview(absolute(toLocation.href), document.title))
    })
  }, [router])

  return null
}
