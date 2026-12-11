import { expect, type Page } from '@playwright/test'

import { uniquePhone } from './data'
import { lastOtp } from './strapi'

/**
 * Signs in (signing up on first use) with a phone number from the sign-in
 * page the browser is on, through the UI, with the code read from Strapi's
 * dev route. Returns the number.
 */
export async function signInWithPhone(page: Page, phoneNumber = uniquePhone()) {
  // Until the page has hydrated a click on the tab does nothing: retry until it is selected.
  const tab = page.getByRole('tab', { name: 'Phone' })
  await expect(async () => {
    await tab.click()
    await expect(tab).toHaveAttribute('aria-selected', 'true', { timeout: 1_000 })
  }).toPass()
  await fillMoroccanPhone(page, phoneNumber)
  await page.getByRole('button', { name: 'Text me a code' }).click()
  await expect(page.getByText(`We texted a 6-digit code to ${phoneNumber}`)).toBeVisible()
  await page.locator('input[autocomplete="one-time-code"]').fill(await lastOtp(phoneNumber))
  await page.getByRole('button', { name: 'Sign in' }).click()
  return phoneNumber
}

/**
 * Types a Moroccan number (`+2126…`, see uniquePhone) into the phone input
 * the way a person would: Morocco from the country picker, then the national
 * number.
 */
export async function fillMoroccanPhone(page: Page, phoneNumber: string) {
  const country = page.getByRole('button', { name: /^Country:/ })
  await country.click()
  await page.getByRole('combobox').fill('Morocco')
  await page.getByRole('option', { name: /Morocco/ }).click()
  await expect(country).toHaveAccessibleName('Country: Morocco, +212')
  await page.getByRole('textbox', { name: 'Phone number', exact: true }).fill(`0${phoneNumber.replace(/^\+212/, '')}`)
}

/**
 * A new account is sent to complete its profile first (lib/auth/profile.ts);
 * "Skip for now" goes on to where it was going.
 */
export async function skipCompleteProfile(page: Page) {
  await expect(page).toHaveURL(/\/account\/complete-profile/)
  // Server-rendered: until the page hydrates the button does nothing, so retry.
  await expect(async () => {
    await page.getByRole('button', { name: 'Skip for now' }).click()
    await expect(page).not.toHaveURL(/\/account\/complete-profile/, { timeout: 1_000 })
  }).toPass()
}

/** The account page, signed in (skipping the profile prompt of a new account). */
export async function expectAccountPage(page: Page, shows: string) {
  const account = page.getByRole('heading', { name: 'Account', level: 1 })
  const prompt = page.getByRole('heading', { name: 'Complete your profile', level: 1 })
  await expect(account.or(prompt)).toBeVisible()
  if (await prompt.isVisible()) await skipCompleteProfile(page)
  await expect(page).toHaveURL(/\/account(\?|$)/)
  await expect(page.getByRole('heading', { name: 'Account', level: 1 })).toBeVisible()
  await expect(page.getByText(shows).first()).toBeVisible()
}

/**
 * Opens a magic link and confirms it: the landing page signs in (or adds the
 * address) only on a click, never on its own (login CSRF).
 */
export async function openMagicLink(page: Page, link: string, button = 'Sign in') {
  await page.goto(link)
  const confirm = page.getByRole('main').getByRole('button', { name: button, exact: true })
  await expect(confirm).toBeVisible()
  // Server-rendered: until the page hydrates the button does nothing, so retry.
  await expect(async () => {
    await confirm.click()
    await expect(page).not.toHaveURL(/\/auth\/magic-link/, { timeout: 1_000 })
  }).toPass()
}
