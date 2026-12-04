import type { ReactNode } from 'react'
import { type Control, type FieldValues, useWatch } from 'react-hook-form'

interface WhenProps<T extends FieldValues> {
  control: Control<T>
  if: (values: T) => boolean
  children: ReactNode
}

/**
 * Conditional fields within a step (`s.Condition` branches whole steps).
 * Fields it hides must stay optional in the step's schema and be enforced
 * with a `superRefine` on the same predicate, or a hidden field blocks submit.
 */
export function When<T extends FieldValues>({ control, if: predicate, children }: WhenProps<T>) {
  const values = useWatch({ control }) as T
  return predicate(values) ? children : null
}
