import { describe, expect, it } from 'vitest'

import { catalogChain, catalogLanguage, getTranslator, interpolate, selectPlural, translatorOf } from './translate'

describe('catalogLanguage', () => {
  it('takes the code, else its base language, else none', () => {
    expect(catalogLanguage('fr')).toBe('fr')
    expect(catalogLanguage('fr-CA')).toBe('fr')
    expect(catalogLanguage('en-GB')).toBe('en')
    expect(catalogLanguage('uk')).toBeNull()
    expect(catalogLanguage(undefined)).toBeNull()
  })
})

describe('catalogChain', () => {
  it('is the page language, the default locale, then English, without repeats', () => {
    expect(catalogChain('fr', 'en')).toEqual(['fr', 'en'])
    expect(catalogChain('en', 'fr')).toEqual(['en', 'fr'])
    // A Strapi locale without a catalog: the default locale's words.
    expect(catalogChain('uk', 'fr')).toEqual(['fr', 'en'])
    expect(catalogChain('uk', 'de')).toEqual(['en'])
  })
})

describe('t()', () => {
  it('reads a key in the page language', () => {
    expect(getTranslator('en')('nav.home')).toBe('Home')
    expect(getTranslator('fr', 'en')('nav.home')).toBe('Accueil')
    expect(getTranslator('fr-CA', 'en')('nav.home')).toBe('Accueil')
  })

  it('falls back to the default locale for a language without a catalog', () => {
    expect(getTranslator('uk', 'fr')('nav.home')).toBe('Accueil')
    expect(getTranslator('uk', 'en')('nav.home')).toBe('Home')
  })

  it('fills placeholders, numbers in the page language', () => {
    expect(getTranslator('en')('language.current', { name: 'English' })).toBe('Language: English')
    expect(getTranslator('fr', 'en')('footer.rights', { year: 2026 })).toBe('© 2 026 Tous droits réservés.'.replace('2 026', new Intl.NumberFormat('fr').format(2026)))
  })

  it('picks the plural form with Intl.PluralRules', () => {
    const en = getTranslator('en')
    const fr = getTranslator('fr', 'en')
    expect(en('search.results', { count: 1 })).toBe('1 result')
    expect(en('search.results', { count: 3 })).toBe('3 results')
    // French: 0 and 1 are "one".
    expect(fr('search.results', { count: 0 })).toBe('0 résultat')
    expect(fr('search.results', { count: 1 })).toBe('1 résultat')
    expect(fr('search.results', { count: 2 })).toBe('2 résultats')
  })

  it('is typed: unknown keys and missing placeholders do not compile', () => {
    const t = getTranslator('en')
    // @ts-expect-error not a key
    expect(t('nav.nope')).toBe('nav.nope')
    // @ts-expect-error `name` is required
    t('language.current')
    // @ts-expect-error `count` is required for a plural
    t('search.results', {})
  })

  it('formats dates in the page language, in UTC', () => {
    expect(getTranslator('en').date('2026-03-15T23:30:00Z')).toBe('Mar 15, 2026')
    expect(getTranslator('fr', 'en').date('2026-03-15T23:30:00Z', 'long')).toBe('15 mars 2026')
    expect(getTranslator('en').dateTime('2026-03-15T09:00:00Z')).toBe('March 15, 2026 at 9:00 AM UTC')
  })

  it('translates the schemas’ validation messages, numbers included', () => {
    const fr = getTranslator('fr', 'en')
    expect(fr.message('Passwords do not match')).toBe('Les mots de passe ne correspondent pas')
    expect(fr.message('At most 100 characters')).toBe('100 caractères au maximum')
    expect(fr.message('Something nobody listed')).toBe('Something nobody listed')
    expect(getTranslator('en').message('At most 100 characters')).toBe('At most 100 characters')
  })

  it('is kept per language pair', () => {
    expect(getTranslator('fr', 'en')).toBe(getTranslator('fr', 'en'))
    expect(translatorOf({ locale: 'fr', localeConfig: { defaultLocale: 'en' } })).toBe(getTranslator('fr', 'en'))
    expect(translatorOf(undefined).locale).toBe('en')
  })
})

describe('helpers', () => {
  it('interpolate leaves unknown placeholders', () => {
    expect(interpolate('Hi {name}, {other}', { name: 'Ada' }, 'en')).toBe('Hi Ada, {other}')
  })

  it('selectPlural falls back to other, and zero when given', () => {
    expect(selectPlural({ other: '{count} things' }, 1, 'en')).toBe('{count} things')
    expect(selectPlural({ zero: 'nothing', one: 'one', other: 'many' }, 0, 'en')).toBe('nothing')
  })
})
