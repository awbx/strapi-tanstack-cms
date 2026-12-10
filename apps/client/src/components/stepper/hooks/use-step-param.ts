import { type ParserMap, parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs'

/**
 * The stepper's place in the URL: `?step=<id>&at=<token>`.
 *
 * `step` is the readable label (and a deep link a page may honour); `at` is an
 * opaque position token. A step id cannot address a position on its own: loop
 * iterations share one id and an id carries none of the values a position
 * implies, so each history entry gets a token and the page keeps the matching
 * State snapshot (use-step-history).
 *
 * `keep`: the page's own URL state on the same page (a draft id, say). The
 * router adapter rewrites only the keys a hook declares, so a second
 * `useQueryStates` next to this one would lose its keys on every step: declare
 * them here and set them through the returned setter instead.
 */
const NO_KEYS = {}

export function useStepLocation<TId extends string>(stepIds: readonly TId[], keep: ParserMap = NO_KEYS) {
  return useQueryStates(
    {
      ...keep,
      step: parseAsStringLiteral(stepIds),
      at: parseAsString,
    },
    { history: 'push', scroll: false },
  )
}
