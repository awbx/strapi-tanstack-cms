import type { ComponentProps } from 'react'
import type { FieldPath, FieldValues } from 'react-hook-form'

import { Checkbox } from '@/components/ui/checkbox'
import { FormControl, FormDescription, FormField, FormItem, FormMessage } from '@/components/ui/form'
import { cn } from '@/lib/utils'

import { type BaseFieldProps, FieldLabel } from './field-label'

type CheckboxFieldProps<TFieldValues extends FieldValues, TName extends FieldPath<TFieldValues>> = Omit<
  ComponentProps<typeof Checkbox>,
  'name' | 'checked' | 'defaultChecked' | 'onCheckedChange'
> &
  BaseFieldProps<TFieldValues, TName>

/** A boolean, e.g. accepting terms. */
export function CheckboxField<TFieldValues extends FieldValues = FieldValues, TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>>({
  name,
  control,
  rules,
  shouldUnregister,
  disabled,
  hidden,
  label,
  description,
  ...props
}: CheckboxFieldProps<TFieldValues, TName>) {
  return (
    <FormField
      control={control}
      name={name}
      rules={rules}
      shouldUnregister={shouldUnregister}
      disabled={disabled}
      render={({ field }) => (
        <FormItem className={cn('flex flex-row items-start gap-3', hidden && 'hidden')}>
          <FormControl>
            <Checkbox
              {...props}
              name={field.name}
              ref={field.ref}
              disabled={field.disabled}
              checked={Boolean(field.value)}
              onCheckedChange={(checked) => field.onChange(checked === true)}
              onBlur={field.onBlur}
            />
          </FormControl>
          <div className="space-y-1 leading-none">
            <FieldLabel label={label} required={props.required} />
            {description && <FormDescription>{description}</FormDescription>}
            <FormMessage />
          </div>
        </FormItem>
      )}
    />
  )
}
