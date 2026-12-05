import { parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs'

/**
 * The stepper's place in the URL: `?step=<id>&at=<token>`.
 *
 * `step` is the readable label (and a deep link a page may honour); `at` is an
 * opaque position token. A step id cannot address a position on its own: loop
 * iterations share one id and an id carries none of the values a position
 * implies, so each history entry gets a token and the page keeps the matching
 * State snapshot (use-step-history).
 */
export function useStepLocation<TId extends string>(stepIds: readonly TId[]) {
  return useQueryStates(
    {
      step: parseAsStringLiteral(stepIds),
      at: parseAsString,
    },
    { history: 'push', scroll: false },
  )
}
