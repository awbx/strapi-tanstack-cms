import type { FieldPath, FieldValues, UseControllerProps } from 'react-hook-form'

import { FormLabel } from '@/components/ui/form'

/** What every field takes: the form's control, the field's name, label and help text. */
export type BaseFieldProps<TFieldValues extends FieldValues, TName extends FieldPath<TFieldValues>> = UseControllerProps<
  TFieldValues,
  TName,
  TFieldValues
> & {
  label?: string
  description?: string
}

export function FieldLabel({ label, required }: { label?: string; required?: boolean }) {
  if (!label) return null
  return (
    <FormLabel>
      {label}
      {required && (
        <span className="text-destructive" aria-hidden>
          {' '}
          *
        </span>
      )}
    </FormLabel>
  )
}
