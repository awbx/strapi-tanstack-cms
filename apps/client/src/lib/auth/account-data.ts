import type { StrapiAuthError } from '@cms/strapi-client/auth'
import type { AccountExport, AccountReauthRequest } from '@cms/strapi-schemas/auth'

import { $api, fetchClient } from '@/lib/api'

/*
 * "Your data" on the account page (GDPR): the export of everything the site
 * holds about the user (`GET /auth/me/export`), and what deleting the account
 * asks first (`GET|POST /auth/me/reauth`). Through the typed client, so the
 * BFF proxy adds the session. The deletion itself is a server function
 * (deleteAccountFn): it ends the session and clears its cookies.
 */

/** Where a re-authentication for the deletion comes back to (magic link, provider). */
export const DELETE_ACCOUNT_CALLBACK = '/account?confirm=delete'

/** Where the browser lands once the account is gone. */
export const ACCOUNT_DELETED_PATH = '/auth/account-deleted'

export const accountDataQueries = {
  /** What `DELETE /auth/me` will ask: the password, or a recent sign-in. Always fresh. */
  reauth: () => $api.queryOptions('get', '/auth/me/reauth', {}, { staleTime: 0, gcTime: 0 }),
}

/** The download's file name: `my-data-2026-12-11.json`. */
export const exportFileName = (now = new Date()) => `my-data-${now.toISOString().slice(0, 10)}.json`

/** The export document (`GET /auth/me/export`). */
export async function fetchMyData(): Promise<AccountExport> {
  const { data, error } = await fetchClient.GET('/auth/me/export')
  if (error) throw error as StrapiAuthError
  return data as AccountExport
}

/** Saves `document` as a JSON file in the browser. */
export function saveJson(document: unknown, fileName: string) {
  const blob = new Blob([`${JSON.stringify(document, null, 2)}\n`], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = window.document.createElement('a')
  link.href = url
  link.download = fileName
  link.rel = 'noopener'
  window.document.body.append(link)
  link.click()
  link.remove()
  // After the click has handed the file to the browser.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Fetches the export and saves it. */
export async function downloadMyData() {
  const document = await fetchMyData()
  saveJson(document, exportFileName())
  return document
}

/** `POST /auth/me/reauth`: the password again; the session counts as just confirmed. */
export async function confirmPassword(body: AccountReauthRequest) {
  const { data, error } = await fetchClient.POST('/auth/me/reauth', { body })
  return error ? { data: null, error: error as StrapiAuthError } : { data: data!, error: null }
}
