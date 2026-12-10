import type { ComponentProps } from 'react'
import type { FieldPath, FieldValues } from 'react-hook-form'

import { FormControl, FormDescription, FormField, FormItem, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

import { type BaseFieldProps, FieldLabel } from './field-label'

type NumberFieldProps<TFieldValues extends FieldValues, TName extends FieldPath<TFieldValues>> = Omit<
  ComponentProps<typeof Input>,
  'name' | 'type' | 'value' | 'defaultValue' | 'onChange'
> &
  BaseFieldProps<TFieldValues, TName>

/** Holds a number, or undefined while empty (so a required number fails validation). */
export function NumberField<TFieldValues extends FieldValues = FieldValues, TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>>({
  name,
  control,
  rules,
  shouldUnregister,
  disabled,
  hidden,
  label,
  description,
  className,
  ...props
}: NumberFieldProps<TFieldValues, TName>) {
  return (
    <FormField
      control={control}
      name={name}
      rules={rules}
      shouldUnregister={shouldUnregister}
      disabled={disabled}
      render={({ field }) => (
        <FormItem className={cn(hidden && 'hidden')}>
          <FieldLabel label={label} required={props.required} />
          <FormControl>
            <Input
              className={cn('bg-card aria-invalid:border-destructive h-11 w-full', className)}
              type="number"
              inputMode="decimal"
              {...props}
              {...field}
              value={typeof field.value === 'number' && !Number.isNaN(field.value) ? field.value : ''}
              onChange={(event) => field.onChange(event.target.value === '' ? undefined : event.target.valueAsNumber)}
            />
          </FormControl>
          {description && <FormDescription>{description}</FormDescription>}
          <FormMessage />
        </FormItem>
      )}
    />
  )
}
