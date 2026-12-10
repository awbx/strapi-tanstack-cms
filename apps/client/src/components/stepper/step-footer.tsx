import { SubmitButton } from '@/components/forms/fields/submit'
import { Button } from '@/components/ui/button'

export interface StepFooterLabels {
  back: string
  next: string
  skip: string
  saveAndReview: string
  loading: string
}

export const defaultStepFooterLabels: StepFooterLabels = {
  back: 'Back',
  next: 'Next',
  skip: 'Skip',
  saveAndReview: 'Save and review',
  loading: 'Loading…',
}

interface StepFooterProps {
  edit: boolean
  isFirst: boolean
  submitLabel?: string
  labels?: StepFooterLabels
  onBack: () => void
  onSkip?: () => void
}

export function StepFooter({ edit, isFirst, submitLabel, labels = defaultStepFooterLabels, onBack, onSkip }: StepFooterProps) {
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
