import { describe, expect, it } from 'vitest'

import type { LocaleConfig } from './locales'
import { languageLinks } from './seo'

const config: LocaleConfig = {
  defaultLocale: 'en',
  locales: [
    { code: 'en', name: 'English (en)' },
    { code: 'fr', name: 'French (fr)' },
  ],
}
const origin = 'https://site.example'

describe('languageLinks', () => {
  const alternates = { en: '/articles/planning', fr: '/fr/articles/planifier' }

  it('has the canonical of the page’s language, an alternate per version and x-default', () => {
    expect(languageLinks(alternates, { locale: 'fr', config, origin })).toEqual([
      { rel: 'canonical', href: 'https://site.example/fr/articles/planifier' },
      { rel: 'alternate', hrefLang: 'en', href: 'https://site.example/articles/planning' },
      { rel: 'alternate', hrefLang: 'fr', href: 'https://site.example/fr/articles/planifier' },
      { rel: 'alternate', hrefLang: 'x-default', href: 'https://site.example/articles/planning' },
    ])
  })

  it("points a fallback page's canonical to the default locale's version", () => {
    expect(languageLinks({ en: '/articles/x' }, { locale: 'fr', config, origin })).toEqual([
      { rel: 'canonical', href: 'https://site.example/articles/x' },
    ])
  })

  it('has no alternates for a single version', () => {
    expect(languageLinks({ en: '/about' }, { locale: 'en', config, origin })).toEqual([{ rel: 'canonical', href: 'https://site.example/about' }])
  })
})
