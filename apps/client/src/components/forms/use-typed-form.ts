import { useForm, type UseFormProps } from 'react-hook-form'

/**
 * react-hook-form typed by what the fields hold (I) and what the resolver
 * hands to onSubmit (O), e.g. a zod schema's input and output:
 *
 *   const form = useTypedForm<z.input<typeof schema>, z.output<typeof schema>>({
 *     defaultValues,
 *     resolver: standardSchemaResolver(schema),
 *   })
 */
export function useTypedForm<I extends object, O extends object = I>(props: UseFormProps<I, object, O>) {
  return useForm<I, object, O>(props)
}
