/*
 * Phone number input with a country picker, modelled on ReUI's Phone Input
 * (https://reui.io/components/phone-input): the same props (value in E.164,
 * `onChange(value)`, `defaultCountry`, `variant`, `aria-invalid`,
 * `popupClassName`, `scrollAreaClassName`). ReUI's registry item is built on
 * Base UI's Combobox and imports from its own site, so it does not install
 * into this Radix-based project; this one uses the project's Popover and
 * Command (cmdk) instead.
 *
 * react-phone-number-input formats as you type and hands back E.164
 * (`+33612345678`), or '' when empty. It carries libphonenumber metadata and
 * every flag: import this module lazily (forms/fields/phone.tsx does).
 */
import { Check, ChevronsUpDown, Globe } from 'lucide-react'
import { createContext, forwardRef, useContext, useMemo, useState } from 'react'
import * as BasePhoneInput from 'react-phone-number-input'
import flags from 'react-phone-number-input/flags'
import en from 'react-phone-number-input/locale/en.json'

import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { useT } from '@/lib/i18n/use-t'
import { intlLocale } from '@/lib/i18n/translate'

export type PhoneInputSize = 'sm' | 'default' | 'lg'
export type PhoneValue = BasePhoneInput.Value | ''
export type { Country } from 'react-phone-number-input'

const HEIGHT: Record<PhoneInputSize, string> = { sm: 'h-9', default: 'h-11', lg: 'h-12' }

const PhoneInputContext = createContext<{
  variant: PhoneInputSize
  invalid: boolean
  popupClassName?: string
  scrollAreaClassName?: string
}>({ variant: 'default', invalid: false })

export type PhoneInputProps = Omit<React.ComponentProps<'input'>, 'onChange' | 'value' | 'ref' | 'size'> &
  Omit<BasePhoneInput.Props<typeof BasePhoneInput.default>, 'onChange' | 'value' | 'variant'> & {
    value?: string
    onChange?: (value: PhoneValue) => void
    /** Height, like the other inputs (`default` is the forms' h-11). */
    variant?: PhoneInputSize
    popupClassName?: string
    scrollAreaClassName?: string
  }

/** Country names in the page's language (Intl), English where the runtime has none. */
function useCountryLabels(): Record<string, string> {
  const { locale } = useT()
  return useMemo(() => {
    let names: Intl.DisplayNames | undefined
    try {
      names = new Intl.DisplayNames([intlLocale(locale)], { type: 'region' })
    } catch {
      return en
    }
    const labels: Record<string, string> = { ...en }
    for (const code of Object.keys(en)) {
      if (!/^[A-Z]{2}$/.test(code) || code === 'ZZ') continue
      try {
        const name = names.of(code)
        if (name && name !== code) labels[code] = name
      } catch {
        // Not a region Intl knows: the library's English name.
      }
    }
    return labels
  }, [locale])
}

/**
 * The browser's region (`fr-FR` -> `FR`), if the library knows it; else
 * `fallback`. Call it in the browser only.
 */
export function countryFromLocale(languages: readonly string[] | undefined, fallback: BasePhoneInput.Country = 'FR') {
  for (const language of languages ?? []) {
    const region = language.split('-')[1]?.toUpperCase()
    if (region && BasePhoneInput.isSupportedCountry(region)) return region as BasePhoneInput.Country
  }
  return fallback
}

export const PhoneInput = forwardRef<HTMLInputElement, PhoneInputProps>(function PhoneInput(
  { className, variant = 'default', popupClassName, scrollAreaClassName, onChange, value, ...props },
  ref,
) {
  const invalid = props['aria-invalid'] === true || props['aria-invalid'] === 'true'
  const labels = useCountryLabels()
  return (
    <PhoneInputContext.Provider value={{ variant, invalid, popupClassName, scrollAreaClassName }}>
      <BasePhoneInput.default
        ref={ref as never}
        className={cn('flex w-full', className)}
        labels={labels}
        flagComponent={FlagComponent}
        countrySelectComponent={CountrySelect}
        inputComponent={InputComponent}
        smartCaret={false}
        addInternationalOption={false}
        value={(value || undefined) as BasePhoneInput.Value | undefined}
        onChange={(next) => onChange?.((next || '') as PhoneValue)}
        {...props}
      />
    </PhoneInputContext.Provider>
  )
})

const InputComponent = forwardRef<HTMLInputElement, React.ComponentProps<typeof Input>>(function InputComponent(
  { className, ...props },
  ref,
) {
  const { variant } = useContext(PhoneInputContext)
  return (
    <Input
      ref={ref}
      type="tel"
      className={cn('min-w-0 flex-1 rounded-s-none focus-visible:z-10', HEIGHT[variant], className)}
      {...props}
    />
  )
})

interface CountryEntry {
  label: string
  value: BasePhoneInput.Country | undefined
}

interface CountrySelectProps {
  disabled?: boolean
  readOnly?: boolean
  value?: BasePhoneInput.Country
  options: CountryEntry[]
  onChange: (country: BasePhoneInput.Country | undefined) => void
}

function CountrySelect({ disabled, readOnly, value: selected, options, onChange }: CountrySelectProps) {
  const { variant, invalid, popupClassName, scrollAreaClassName } = useContext(PhoneInputContext)
  const [open, setOpen] = useState(false)
  const countries = useMemo(
    () => options.flatMap((option) => (option.value ? [{ value: option.value, label: option.label }] : [])),
    [options],
  )
  const t = useT()
  const labels = useCountryLabels()
  // "France, +33": the visible "+33" is a word of the name (WCAG 2.5.3; in parentheses it is not, for axe).
  const selectedLabel = selected ? `${labels[selected] ?? selected}, +${BasePhoneInput.getCountryCallingCode(selected)}` : t('forms.noCountrySelected')

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          disabled={disabled || readOnly}
          aria-label={t('forms.countryValue', { country: selectedLabel })}
          aria-haspopup="listbox"
          aria-expanded={open}
          className={cn(
            'bg-card hover:bg-accent/50 focus-visible:z-10 flex shrink-0 gap-1.5 rounded-s-lg rounded-e-none border-e-0 px-3 shadow-xs',
            HEIGHT[variant],
            invalid && 'border-destructive',
          )}
        >
          <FlagComponent country={selected as BasePhoneInput.Country} countryName={selected ?? ''} />
          <span aria-hidden className="text-muted-foreground text-sm tabular-nums">
            {selected ? `+${BasePhoneInput.getCountryCallingCode(selected)}` : ''}
          </span>
          <ChevronsUpDown aria-hidden className="text-muted-foreground size-3.5 opacity-70" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className={cn('w-[min(20rem,calc(100vw-2rem))] p-0', popupClassName)}>
        <Command
          // Items' `value` is "<name> <ISO code> <dialling code>": names that start with the search first.
          filter={(itemValue, search) => {
            const query = search.trim().toLowerCase().replace(/^\+/, '')
            const haystack = itemValue.toLowerCase()
            if (!query) return 1
            if (haystack.startsWith(query) || haystack.split(' ').includes(query)) return 1
            return haystack.includes(query) ? 0.5 : 0
          }}
        >
          <CommandInput placeholder={t('forms.searchCountry')} aria-label={t('forms.searchCountries')} />
          <CommandList className={cn('max-h-72', scrollAreaClassName)}>
            <CommandEmpty>{t('forms.noCountry')}</CommandEmpty>
            <CommandGroup>
              {countries.map(({ value, label }) => {
                const code = BasePhoneInput.getCountryCallingCode(value)
                return (
                  <CommandItem
                    key={value}
                    value={`${label} ${value} ${code}`}
                    onSelect={() => {
                      onChange(value)
                      setOpen(false)
                    }}
                    className="gap-2.5"
                  >
                    <FlagComponent country={value} countryName={label} />
                    <span className="flex-1 truncate">{label}</span>
                    <span className="text-muted-foreground text-sm tabular-nums">+{code}</span>
                    <Check aria-hidden className={cn('text-primary size-4', value === selected ? 'opacity-100' : 'opacity-0')} />
                  </CommandItem>
                )
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

function FlagComponent({ country, countryName }: BasePhoneInput.FlagProps) {
  const Flag = country ? flags[country] : undefined
  return (
    <span aria-hidden className="flex h-4 w-6 shrink-0 items-center justify-center overflow-hidden rounded-[3px] [&_svg]:size-full">
      {Flag ? <Flag title={countryName} /> : <Globe className="text-muted-foreground size-4" />}
    </span>
  )
}

export default PhoneInput
