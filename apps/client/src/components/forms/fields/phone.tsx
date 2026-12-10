import { lazy, Suspense, useEffect, useState } from 'react'
import type { FieldPath, FieldValues } from 'react-hook-form'

import { FormControl, FormDescription, FormField, FormItem, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

import { type BaseFieldProps, FieldLabel } from './field-label'

/* Phone metadata and flags (~200 kB): loaded when a phone field first renders, in the browser. */
const PhoneInput = lazy(() => import('@/components/ui/phone-input'))

type PhoneFieldProps<TFieldValues extends FieldValues, TName extends FieldPath<TFieldValues>> = BaseFieldProps<TFieldValues, TName> & {
  required?: boolean
  placeholder?: string
  /** ISO 3166-1 alpha-2; default: the browser's region, else FR. */
  defaultCountry?: string
  hidden?: boolean
}

/**
 * A phone number in E.164 (`+33612345678`): a country picker (flags, dialling
 * codes, searchable) and a number that formats as you type. Until the
 * picker's code has loaded (and on the server) a plain tel input stands in,
 * bound to the same value.
 */
export function PhoneField<TFieldValues extends FieldValues = FieldValues, TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>>({
  name,
  control,
  rules,
  shouldUnregister,
  disabled,
  hidden,
  label,
  description,
  required,
  placeholder,
  defaultCountry,
}: PhoneFieldProps<TFieldValues, TName>) {
  // The browser's region decides the default country: only known after mount.
  const [country, setCountry] = useState<string | null>(null)
  useEffect(() => {
    if (defaultCountry) return setCountry(defaultCountry)
    void import('@/components/ui/phone-input').then(({ countryFromLocale }) =>
      setCountry(countryFromLocale(typeof navigator === 'undefined' ? [] : navigator.languages ?? [navigator.language])),
    )
  }, [defaultCountry])

  return (
    <FormField
      control={control}
      name={name}
      rules={rules}
      shouldUnregister={shouldUnregister}
      disabled={disabled}
      render={({ field, fieldState }) => {
        const fallback = (
          <Input
            type="tel"
            autoComplete="tel"
            className="bg-card h-11 w-full"
            placeholder={placeholder}
            {...field}
            value={field.value ?? ''}
          />
        )
        return (
          <FormItem className={cn(hidden && 'hidden')}>
            <FieldLabel label={label} required={required} />
            {country ? (
              <Suspense fallback={<FormControl>{fallback}</FormControl>}>
                <FormControl>
                  <PhoneInput
                    name={field.name}
                    ref={field.ref}
                    value={field.value ?? ''}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    disabled={field.disabled}
                    defaultCountry={country as never}
                    autoComplete="tel"
                    placeholder={placeholder}
                    aria-invalid={fieldState.invalid}
                  />
                </FormControl>
              </Suspense>
            ) : (
              <FormControl>{fallback}</FormControl>
            )}
            {description && <FormDescription>{description}</FormDescription>}
            <FormMessage />
          </FormItem>
        )
      }}
    />
  )
}
