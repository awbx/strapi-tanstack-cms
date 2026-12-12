// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { NewsletterSignup } from '@/components/sections/newsletter-signup'
import { I18nProvider } from '@/lib/i18n/use-t'
import type { SectionOf } from '@/lib/strapi/types'

import { NewsletterForm, type NewsletterSubmit } from './newsletter-form'
import { ConfirmSubscription } from './confirm-subscription'
import { UnsubscribeConfirm } from './unsubscribe-confirm'

const locale = vi.hoisted(() => ({ current: 'en' }))
vi.mock('@/lib/i18n/queries', () => ({
  useLocale: () => ({ locale: locale.current, config: { defaultLocale: 'en', locales: [] } }),
}))
// No router in these tests: the status pages' home link is a plain anchor.
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
  useHydrated: () => true,
}))

function wrap(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <I18nProvider locale={locale.current}>{ui}</I18nProvider>
    </QueryClientProvider>,
  )
}

const email = () => screen.getByRole('textbox', { name: /Email address/ })
const subscribeButton = () => screen.getByRole('button', { name: 'Subscribe' })

afterEach(() => {
  cleanup()
  locale.current = 'en'
})

describe('NewsletterForm', () => {
  it('validates the address before sending anything', async () => {
    const submit = vi.fn<NewsletterSubmit>(async () => ({}))
    wrap(<NewsletterForm source="footer" submit={submit} />)
    fireEvent.change(email(), { target: { value: 'nope' } })
    fireEvent.click(subscribeButton())
    expect(await screen.findByText('Enter a valid email address, like name@example.com')).toBeTruthy()
    expect(submit).not.toHaveBeenCalled()
  })

  it('sends the address with its source, locale, consent and timing, then says check your inbox', async () => {
    const submit = vi.fn<NewsletterSubmit>(async () => ({}))
    wrap(<NewsletterForm source="footer" submit={submit} successText="Check your inbox!" />)
    fireEvent.change(email(), { target: { value: '  ada@example.com ' } })
    fireEvent.click(subscribeButton())
    const status = await screen.findByRole('status')
    expect(status.textContent).toContain('Check your inbox!')
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Check your inbox!'))
    expect(submit).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'ada@example.com', source: 'footer', locale: 'en', website: '', consentText: expect.any(String) }),
    )
    expect(typeof submit.mock.calls[0][0].elapsedMs).toBe('number')
  })

  it('shows Strapi errors: a rate limit as an alert, a field error on the field', async () => {
    const submit = vi
      .fn<NewsletterSubmit>()
      .mockRejectedValueOnce({ data: null, error: { status: 429, name: 'RateLimitError', message: 'Too many sign-ups. Please try again in 5 minutes.' } })
      .mockRejectedValueOnce({
        data: null,
        error: { status: 400, name: 'ValidationError', message: 'Please check the form', details: { errors: [{ path: ['email'], message: 'Server says no' }] } },
      })
    wrap(<NewsletterForm source="section" submit={submit} />)
    fireEvent.change(email(), { target: { value: 'ada@example.com' } })
    fireEvent.click(subscribeButton())
    expect((await screen.findByRole('alert')).textContent).toContain('Too many sign-ups')
    fireEvent.click(subscribeButton())
    expect(await screen.findByText('Server says no')).toBeTruthy()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('speaks French on French pages', () => {
    locale.current = 'fr'
    wrap(<NewsletterForm source="footer" submit={vi.fn()} />)
    expect(screen.getByRole('textbox', { name: /Adresse e-mail/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: "S'inscrire" })).toBeTruthy()
  })

  it('gives validation errors in French on French pages', async () => {
    locale.current = 'fr'
    const submit = vi.fn<NewsletterSubmit>()
    wrap(<NewsletterForm source="footer" submit={submit} />)
    fireEvent.change(screen.getByRole('textbox', { name: /Adresse e-mail/ }), { target: { value: 'nope' } })
    fireEvent.click(screen.getByRole('button', { name: "S'inscrire" }))
    expect(await screen.findByText('Saisissez une adresse e-mail valide, comme nom@exemple.com')).toBeTruthy()
    expect(submit).not.toHaveBeenCalled()
  })

  it('keeps the honeypot out of the accessibility tree', () => {
    wrap(<NewsletterForm source="footer" submit={vi.fn()} />)
    expect(screen.getAllByRole('textbox')).toHaveLength(1)
  })
})

describe('NewsletterSignup section', () => {
  const section = {
    __component: 'sections.newsletter-signup',
    id: 1,
    title: 'Notes from Acme',
    text: 'Once a month.',
    buttonLabel: 'Sign me up',
    successText: null,
  } as unknown as SectionOf<'sections.newsletter-signup'>

  it('renders the editor copy and a form labelled by the title', async () => {
    const submit = vi.fn<NewsletterSubmit>(async () => ({}))
    wrap(<NewsletterSignup {...section} submit={submit} />)
    expect(screen.getByRole('heading', { level: 2, name: 'Notes from Acme' })).toBeTruthy()
    expect(screen.getByText('Once a month.')).toBeTruthy()
    // The form loads on demand (lazy-newsletter-form.tsx).
    expect(await screen.findByRole('form', { name: 'Notes from Acme' })).toBeTruthy()
    fireEvent.change(email(), { target: { value: 'ada@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign me up' }))
    expect((await screen.findByRole('status')).textContent).toContain('check your inbox')
    expect(submit.mock.calls[0][0].source).toBe('section')
  })
})

describe('UnsubscribeConfirm', () => {
  it('opening the page changes nothing; the button unsubscribes', async () => {
    const unsubscribe = vi.fn(async () => ({}))
    const onDone = vi.fn()
    wrap(<UnsubscribeConfirm token="u.doc.signature-xyz" unsubscribe={unsubscribe} onDone={onDone} />)
    expect(screen.getByRole('heading', { level: 1, name: 'Unsubscribe from the newsletter?' })).toBeTruthy()
    expect(unsubscribe).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Unsubscribe' }))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(unsubscribe).toHaveBeenCalledWith('u.doc.signature-xyz')
  })

  it('a bad link says so', async () => {
    const unsubscribe = vi.fn(async () => {
      throw { data: null, error: { status: 400, name: 'ValidationError', message: 'This link is not valid', details: { reason: 'invalid' } } }
    })
    const onDone = vi.fn()
    wrap(<UnsubscribeConfirm token="u.doc.signature-xyz" unsubscribe={unsubscribe} onDone={onDone} />)
    fireEvent.click(screen.getByRole('button', { name: 'Unsubscribe' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/not valid any more/)
    expect(onDone).not.toHaveBeenCalled()
  })

  it('without a token there is no button', () => {
    wrap(<UnsubscribeConfirm unsubscribe={vi.fn()} onDone={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Unsubscribe' })).toBeNull()
    expect(screen.getByText('This page needs the link from one of our emails.')).toBeTruthy()
  })
})

describe('ConfirmSubscription', () => {
  it('opening the link confirms nothing; the button does', async () => {
    const confirm = vi.fn(async () => ({}))
    const onDone = vi.fn()
    wrap(<ConfirmSubscription token="c.doc.1.signature-xyz" confirm={confirm} onDone={onDone} onFailed={vi.fn()} />)
    expect(screen.getByRole('heading', { level: 1, name: 'Confirm your subscription' })).toBeTruthy()
    expect(confirm).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Confirm my subscription' }))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(confirm).toHaveBeenCalledWith('c.doc.1.signature-xyz')
  })

  it('a bad or expired link goes to the error page with its reason', async () => {
    const confirm = vi.fn(async () => {
      throw { data: null, error: { status: 400, name: 'ValidationError', message: 'This link has expired', details: { reason: 'expired' } } }
    })
    const onFailed = vi.fn()
    wrap(<ConfirmSubscription token="c.doc.1.signature-xyz" confirm={confirm} onDone={vi.fn()} onFailed={onFailed} />)
    fireEvent.click(screen.getByRole('button', { name: 'Confirm my subscription' }))
    await waitFor(() => expect(onFailed).toHaveBeenCalledWith('expired'))
  })

  it('without a token there is no button', () => {
    wrap(<ConfirmSubscription confirm={vi.fn()} onDone={vi.fn()} onFailed={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Confirm my subscription' })).toBeNull()
  })
})
