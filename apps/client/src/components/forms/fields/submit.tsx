import { useHydrated } from '@tanstack/react-router'
import { LoaderCircle } from 'lucide-react'
import type { ComponentProps } from 'react'
import { useFormContext } from 'react-hook-form'

import { Button } from '@/components/ui/button'
import { useT } from '@/lib/i18n/use-t'

type SubmitButtonProps = ComponentProps<typeof Button> & {
  label: string
  loadingText?: string
}

/**
 * The form's submit button, disabled with a spinner while it submits. Also
 * disabled until the page is hydrated: a click before that would let the
 * browser post the form itself and reload the page, losing what was typed.
 */
export function SubmitButton({ label, loadingText, disabled, ...props }: SubmitButtonProps) {
  const t = useT()
  loadingText ??= t('forms.loading')
  const { formState } = useFormContext()
  const hydrated = useHydrated()
  const submitting = formState.isSubmitting
  return (
    <Button type="submit" disabled={disabled || submitting || !hydrated} aria-busy={submitting} {...props}>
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
