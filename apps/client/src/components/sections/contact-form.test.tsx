// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ContactResult } from '@/lib/contact/result'
import { I18nProvider } from '@/lib/i18n/use-t'
import type { SectionOf } from '@/lib/strapi/types'

import { ContactForm } from './contact-form'

const section = {
  __component: 'sections.contact-form',
  id: 1,
  title: 'Send us a message',
  description: 'We answer within a day.',
  successMessage: 'Thanks, we will be in touch.',
  consentLabel: 'I agree that Acme keeps my message.',
  privacyLinkLabel: null,
  privacyPath: null,
  submitLabel: 'Send message',
} as unknown as SectionOf<'sections.contact-form'>

function setup(answer: ContactResult | (() => Promise<ContactResult>) = { ok: true }) {
  const submit = vi.fn(async (_input: { data: Record<string, unknown> }) => (typeof answer === 'function' ? answer() : answer))
  render(<ContactForm {...section} submit={submit} />)
  return { submit }
}

const field = (name: RegExp) => screen.getByRole('textbox', { name })

function fillValid() {
  fireEvent.change(field(/^Name/), { target: { value: '  Ada Lovelace  ' } })
  fireEvent.change(field(/^Email/), { target: { value: 'ada@example.com' } })
  fireEvent.change(field(/^Message/), { target: { value: 'Hello, I would like a demo.' } })
  fireEvent.click(screen.getByRole('checkbox', { name: /I agree/ }))
}

const send = () => fireEvent.click(screen.getByRole('button', { name: 'Send message' }))

afterEach(cleanup)

describe('ContactForm', () => {
  it('labels every field and shows the editor copy', () => {
    setup()
    expect(screen.getByRole('heading', { level: 2, name: 'Send us a message' })).toBeTruthy()
    expect(field(/^Name/)).toBeTruthy()
    expect(field(/^Email/)).toBeTruthy()
    expect(field(/^Company/)).toBeTruthy()
    expect(field(/^Subject/)).toBeTruthy()
    expect(field(/^Message/)).toBeTruthy()
    expect(screen.getByRole('checkbox', { name: /I agree that Acme keeps my message/ })).toBeTruthy()
  })

  it('validates with the shared rules before sending anything', async () => {
    const { submit } = setup()
    fireEvent.change(field(/^Email/), { target: { value: 'not-an-email' } })
    fireEvent.change(field(/^Message/), { target: { value: 'short' } })
    send()
    expect(await screen.findByText('Please enter your name')).toBeTruthy()
    expect(screen.getByText('Enter a valid email address, like name@example.com')).toBeTruthy()
    expect(screen.getByText('Your message needs at least 10 characters')).toBeTruthy()
    expect(screen.getByText('Please accept that we store your message to answer it')).toBeTruthy()
    expect(field(/^Name/).getAttribute('aria-invalid')).toBe('true')
    expect(submit).not.toHaveBeenCalled()
  })

  it('sends the trimmed fields, the honeypot and the fill time, then shows the success message with the focus', async () => {
    const { submit } = setup()
    fillValid()
    send()
    await waitFor(() => expect(submit).toHaveBeenCalledOnce())
    const { data } = submit.mock.calls[0]![0]
    expect(data).toMatchObject({
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      message: 'Hello, I would like a demo.',
      consent: true,
      website: '',
      pagePath: '/',
    })
    expect(typeof data.elapsedMs).toBe('number')

    const heading = await screen.findByRole('heading', { name: 'Message sent' })
    expect(screen.getByRole('status').textContent).toContain('Thanks, we will be in touch.')
    await waitFor(() => expect(document.activeElement).toBe(heading))
    expect(screen.queryByRole('button', { name: 'Send message' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Send another message' }))
    expect((field(/^Name/) as HTMLInputElement).value).toBe('')
  })

  it("puts Strapi's field errors on their fields and focuses the first", async () => {
    setup({
      ok: false,
      kind: 'validation',
      message: 'Please check the form.',
      fieldErrors: [{ path: ['email'], message: 'This address cannot receive email' }],
    })
    fillValid()
    send()
    expect(await screen.findByText('This address cannot receive email')).toBeTruthy()
    expect(field(/^Email/).getAttribute('aria-invalid')).toBe('true')
    await waitFor(() => expect(document.activeElement).toBe(field(/^Email/)))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows errors for fields it does not have (Turnstile) as an alert', async () => {
    setup({
      ok: false,
      kind: 'validation',
      message: 'Please check the form.',
      fieldErrors: [{ path: ['turnstileToken'], message: 'We could not verify that you are not a robot.' }],
    })
    fillValid()
    send()
    expect((await screen.findByRole('alert')).textContent).toBe('We could not verify that you are not a robot.')
  })

  it('says when to try again after too many messages, and keeps what was typed', async () => {
    setup({ ok: false, kind: 'rate-limited', retryAfter: 420, message: 'Too many messages, try again in 7 minutes.' })
    fillValid()
    send()
    expect((await screen.findByRole('alert')).textContent).toBe('Too many messages, try again in 7 minutes.')
    expect((field(/^Message/) as HTMLTextAreaElement).value).toBe('Hello, I would like a demo.')
  })

  it('falls back to a generic message when the server function fails', async () => {
    setup(() => Promise.reject(new Error('network')))
    fillValid()
    send()
    expect((await screen.findByRole('alert')).textContent).toMatch(/your message was not sent/)
  })

  it('speaks French on French pages: labels, validation and the rate limit', async () => {
    const submit = vi.fn(async (): Promise<ContactResult> => ({ ok: false, kind: 'rate-limited', retryAfter: 420, message: 'Too many messages, try again in 7 minutes.' }))
    render(
      <I18nProvider locale="fr">
        <ContactForm {...section} submitLabel={null} consentLabel={null} submit={submit} />
      </I18nProvider>,
    )
    const send = () => fireEvent.click(screen.getByRole('button', { name: 'Envoyer le message' }))
    send()
    expect(await screen.findByText('Indiquez votre nom')).toBeTruthy()
    expect(screen.getByText('Votre message doit compter au moins 10 caractères')).toBeTruthy()
    fireEvent.change(field(/^Nom/), { target: { value: 'Ada' } })
    fireEvent.change(field(/^E-mail/), { target: { value: 'ada@example.com' } })
    fireEvent.change(field(/^Message/), { target: { value: 'Bonjour, une démo ?' } })
    fireEvent.click(screen.getByRole('checkbox', { name: /J’accepte/ }))
    send()
    expect((await screen.findByRole('alert')).textContent).toBe('Trop de messages, réessayez dans 7 minutes.')
  })

  it('hides the honeypot from people, keyboards, screen readers and autofill', () => {
    const { container } = render(<ContactForm {...section} submit={vi.fn()} />)
    const honeypot = container.querySelector<HTMLInputElement>('input[name="website"]')!
    expect(honeypot.tabIndex).toBe(-1)
    expect(honeypot.getAttribute('autocomplete')).toBe('off')
    expect(honeypot.closest('[aria-hidden="true"]')).not.toBeNull()
    expect(screen.queryAllByRole('textbox', { name: /Leave this field empty/ })).toHaveLength(0)
  })
})
