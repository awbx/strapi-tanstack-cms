import type { LucideIcon } from 'lucide-react'
import type { ComponentProps } from 'react'
import type { FieldPath, FieldValues } from 'react-hook-form'

import { FormControl, FormDescription, FormField, FormItem, FormMessage } from '@/components/ui/form'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'

import { type BaseFieldProps, FieldLabel } from './field-label'

export interface SelectOption {
  label: string
  value: string
  icon?: LucideIcon
  disabled?: boolean
}

type SelectFieldProps<TFieldValues extends FieldValues, TName extends FieldPath<TFieldValues>> = Omit<
  ComponentProps<typeof Select>,
  'name' | 'value' | 'defaultValue' | 'onValueChange'
> &
  BaseFieldProps<TFieldValues, TName> & {
    placeholder: string
    options: readonly SelectOption[]
    hidden?: boolean
    className?: string
  }

export function SelectField<TFieldValues extends FieldValues = FieldValues, TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>>({
  name,
  control,
  rules,
  shouldUnregister,
  disabled,
  hidden,
  label,
  description,
  placeholder,
  options,
  className,
  ...props
}: SelectFieldProps<TFieldValues, TName>) {
  return (
    <FormField
      control={control}
      name={name}
      rules={rules}
      shouldUnregister={shouldUnregister}
      disabled={disabled}
      render={({ field }) => {
        // Rendered here rather than mirrored from the open list by Radix, so the server render shows it too.
        const selected = options.find((option) => option.value === field.value)
        return (
          <FormItem className={cn(hidden && 'hidden')}>
            <FieldLabel label={label} required={props.required} />
            <Select {...props} name={field.name} disabled={field.disabled} value={field.value ?? ''} onValueChange={field.onChange}>
              <FormControl>
                <SelectTrigger className={cn('bg-card aria-invalid:border-destructive h-11 w-full', className)} onBlur={field.onBlur} ref={field.ref}>
                  <SelectValue placeholder={placeholder}>
                    {selected && (
                      <>
                        {selected.icon && <selected.icon className="mr-2 size-4" />}
                        {selected.label}
                      </>
                    )}
                  </SelectValue>
                </SelectTrigger>
              </FormControl>
              <SelectContent>
                {options.map((option) => (
                  <SelectItem key={option.value} value={option.value} disabled={option.disabled}>
                    {option.icon && <option.icon className="mr-2 size-4" />}
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {description && <FormDescription>{description}</FormDescription>}
            <FormMessage />
          </FormItem>
        )
      }}
    />
  )
}
