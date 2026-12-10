// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { ConsentBanner } from '@/components/consent/consent-banner'
import { YouTubeEmbed } from '@/components/consent/youtube-embed'
import { ConsentGate, ConsentProvider, useConsent } from './context'
import { CONSENT_COOKIE, parseConsent, serializeConsent } from './cookie'
import { DEFAULT_CONSENT_SETTINGS } from './texts'

afterEach(() => {
  cleanup()
  for (const name of document.cookie.split(';').map((c) => c.trim().split('=')[0])) {
    if (name) document.cookie = `${name}=; Path=/; Max-Age=0`
  }
  Object.defineProperty(navigator, 'globalPrivacyControl', { value: undefined, configurable: true })
})

const storedCookie = () => {
  const pair = document.cookie.split('; ').find((c) => c.startsWith(`${CONSENT_COOKIE}=`))
  return parseConsent(pair?.slice(CONSENT_COOKIE.length + 1))
}

function Probe() {
  const { choices, decided } = useConsent()
  return <output data-testid="probe">{JSON.stringify({ ...choices, decided })}</output>
}

/** The request's cookie is the browser's too (the provider reads it again after hydration). */
const setBrowserCookie = (cookie: string | null) => {
  if (cookie) document.cookie = `${CONSENT_COOKIE}=${cookie}; Path=/`
}

function renderSite({ cookie = null as string | null, gpc = false, enabled = true, settings = DEFAULT_CONSENT_SETTINGS } = {}) {
  setBrowserCookie(cookie)
  return render(
    <ConsentProvider enabled={enabled} settings={settings} cookie={cookie} gpc={gpc} locale="en">
      <ConsentBanner />
      <ConsentGate category="marketing" fallback={<p>placeholder</p>}>
        <p>embedded</p>
      </ConsentGate>
      <Probe />
    </ConsentProvider>,
  )
}

const probe = () => JSON.parse(screen.getByTestId('probe').textContent!)

describe('the banner', () => {
  it('shows on a first visit, with Reject all as prominent as Accept all', () => {
    renderSite()
    const banner = screen.getByTestId('consent-banner')
    expect(banner.getAttribute('aria-labelledby')).toBe('consent-banner-title')
    const accept = screen.getByRole('button', { name: 'Accept all' })
    const reject = screen.getByRole('button', { name: 'Reject all' })
    expect(reject.className).toBe(accept.className)
    expect(screen.getByText('placeholder')).toBeTruthy()
  })

  it('Reject all stores the refusal and hides the banner', () => {
    renderSite()
    fireEvent.click(screen.getByRole('button', { name: 'Reject all' }))
    expect(screen.queryByTestId('consent-banner')).toBeNull()
    expect(storedCookie()?.choices).toEqual({ preferences: false, analytics: false, marketing: false })
    expect(probe()).toMatchObject({ analytics: false, decided: true })
  })

  it('Accept all opens the gates without a reload', () => {
    renderSite()
    fireEvent.click(screen.getByRole('button', { name: 'Accept all' }))
    expect(screen.getByText('embedded')).toBeTruthy()
    expect(storedCookie()).toMatchObject({ policyVersion: 1, choices: { preferences: true, analytics: true, marketing: true } })
  })

  it('is not shown for a current answer, and is shown again for a new policy version', () => {
    const cookie = serializeConsent({ policyVersion: 1, timestamp: Date.now(), choices: { preferences: false, analytics: true, marketing: false }, id: 'visitor-id-1' })
    renderSite({ cookie })
    expect(screen.queryByTestId('consent-banner')).toBeNull()
    expect(probe()).toMatchObject({ analytics: true, marketing: false })
    cleanup()

    renderSite({ cookie, settings: { ...DEFAULT_CONSENT_SETTINGS, policyVersion: 2 } })
    expect(screen.getByTestId('consent-banner')).toBeTruthy()
    expect(probe()).toMatchObject({ analytics: false, decided: false })
  })

  it('is not shown with GPC, which refuses analytics and marketing', () => {
    renderSite({ gpc: true })
    expect(screen.queryByTestId('consent-banner')).toBeNull()
    expect(probe()).toMatchObject({ analytics: false, marketing: false })
  })

  it('corrects a page rendered for another answer (a cached page) from the browser cookie', () => {
    setBrowserCookie(serializeConsent({ policyVersion: 1, timestamp: Date.now(), choices: { preferences: false, analytics: false, marketing: true }, id: 'visitor-id-3' }))
    render(
      <ConsentProvider enabled settings={DEFAULT_CONSENT_SETTINGS} cookie={null} gpc={false} locale="en">
        <ConsentBanner />
        <Probe />
      </ConsentProvider>,
    )
    expect(screen.queryByTestId('consent-banner')).toBeNull()
    expect(probe()).toMatchObject({ marketing: true })
  })

  it('reads navigator.globalPrivacyControl after hydration', () => {
    Object.defineProperty(navigator, 'globalPrivacyControl', { value: true, configurable: true })
    renderSite()
    expect(screen.queryByTestId('consent-banner')).toBeNull()
  })

  it('is not rendered when consent is off, and the gates are open', () => {
    renderSite({ enabled: false })
    expect(screen.queryByTestId('consent-banner')).toBeNull()
    expect(screen.getByText('embedded')).toBeTruthy()
    renderSite({ settings: { ...DEFAULT_CONSENT_SETTINGS, enabled: false } })
    expect(screen.queryAllByTestId('consent-banner')).toHaveLength(0)
  })
})

describe('the settings dialog', () => {
  it('saves per-category choices, and withdrawing deletes the preference cookie', async () => {
    document.cookie = 'cms_banner_dismissed=abc; Path=/'
    renderSite()
    fireEvent.click(screen.getByRole('button', { name: 'Customize' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog.textContent).toContain('Always on')
    const necessary = screen.getByRole('switch', { name: 'Strictly necessary' })
    expect(necessary.getAttribute('aria-checked')).toBe('true')
    expect(necessary.hasAttribute('disabled')).toBe(true)

    const analytics = screen.getByRole('switch', { name: 'Analytics' })
    expect(analytics.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(analytics)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save choices' }))
    })
    expect(storedCookie()?.choices).toEqual({ preferences: false, analytics: true, marketing: false })
    expect(document.cookie).not.toContain('cms_banner_dismissed')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByTestId('consent-banner')).toBeNull()
  })
})

describe('YouTube embeds', () => {
  const renderVideo = (cookie: string | null) => {
    setBrowserCookie(cookie)
    return render(
      <ConsentProvider enabled settings={DEFAULT_CONSENT_SETTINGS} cookie={cookie} gpc={false} locale="en">
        <YouTubeEmbed id="dQw4w9WgXcQ" title="Demo" />
      </ConsentProvider>,
    )
  }

  it('shows a placeholder until marketing consent; "Load video" loads that one', () => {
    const { container } = renderVideo(null)
    expect(container.querySelector('iframe')).toBeNull()
    expect(screen.getByTestId('video-placeholder')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Load video/ }))
    expect(container.querySelector('iframe')?.getAttribute('src')).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ')
  })

  it('embeds at once with marketing consent', () => {
    const cookie = serializeConsent({ policyVersion: 1, timestamp: Date.now(), choices: { preferences: false, analytics: false, marketing: true }, id: 'visitor-id-2' })
    const { container } = renderVideo(cookie)
    expect(container.querySelector('iframe')).not.toBeNull()
  })
})
