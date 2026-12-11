// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { useForm, type UseFormReturn } from 'react-hook-form'
import { afterEach, describe, expect, it } from 'vitest'

import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from './form'

afterEach(cleanup)

type Values = { email: string }

function Field({ description, onForm }: { description?: string; onForm: (form: UseFormReturn<Values>) => void }) {
  const form = useForm<Values>({ defaultValues: { email: '' } })
  onForm(form)
  return (
    <Form {...form}>
      <FormField
        control={form.control}
        name="email"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Email</FormLabel>
            <FormControl>
              <input {...field} />
            </FormControl>
            {description && <FormDescription>{description}</FormDescription>}
            <FormMessage />
          </FormItem>
        )}
      />
    </Form>
  )
}

/** The texts of the elements aria-describedby points at; throws on an id that is not on the page. */
function descriptions(input: HTMLElement) {
  const ids = (input.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean)
  return ids.map((id) => {
    const target = document.getElementById(id)
    if (!target) throw new Error(`aria-describedby points at a missing id: ${id}`)
    return target.textContent
  })
}

describe('FormControl', () => {
  it('points aria-describedby only at what is on the page', async () => {
    let form!: UseFormReturn<Values>
    render(<Field onForm={(f) => (form = f)} />)
    const input = screen.getByRole('textbox', { name: 'Email' })
    expect(input.hasAttribute('aria-describedby')).toBe(false)
    expect(input.getAttribute('aria-invalid')).toBe('false')

    act(() => form.setError('email', { message: 'Enter an email address' }))
    expect(descriptions(input)).toEqual(['Enter an email address'])
    expect(input.getAttribute('aria-invalid')).toBe('true')
  })

  it('adds the description first, then the error', () => {
    let form!: UseFormReturn<Values>
    render(<Field description="We never share it." onForm={(f) => (form = f)} />)
    const input = screen.getByRole('textbox', { name: 'Email' })
    expect(descriptions(input)).toEqual(['We never share it.'])
    act(() => form.setError('email', { message: 'Enter an email address' }))
    expect(descriptions(input)).toEqual(['We never share it.', 'Enter an email address'])
  })
})
