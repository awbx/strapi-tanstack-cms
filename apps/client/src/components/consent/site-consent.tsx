/**
 * Cookie consent for the whole site (FEATURES.consent): the store, the
 * banner and dialog, and analytics. The root layout wraps the page in it,
 * with the request's consent cookie and GPC from its loader. Feature off: no
 * banner, everything allowed, analytics loads when a provider is configured.
 */
import * as React from 'react'
import { useQuery } from '@tanstack/react-query'
import { CONSENT_FEATURES } from '@cms/shared'

import { ConsentProvider } from '@/lib/consent/context'
import type { ConsentRequest } from '@/lib/consent/cookie'
import { consentDefaults, consentSettingsFrom } from '@/lib/consent/texts'
import { consentQueries, type Lang } from '@/routes/-queries'
import { AnalyticsTracker } from './analytics-tracker'
import { ConsentBannerSpacer } from './consent-controls'
import { useT } from '@/lib/i18n/use-t'

// The banner and its settings dialog: downloaded only when consent is on.
const ConsentBanner = React.lazy(() => import('./consent-banner').then((module) => ({ default: module.ConsentBanner })))

export interface SiteConsentProps {
  lang: Lang
  request: ConsentRequest | null | undefined
  children: React.ReactNode
  /** Off for a page shown inside another site (a form's embed): consent state without the banner. */
  banner?: boolean
}

export function SiteConsent({ lang, request, children, banner = true }: SiteConsentProps) {
  const entry = useQuery({ ...consentQueries.settings(lang), enabled: CONSENT_FEATURES.enabled }).data?.data
  const t = useT()
  const settings = React.useMemo(() => consentSettingsFrom(entry, consentDefaults(t)), [entry, t])
  return (
    <ConsentProvider
      enabled={CONSENT_FEATURES.enabled}
      settings={settings}
      cookie={request?.cookie ?? null}
      gpc={request?.gpc ?? false}
      locale={lang.locale}
    >
      {banner && CONSENT_FEATURES.enabled && (
        <React.Suspense fallback={null}>
          <ConsentBanner />
        </React.Suspense>
      )}
      {children}
      {banner && <ConsentBannerSpacer />}
      <AnalyticsTracker />
    </ConsentProvider>
  )
}
