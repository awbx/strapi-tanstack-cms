/**
 * The light parts of cookie consent, outside the banner's module (which the
 * site loads only when consent is on: ./site-consent.tsx): the space the
 * banner covers, and the footer's "Cookie settings" button.
 */
import { useConsent } from '@/lib/consent/context'

/** Room under the page for the bar while it shows, so the footer is never hidden behind it. */
export function ConsentBannerSpacer() {
  const { bannerOpen } = useConsent()
  return bannerOpen ? <div aria-hidden className="h-64 sm:h-48 md:h-32" /> : null
}

/** "Cookie settings" (the footer): reopens the dialog. Nothing when consent is not managed. */
export function CookieSettingsButton({ className }: { className?: string }) {
  const consent = useConsent()
  if (!consent.managed) return null
  return (
    <button type="button" className={className} onClick={consent.openSettings} data-testid="cookie-settings">
      {consent.settings.settingsLinkLabel}
    </button>
  )
}
