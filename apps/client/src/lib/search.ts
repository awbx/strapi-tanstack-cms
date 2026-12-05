/**
 * URL query state: nuqs parsers are the single definition. Components read and
 * write with `useQueryStates(parsers)`; routes use `searchValidator(parsers)`
 * as `validateSearch` so loaders (`loaderDeps`) and `<Link search>` see the
 * same typed values during SSR.
 */
import { createLoader, type inferParserType, type ParserMap } from 'nuqs'

/**
 * Lenient `validateSearch` from nuqs parsers: keys absent from the URL stay
 * absent (defaults are nuqs's job, and links need not repeat them); a value
 * that does not parse falls back to the parser's default instead of failing
 * the route.
 */
export function searchValidator<P extends ParserMap>(parsers: P) {
  const load = createLoader(parsers)
  return (search: Record<string, unknown>): Partial<inferParserType<P>> => {
    // The router has already JSON-parsed the query (`?page=2` → 2): back to strings for nuqs.
    const raw: Record<string, string> = {}
    for (const key of Object.keys(parsers)) {
      const value = search[key]
      if (value === undefined || value === null) continue
      raw[key] = typeof value === 'string' ? value : JSON.stringify(value)
    }
    const parsed = load(raw) as Record<string, unknown>
    const result: Record<string, unknown> = {}
    for (const key of Object.keys(raw)) {
      if (parsed[key] !== null) result[key] = parsed[key]
    }
    return result as Partial<inferParserType<P>>
  }
}
