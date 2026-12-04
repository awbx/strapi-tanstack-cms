import { LoaderCircle } from 'lucide-react'
import type { ComponentProps } from 'react'
import { useFormContext } from 'react-hook-form'

import { Button } from '@/components/ui/button'

type SubmitButtonProps = ComponentProps<typeof Button> & {
  label: string
  loadingText?: string
}

/** The form's submit button, disabled with a spinner while it submits. */
export function SubmitButton({ label, loadingText = 'Loading…', disabled, ...props }: SubmitButtonProps) {
  const { formState } = useFormContext()
  const submitting = formState.isSubmitting
  return (
    <Button type="submit" disabled={disabled || submitting} aria-busy={submitting} {...props}>
      {submitting ? (
        <>
          <LoaderCircle className="animate-spin" />
          {loadingText}
        </>
      ) : (
        label
      )}
    </Button>
  )
}
