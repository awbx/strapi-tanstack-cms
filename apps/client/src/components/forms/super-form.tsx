import type { ComponentProps, ReactNode } from 'react'
import type { FieldValues, FormProviderProps, SubmitErrorHandler, UseFormReturn } from 'react-hook-form'

import { Form } from '@/components/ui/form'
import { useT } from '@/lib/i18n/use-t'

interface SuperFormProps<TFieldValues extends FieldValues, TContext, TTransformedValues extends FieldValues> {
  form: UseFormReturn<TFieldValues, TContext, TTransformedValues>
  children: ReactNode
  onSubmit: Parameters<FormProviderProps<TFieldValues, TContext, TTransformedValues>['handleSubmit']>[0]
  /** Field errors are shown next to the fields; this is for anything extra. */
  onError?: SubmitErrorHandler<TFieldValues>
  /** Runs before validation; returning false cancels the submit (a confirmation, say). */
  onBeforeSubmit?: () => Promise<boolean>
  formProps?: Omit<ComponentProps<'form'>, 'onSubmit'>
}

/**
 * The <form> of every form: react-hook-form context for the fields, submit
 * through the resolver, and the root error (`form.setError('root', …)`, e.g. a
 * Strapi error that is not about one field) above the fields.
 */
export function SuperForm<TFieldValues extends FieldValues, TContext, TTransformedValues extends FieldValues>({
  form,
  children,
  onSubmit,
  onBeforeSubmit,
  onError,
  formProps,
}: SuperFormProps<TFieldValues, TContext, TTransformedValues>) {
  const rootError = form.formState.errors.root
  const t = useT()
  return (
    <Form {...form}>
      <form
        noValidate
        {...formProps}
        method="post"
        onSubmit={(event) => {
          event.preventDefault()
          event.stopPropagation()
          void (async () => {
            if (onBeforeSubmit && !(await onBeforeSubmit())) return
            await form.handleSubmit(onSubmit, onError)(event)
          })().catch(console.error)
        }}
      >
        {rootError?.message ? (
          <p role="alert" className="text-destructive text-center text-sm">
            {t.message(rootError.message)}
          </p>
        ) : null}
        {children}
      </form>
    </Form>
  )
}
