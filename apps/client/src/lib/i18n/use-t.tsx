/**
 * UI strings in components: `const t = useT()` then `t('nav.home')`,
 * `t.date(value)`. The root layout provides the page's translator (its
 * locale from the route, the same on the server and in the browser); outside
 * it (unit tests) the strings are English, or the `I18nProvider` a test
 * wraps them in.
 */
import { createContext, Fragment, useContext, type ReactNode } from 'react'

import { getTranslator, type MessageKey, type Translator } from './translate'

const I18nContext = createContext<Translator>(getTranslator('en', 'en'))

export function I18nProvider({ locale, defaultLocale = 'en', children }: { locale: string; defaultLocale?: string; children: ReactNode }) {
  return <I18nContext.Provider value={getTranslator(locale, defaultLocale)}>{children}</I18nContext.Provider>
}

export function useT(): Translator {
  return useContext(I18nContext)
}

/**
 * A message with elements in it: `{name}` placeholders replaced by nodes
 * (a `<strong>`, a link, a span with its own `lang`).
 *
 *   <Trans k="auth.magicLink.sent" values={{ email: <strong>{email}</strong> }} />
 */
export function Trans<K extends MessageKey>({ k, values }: { k: K; values: Record<string, ReactNode> }) {
  const t = useT()
  const nodes: ReactNode[] = []
  const params: Record<string, unknown> = {}
  // A number `count` picks the plural form and is formatted as usual.
  for (const [name, value] of Object.entries(values)) params[name] = name === 'count' && typeof value === 'number' ? value : `\u0000${name}\u0000`
  // The message with each placeholder as a marker, then split on the markers.
  const text = (t as unknown as (key: string, params: Record<string, unknown>) => string)(k, params)
  text.split('\u0000').forEach((part, index) => {
    // Odd parts are placeholder names.
    nodes.push(index % 2 === 1 ? <Fragment key={index}>{values[part]}</Fragment> : part)
  })
  return <>{nodes}</>
}

/** A message as an element, for components that cannot call the hook themselves (shadcn primitives). */
export function T({ k }: { k: MessageKey }) {
  const t = useT() as unknown as (key: MessageKey) => string
  return <>{t(k)}</>
}
