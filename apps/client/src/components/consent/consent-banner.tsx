/**
 * The cookie banner (a bar at the bottom of the window until the visitor
 * answers) and the settings dialog (per-category switches), both from
 * lib/consent. Texts come from Strapi in the page's language.
 *
 * No dark patterns (CNIL, EDPB guidelines 03/2022): "Reject all" sits next to
 * "Accept all" with the same weight, and nothing is pre-ticked. The bar is
 * not modal: the page stays readable and usable behind it. It comes first in
 * the document so keyboard and screen reader users meet it first, without
 * moving their focus.
 */
import * as React from 'react'

import { RichTextInline } from '@/components/content/rich-text-body'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { useConsent } from '@/lib/consent/context'
import { OPTIONAL_CATEGORIES, type ConsentChoices } from '@/lib/consent/cookie'
import type { ConsentSettings } from '@/lib/consent/texts'
import { useLocalizeHref } from '@/lib/i18n/queries'
import { isExternalUrl } from '@/lib/utils/url'

function PrivacyLink({ link }: { link: ConsentSettings['privacyLink'] }) {
  const localize = useLocalizeHref()
  if (!link) return null
  const href = isExternalUrl(link.url) ? link.url : localize(link.url)
  return (
    <a
      href={href}
      className="rounded-sm font-medium text-foreground underline decoration-foreground/30 underline-offset-4 hover:decoration-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      {...(link.newTab && { target: '_blank', rel: 'noopener noreferrer' })}
    >
      {link.text}
    </a>
  )
}

export function ConsentBanner() {
  const consent = useConsent()
  const { settings } = consent
  if (!consent.managed) return null
  return (
    <>
      {consent.bannerOpen && (
        <section
          aria-labelledby="consent-banner-title"
          aria-describedby="consent-banner-text"
          data-testid="consent-banner"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-foreground/10 bg-background/95 shadow-[0_-8px_30px_-12px_rgb(0_0_0/0.25)] backdrop-blur supports-[backdrop-filter]:bg-background/85"
        >
          <div className="mx-auto flex max-h-[45vh] max-w-6xl flex-col gap-4 overflow-y-auto px-5 py-4 md:flex-row md:items-center md:gap-8 md:py-5">
            <div className="min-w-0 flex-1 text-sm leading-relaxed text-muted-foreground">
              <h2 id="consent-banner-title" className="font-display text-lg font-semibold text-foreground">
                {settings.title}
              </h2>
              <p id="consent-banner-text" className="mt-1">
                <RichTextInline value={settings.text} />
                {settings.privacyLink && (
                  <>
                    {' '}
                    <PrivacyLink link={settings.privacyLink} />
                  </>
                )}
              </p>
            </div>
            <div className="grid shrink-0 grid-cols-2 gap-2 sm:flex sm:flex-wrap md:flex-nowrap">
              <Button variant="outline" className="col-span-2 sm:order-first" onClick={consent.openSettings}>
                {settings.customizeLabel}
              </Button>
              <Button onClick={consent.rejectAll}>{settings.rejectAllLabel}</Button>
              <Button onClick={consent.acceptAll}>{settings.acceptAllLabel}</Button>
            </div>
          </div>
        </section>
      )}
      <ConsentDialog />
    </>
  )
}

function ConsentDialog() {
  const consent = useConsent()
  const { settings } = consent
  const [draft, setDraft] = React.useState<ConsentChoices>(consent.choices)
  const opener = React.useRef<Element | null>(null)

  // A fresh draft each time it opens: what is in force now.
  React.useEffect(() => {
    if (consent.settingsOpen) {
      opener.current = document.activeElement
      setDraft(consent.choices)
    }
  }, [consent.settingsOpen]) // eslint-disable-line react-hooks/exhaustive-deps

  const restoreFocus = (event: Event) => {
    // The banner's "Customize" is gone once the visitor saved: focus the page instead.
    const target = opener.current
    if (target instanceof HTMLElement && target.isConnected) return
    event.preventDefault()
    const main = document.querySelector('main')
    if (main instanceof HTMLElement) {
      main.tabIndex = -1
      main.focus({ preventScroll: true })
    }
  }

  return (
    <Dialog open={consent.settingsOpen} onOpenChange={consent.setSettingsOpen}>
      <DialogContent
        data-testid="consent-dialog"
        className="max-h-[90dvh] w-[calc(100%-1.5rem)] overflow-y-auto rounded-2xl sm:max-w-xl"
        onCloseAutoFocus={restoreFocus}
      >
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">{settings.settingsTitle}</DialogTitle>
          <DialogDescription>
            <RichTextInline value={settings.text} />
            {settings.privacyLink && (
              <>
                {' '}
                <PrivacyLink link={settings.privacyLink} />
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        {consent.gpc && settings.gpcNotice && (
          <p role="note" className="rounded-xl bg-muted px-4 py-3 text-sm text-muted-foreground">
            {settings.gpcNotice}
          </p>
        )}

        <ul className="divide-y divide-border rounded-xl border border-border">
          <CategoryRow
            id="necessary"
            title={settings.categories.necessary.title}
            description={settings.categories.necessary.description}
            checked
            disabled
            status={settings.alwaysOnLabel}
          />
          {OPTIONAL_CATEGORIES.map((category) => (
            <CategoryRow
              key={category}
              id={category}
              title={settings.categories[category].title}
              description={settings.categories[category].description}
              checked={draft[category]}
              onChange={(on) => setDraft((current) => ({ ...current, [category]: on }))}
            />
          ))}
        </ul>

        <DialogFooter className="gap-2 sm:space-x-0">
          <Button variant="outline" onClick={() => consent.save(draft)}>
            {settings.saveLabel}
          </Button>
          <Button onClick={consent.rejectAll}>{settings.rejectAllLabel}</Button>
          <Button onClick={consent.acceptAll}>{settings.acceptAllLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function CategoryRow({
  id,
  title,
  description,
  checked,
  disabled,
  status,
  onChange,
}: {
  id: string
  title: string
  description: string
  checked: boolean
  disabled?: boolean
  status?: string
  onChange?: (on: boolean) => void
}) {
  const switchId = `consent-${id}`
  return (
    <li className="flex items-start gap-4 p-4">
      <div className="min-w-0 flex-1">
        <label htmlFor={switchId} className="font-semibold text-foreground">
          {title}
        </label>
        {description && (
          <p id={`${switchId}-description`} className="mt-1 text-sm leading-relaxed text-muted-foreground">
            {description}
          </p>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1 pt-0.5">
        <Switch
          id={switchId}
          checked={checked}
          disabled={disabled}
          onCheckedChange={onChange}
          aria-describedby={description ? `${switchId}-description` : undefined}
        />
        {status && <span className="text-xs text-muted-foreground">{status}</span>}
      </div>
    </li>
  )
}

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
