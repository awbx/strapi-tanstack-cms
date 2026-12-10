/**
 * The localized pages: `/about` in the default locale, `/fr/about` in the
 * others. `{-$locale}` is an optional path param, so a page is one route for
 * every language and links keep the current language by default (the router
 * carries params over).
 *
 * A first segment is a language only when Strapi has that locale
 * (`params.parse` returns false otherwise, and the router tries the next
 * candidate: `/about` is the page "about", `/fr` the French home page).
 * `/xx/about` with an unknown `xx` matches no route: 404. The default
 * locale's own prefix (`/en/about`) matches and is redirected to the
 * unprefixed URL by the root route.
 */
import { createFileRoute } from '@tanstack/react-router'

import { isLocaleCode } from '@/lib/i18n/locales'

export const Route = createFileRoute('/{-$locale}')({
  params: {
    parse: ({ locale }): { locale?: string } | false => (locale === undefined || isLocaleCode(locale) ? { locale } : false),
    stringify: ({ locale }) => ({ locale }),
  },
})
