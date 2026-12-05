import { expect, type Page } from '@playwright/test'

import { uniquePhone } from './data'
import { lastOtp } from './strapi'

/**
 * Signs in (signing up on first use) with a phone number from the sign-in
 * page the browser is on, through the UI, with the code read from Strapi's
 * dev route. Returns the number.
 */
export async function signInWithPhone(page: Page, phoneNumber = uniquePhone()) {
  await page.getByRole('tab', { name: 'Phone' }).click()
  await page.getByRole('textbox', { name: 'Phone number', exact: true }).fill(phoneNumber)
  await page.getByRole('button', { name: 'Text me a code' }).click()
  await expect(page.getByText(`We texted a 6-digit code to ${phoneNumber}`)).toBeVisible()
  await page.locator('input[autocomplete="one-time-code"]').fill(await lastOtp(phoneNumber))
  await page.getByRole('button', { name: 'Sign in' }).click()
  return phoneNumber
}

/** The account page, signed in. */
export async function expectAccountPage(page: Page, shows: string) {
  await expect(page).toHaveURL(/\/account(\?|$)/)
  await expect(page.getByRole('heading', { name: 'Account', level: 1 })).toBeVisible()
  await expect(page.getByText(shows).first()).toBeVisible()
}
