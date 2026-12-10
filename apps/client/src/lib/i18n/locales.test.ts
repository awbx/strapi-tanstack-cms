import { afterEach, describe, expect, it } from 'vitest'

import {
  documentAlternates,
  FALLBACK_LOCALE_CONFIG,
  getLocaleConfig,
  isLocaleCode,
  isUnlocalizedPath,
  languageName,
  localeParam,
  localizeHref,
  parseStrapiLocales,
  pathAlternates,
  resolveLocale,
  setLocaleConfig,
  switchLocaleHref,
  switchTarget,
  type LocaleConfig,
} from './locales'

const config: LocaleConfig = {
  defaultLocale: 'en',
  locales: [
    { code: 'en', name: 'English (en)' },
    { code: 'fr', name: 'French (fr)' },
    { code: 'pt-BR', name: 'Portuguese (Brazil) (pt-BR)' },
  ],
}

afterEach(() => setLocaleConfig(FALLBACK_LOCALE_CONFIG))

describe('parseStrapiLocales', () => {
  it("reads codes, names and the default from Strapi's list, default first", () => {
    expect(
      parseStrapiLocales([
        { id: 2, code: 'fr', name: 'French (fr)', isDefault: false },
        { id: 1, code: 'en', name: 'English (en)', isDefault: true },
      ]),
    ).toEqual({
      defaultLocale: 'en',
      locales: [
        { code: 'en', name: 'English (en)' },
        { code: 'fr', name: 'French (fr)' },
      ],
    })
  })

  it('leaves out malformed entries and duplicates; the first is the default when none is marked', () => {
    expect(parseStrapiLocales([{ code: 'de' }, { code: '../x' }, { code: 'de' }, null, { name: 'x' }])).toEqual({
      defaultLocale: 'de',
      locales: [{ code: 'de', name: 'de' }],
    })
  })

  it('is null for anything else', () => {
    expect(parseStrapiLocales({ data: null, error: { status: 403 } })).toBeNull()
    expect(parseStrapiLocales([])).toBeNull()
  })
})

describe('the router list', () => {
  it('starts with the one-language fallback and takes non-empty configs only', () => {
    expect(getLocaleConfig()).toBe(FALLBACK_LOCALE_CONFIG)
    setLocaleConfig(config)
    expect(isLocaleCode('fr')).toBe(true)
    setLocaleConfig({ defaultLocale: 'x', locales: [] })
    setLocaleConfig(null)
    expect(getLocaleConfig()).toBe(config)
  })

  it('knows exact codes only', () => {
    expect(isLocaleCode('fr', config)).toBe(true)
    expect(isLocaleCode('pt-BR', config)).toBe(true)
    expect(isLocaleCode('FR', config)).toBe(false)
    expect(isLocaleCode('de', config)).toBe(false)
    expect(isLocaleCode('about', config)).toBe(false)
    expect(isLocaleCode(undefined, config)).toBe(false)
  })
})

describe('resolveLocale', () => {
  it('reads the language prefix, else the default', () => {
    expect(resolveLocale('/fr/about', config)).toEqual({ locale: 'fr', prefix: 'fr', path: '/about' })
    expect(resolveLocale('/fr', config)).toEqual({ locale: 'fr', prefix: 'fr', path: '/' })
    expect(resolveLocale('/pt-BR/articles/x', config)).toEqual({ locale: 'pt-BR', prefix: 'pt-BR', path: '/articles/x' })
    expect(resolveLocale('/about', config)).toEqual({ locale: 'en', prefix: null, path: '/about' })
    expect(resolveLocale('/', config)).toEqual({ locale: 'en', prefix: null, path: '/' })
  })

  it("reports the default locale's own prefix (redirected to the bare URL)", () => {
    expect(resolveLocale('/en/about', config)).toEqual({ locale: 'en', prefix: 'en', path: '/about' })
  })

  it('treats an unknown prefix as a path (the router 404s it)', () => {
    expect(resolveLocale('/de/about', config)).toEqual({ locale: 'en', prefix: null, path: '/de/about' })
    expect(resolveLocale('/french/about', config).prefix).toBeNull()
  })
})

describe('localizeHref', () => {
  it('prefixes site paths in another language than the default, query and hash kept', () => {
    expect(localizeHref('/about', 'fr', config)).toBe('/fr/about')
    expect(localizeHref('/', 'fr', config)).toBe('/fr')
    expect(localizeHref('/articles?page=2#top', 'fr', config)).toBe('/fr/articles?page=2#top')
    expect(localizeHref('/?x=1', 'fr', config)).toBe('/fr?x=1')
    expect(localizeHref('/articles/x', 'pt-BR', config)).toBe('/pt-BR/articles/x')
  })

  it('leaves the default locale, external, relative and protocol-relative URLs alone', () => {
    expect(localizeHref('/about', 'en', config)).toBe('/about')
    expect(localizeHref('https://example.com/about', 'fr', config)).toBe('https://example.com/about')
    expect(localizeHref('//example.com/about', 'fr', config)).toBe('//example.com/about')
    expect(localizeHref('mailto:a@b.c', 'fr', config)).toBe('mailto:a@b.c')
    expect(localizeHref('#section', 'fr', config)).toBe('#section')
    expect(localizeHref('about', 'fr', config)).toBe('about')
  })

  it('never prefixes the API, auth, account and media paths', () => {
    for (const path of ['/api/strapi/x', '/auth/sign-in', '/auth', '/account', '/account/complete-profile', '/uploads/a.png', '/app-config']) {
      expect(localizeHref(path, 'fr', config)).toBe(path)
    }
    // A page whose slug only starts like one of them is a page.
    expect(isUnlocalizedPath('/authors')).toBe(false)
    expect(localizeHref('/authors', 'fr', config)).toBe('/fr/authors')
  })

  it('does not prefix twice, nor an unknown language', () => {
    expect(localizeHref('/fr/about', 'fr', config)).toBe('/fr/about')
    expect(localizeHref('/en/about', 'fr', config)).toBe('/en/about')
    expect(localizeHref('/about', 'de', config)).toBe('/about')
  })
})

describe('switchLocaleHref', () => {
  it('is the same path and query in another language', () => {
    expect(switchLocaleHref('/fr/articles?category=news', 'en', config)).toBe('/articles?category=news')
    expect(switchLocaleHref('/articles?category=news', 'fr', config)).toBe('/fr/articles?category=news')
    expect(switchLocaleHref('/fr', 'pt-BR', config)).toBe('/pt-BR')
    expect(switchLocaleHref('/', 'fr', config)).toBe('/fr')
  })

  it('has no param for the default locale', () => {
    expect(localeParam('en', config)).toBeUndefined()
    expect(localeParam('fr', config)).toBe('fr')
  })
})

describe('documentAlternates', () => {
  const article = (slug: string) => `/articles/${slug}`

  it("builds each version's URL from its own slug", () => {
    expect(
      documentAlternates(
        {
          locale: 'fr',
          slug: 'planifier',
          localizations: [
            { locale: 'en', slug: 'planning' },
            { locale: 'pt-BR', slug: 'planejar' },
          ],
        },
        article,
        config,
      ),
    ).toEqual({ fr: '/fr/articles/planifier', en: '/articles/planning', 'pt-BR': '/pt-BR/articles/planejar' })
  })

  it('leaves out languages the site does not have and versions without a slug', () => {
    expect(
      documentAlternates(
        { locale: 'en', slug: 'a', localizations: [{ locale: 'de', slug: 'b' }, { locale: 'fr', slug: null }] },
        article,
        config,
      ),
    ).toEqual({ en: '/articles/a' })
  })

  it('handles the home page (empty slug)', () => {
    expect(
      documentAlternates({ locale: 'en', slug: '', localizations: [{ locale: 'fr', slug: '' }] }, (s) => (s ? `/${s}` : '/'), config),
    ).toEqual({ en: '/', fr: '/fr' })
  })

  it('lists a shared path in every language', () => {
    expect(pathAlternates('/articles', config)).toEqual({ en: '/articles', fr: '/fr/articles', 'pt-BR': '/pt-BR/articles' })
  })
})

describe('switchTarget', () => {
  const alternates = { en: '/articles/planning', fr: '/fr/articles/planifier' }

  it("goes to the document's version in the chosen language", () => {
    expect(switchTarget('fr', { href: '/articles/planning', alternates }, config)).toBe('/fr/articles/planifier')
    expect(switchTarget('en', { href: '/fr/articles/planifier', alternates }, config)).toBe('/articles/planning')
  })

  it("goes to that language's home when the document has no version in it", () => {
    expect(switchTarget('pt-BR', { href: '/articles/planning', alternates }, config)).toBe('/pt-BR')
    expect(switchTarget('en', { href: '/fr/articles/x', alternates: { fr: '/fr/articles/x' } }, config)).toBe('/')
  })

  it('keeps the path and query of pages without versions (lists)', () => {
    expect(switchTarget('fr', { href: '/events?page=2' }, config)).toBe('/fr/events?page=2')
  })
})

describe('languageName', () => {
  it("names a language in itself, capitalized, else Strapi's name", () => {
    expect(languageName('fr', config)).toBe('Français')
    expect(languageName('en', config)).toBe('English')
    expect(languageName('uk', config)).toBe('Українська')
    expect(languageName('zz-invalid-tag-!!', { ...config, locales: [{ code: 'zz-invalid-tag-!!', name: 'Custom' }] })).toBe('Custom')
  })
})
