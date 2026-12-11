import { SubmitButton } from '@/components/forms/fields/submit'
import { Button } from '@/components/ui/button'
import { useT } from '@/lib/i18n/use-t'
import type { Translator } from '@/lib/i18n/translate'

export interface StepFooterLabels {
  back: string
  next: string
  skip: string
  saveAndReview: string
  loading: string
}

/** The footer's words in `t`'s language. */
export function stepFooterLabels(t: Translator): StepFooterLabels {
  return {
    back: t('stepper.back'),
    next: t('stepper.next'),
    skip: t('stepper.skip'),
    saveAndReview: t('stepper.saveAndReview'),
    loading: t('stepper.loading'),
  }
}

interface StepFooterProps {
  edit: boolean
  isFirst: boolean
  submitLabel?: string
  labels?: StepFooterLabels
  onBack: () => void
  onSkip?: () => void
}

export function StepFooter({ edit, isFirst, submitLabel, labels: given, onBack, onSkip }: StepFooterProps) {
  const t = useT()
  const labels = given ?? stepFooterLabels(t)
  const label = edit ? labels.saveAndReview : (submitLabel ?? labels.next)
  return (
    <div className="flex w-full flex-wrap items-center justify-between gap-3">
      <Button type="button" variant="outline" disabled={isFirst} onClick={onBack}>
        {labels.back}
      </Button>
      <div className="ml-auto flex items-center gap-2">
        {onSkip && (
          <Button type="button" variant="ghost" onClick={onSkip}>
            {labels.skip}
          </Button>
        )}
        <SubmitButton className="sm:min-w-32" label={label} loadingText={labels.loading} />
      </div>
    </div>
  )
}
