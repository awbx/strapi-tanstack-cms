// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { LINK_EMAIL_CALLBACK } from '@/lib/auth/features'

import { MagicLinkLanding } from './magic-link-landing'

const verify = vi.fn(async (_input: { token: string }) => ({ data: { user: {} }, error: null }))
const link = vi.fn(async (_input: { token: string }) => ({ data: { user: {} }, error: null }))
vi.mock('@/lib/auth/client', () => ({ authClient: { magicLink: { verify: (input: { token: string }) => verify(input), link: (input: { token: string }) => link(input) } } }))

const afterSignIn = vi.fn(async () => undefined)
vi.mock('@/lib/auth/use-after-sign-in', () => ({ useAfterSignIn: () => afterSignIn }))

// No router in a unit test: the error state's "back to sign-in" link is a plain anchor.
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  Link: ({ children }: { children: React.ReactNode }) => <a href="/auth/sign-in">{children}</a>,
}))

const TOKEN = 't'.repeat(43)

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('magic link landing page', () => {
  it('signs in only on an explicit click (login CSRF: a crafted link opened in the victim browser does nothing)', async () => {
    render(<MagicLinkLanding token={TOKEN} />)
    const button = await screen.findByRole('button', { name: 'Sign in' })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(verify).not.toHaveBeenCalled()

    fireEvent.click(button)
    await waitFor(() => expect(verify).toHaveBeenCalledExactlyOnceWith({ token: TOKEN }))
    await waitFor(() => expect(afterSignIn).toHaveBeenCalledOnce())
    expect(link).not.toHaveBeenCalled()
  })

  it('asks "Add <email> to your account?" before linking', async () => {
    render(<MagicLinkLanding token={TOKEN} callbackURL={LINK_EMAIL_CALLBACK} email="new@example.com" />)
    expect(await screen.findByText('Add new@example.com to your account?')).toBeTruthy()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(link).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Add email' }))
    await waitFor(() => expect(link).toHaveBeenCalledExactlyOnceWith({ token: TOKEN }))
    expect(verify).not.toHaveBeenCalled()
  })

  it('a click is used once (the token is single use)', async () => {
    render(<MagicLinkLanding token={TOKEN} />)
    const button = await screen.findByRole('button', { name: 'Sign in' })
    fireEvent.click(button)
    fireEvent.click(button)
    await waitFor(() => expect(afterSignIn).toHaveBeenCalled())
    expect(verify).toHaveBeenCalledOnce()
  })

  it('without a token: the link is incomplete, nothing to confirm', () => {
    render(<MagicLinkLanding />)
    expect(screen.getByText('This link is incomplete. Ask for a new one.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull()
  })
})
