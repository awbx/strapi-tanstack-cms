// @vitest-environment jsdom
import { phoneSendOtpSchema, type PhoneSendOtp } from '@cms/strapi-schemas/auth'
import { standardSchemaResolver } from '@hookform/resolvers/standard-schema'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { countryFromLocale } from '@/components/ui/phone-input'

import { SuperForm } from '../super-form'
import { useTypedForm } from '../use-typed-form'
import { PhoneField } from './phone'
import { SubmitButton } from './submit'

// cmdk scrolls the selected item into view; jsdom has no layout.
Element.prototype.scrollIntoView = () => undefined

function PhoneForm({ onSubmit, defaultCountry }: { onSubmit: (values: PhoneSendOtp) => void; defaultCountry?: string }) {
  const form = useTypedForm<PhoneSendOtp>({ defaultValues: { phoneNumber: '' }, resolver: standardSchemaResolver(phoneSendOtpSchema) })
  return (
    <SuperForm form={form} onSubmit={onSubmit}>
      <PhoneField control={form.control} name="phoneNumber" label="Phone number" defaultCountry={defaultCountry} required />
      <SubmitButton label="Send" />
    </SuperForm>
  )
}

afterEach(cleanup)

describe('PhoneField', () => {
  it('formats a national number as you type and submits E.164', async () => {
    const onSubmit = vi.fn()
    render(<PhoneForm onSubmit={onSubmit} defaultCountry="FR" />)
    const country = await screen.findByRole('button', { name: 'Country: France (+33)' })
    expect(country.getAttribute('aria-haspopup')).toBe('listbox')

    const input = screen.getByRole('textbox', { name: /Phone number/ }) as HTMLInputElement
    fireEvent.change(input, { target: { value: '0612345678' } })
    await waitFor(() => expect(input.value).toBe('06 12 34 56 78'))

    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ phoneNumber: '+33612345678' }, expect.anything()))
  })

  it('refuses a number that is not valid for the country', async () => {
    const onSubmit = vi.fn()
    render(<PhoneForm onSubmit={onSubmit} defaultCountry="FR" />)
    await screen.findByRole('button', { name: /^Country:/ })
    fireEvent.change(screen.getByRole('textbox', { name: /Phone number/ }), { target: { value: '0612' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByText(/This is not a valid phone number|full number with its country code/)).toBeTruthy()
    expect(screen.getByRole('textbox', { name: /Phone number/ }).getAttribute('aria-invalid')).toBe('true')
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('searches countries and switches the dialling code', async () => {
    const onSubmit = vi.fn()
    render(<PhoneForm onSubmit={onSubmit} defaultCountry="FR" />)
    fireEvent.click(await screen.findByRole('button', { name: /^Country:/ }))
    const search = await screen.findByRole('combobox')
    fireEvent.change(search, { target: { value: 'moro' } })
    const options = await screen.findAllByRole('option')
    expect(options[0]!.textContent).toContain('Morocco')
    fireEvent.click(options[0]!)
    expect(await screen.findByRole('button', { name: 'Country: Morocco (+212)' })).toBeTruthy()

    fireEvent.change(screen.getByRole('textbox', { name: /Phone number/ }), { target: { value: '0612345678' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ phoneNumber: '+212612345678' }, expect.anything()))
  })
})

describe('countryFromLocale', () => {
  it("uses the browser's region, else FR", () => {
    expect(countryFromLocale(['en-GB', 'fr-FR'])).toBe('GB')
    expect(countryFromLocale(['fr'])).toBe('FR')
    expect(countryFromLocale(['en', 'ar-MA'])).toBe('MA')
    expect(countryFromLocale([])).toBe('FR')
    expect(countryFromLocale(['en-XX'])).toBe('FR')
  })
})
