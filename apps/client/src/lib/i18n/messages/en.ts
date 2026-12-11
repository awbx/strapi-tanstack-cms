/**
 * English UI strings: the source catalog. Every key here is a `t()` key, and
 * every other catalog has the same shape (catalogs.test.ts).
 *
 * - `{name}` is a placeholder (`t('key', { name })`).
 * - `{ one, other }` (CLDR plural categories) is chosen by `count`.
 * - Group keys by area; keep the wording plain, as the rest of the site.
 */
import type { MessageTree } from '../translate'

export const en = {
  common: {
    close: 'Close',
    loading: 'Loading…',
    saving: 'Saving…',
    sending: 'Sending…',
    edit: 'Edit',
    none: 'None',
    notGiven: 'Not given',
    previous: 'Previous',
    next: 'Next',
    all: 'All',
    optional: 'Optional',
    required: 'required',
    homePage: 'Go to the home page',
  },
  nav: {
    home: 'Home',
    main: 'Main navigation',
    mobile: 'Mobile navigation',
    openMenu: 'Open menu',
    menu: 'Menu',
    signIn: 'Sign in',
    account: 'Account',
    loadingPage: 'Loading page',
  },
  layout: {
    announcement: 'Announcement',
    siteHeader: 'Site header',
    siteFooter: 'Site footer',
  },
  footer: {
    newsletter: 'Newsletter',
    rights: '© {year} All rights reserved.',
  },
  banner: {
    announcements: 'Announcements',
    previous: 'Previous announcement',
    next: 'Next announcement',
    dismiss: 'Dismiss announcements',
  },
  preview: {
    mode: 'Preview mode',
    draft: 'draft version',
    published: 'published version',
    exit: 'Exit preview',
  },
  language: {
    label: 'Language',
    current: 'Language: {name}',
    fallback: {
      page: 'This page isn’t available in {language} yet. Showing the {fallback} version.',
      article: 'This article isn’t available in {language} yet. Showing the {fallback} version.',
      event: 'This event isn’t available in {language} yet. Showing the {fallback} version.',
    },
  },
} as const satisfies MessageTree
