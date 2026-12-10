import { REGEXP_ONLY_DIGITS } from 'input-otp'
import type { FieldPath, FieldValues } from 'react-hook-form'

import { type BaseFieldProps, FieldLabel } from '@/components/forms/fields/field-label'
import { FormControl, FormDescription, FormField, FormItem, FormMessage } from '@/components/ui/form'
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp'

/** A one-time code (6 digits by default), typed or pasted; autofills from SMS where the browser can. */
export function OtpField<TFieldValues extends FieldValues = FieldValues, TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>>({
  name,
  control,
  rules,
  disabled,
  label,
  description,
  length = 6,
}: BaseFieldProps<TFieldValues, TName> & { length?: number }) {
  return (
    <FormField
      control={control}
      name={name}
      rules={rules}
      disabled={disabled}
      render={({ field }) => (
        <FormItem>
          <FieldLabel label={label} />
          <FormControl>
            <InputOTP
              maxLength={length}
              pattern={REGEXP_ONLY_DIGITS}
              inputMode="numeric"
              autoComplete="one-time-code"
              {...field}
              value={field.value ?? ''}
            >
              <InputOTPGroup className="gap-2">
                {Array.from({ length }, (_, index) => (
                  <InputOTPSlot
                    key={index}
                    index={index}
                    className="bg-card font-display size-11 rounded-lg border text-xl font-medium first:rounded-lg last:rounded-lg sm:size-12"
                  />
                ))}
              </InputOTPGroup>
            </InputOTP>
          </FormControl>
          {description && <FormDescription>{description}</FormDescription>}
          <FormMessage />
        </FormItem>
      )}
    />
  )
}
