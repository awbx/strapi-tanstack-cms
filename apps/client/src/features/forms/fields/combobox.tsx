/**
 * A searchable list of options in a popover (shadcn Command): searchable
 * selects, countries, languages and collection options (searched on the
 * server with `onSearch`). One value, or several with `multiple`.
 */
import { Check, ChevronsUpDown } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useT } from '@/lib/i18n/use-t'
import { cn } from '@/lib/utils'

export interface ComboOption {
  value: string
  label: string
}

interface ComboboxProps {
  id: string
  /** The field's label (the trigger reads "<label>: <value>"). */
  label: string
  options: ComboOption[]
  value: string[]
  onChange: (value: string[]) => void
  onBlur?: () => void
  multiple?: boolean
  disabled?: boolean
  invalid?: boolean
  required?: boolean
  describedBy?: string
  placeholder?: string
  searchLabel?: string
  /** Server-side search: the options are already filtered, the list does not filter them again. */
  onSearch?: (query: string) => void
  loading?: boolean
  error?: string
  buttonRef?: (element: HTMLButtonElement | null) => void
}

export function Combobox({
  id,
  label,
  options,
  value,
  onChange,
  onBlur,
  multiple,
  disabled,
  invalid,
  required,
  describedBy,
  placeholder,
  searchLabel,
  onSearch,
  loading,
  error,
  buttonRef,
}: ComboboxProps) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const labels = new Map(options.map((option) => [option.value, option.label]))
  const shown = value.map((item) => labels.get(item) ?? item).join(', ')
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) onBlur?.()
      }}
    >
      <PopoverTrigger asChild>
        <Button
          id={id}
          ref={buttonRef}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          aria-required={required || undefined}
          disabled={disabled}
          className={cn('h-11 w-full justify-between bg-card px-3.5 font-normal hover:bg-card', invalid && 'border-destructive', !shown && 'text-muted-foreground')}
        >
          <span className="truncate">{shown || placeholder || t('formBuilder.choose')}</span>
          <ChevronsUpDown aria-hidden className="size-4 shrink-0 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(24rem,calc(100vw-2rem))] p-0">
        {/* cmdk names its input with `label` (aria-labelledby wins over aria-label): the search's own name. */}
        <Command shouldFilter={!onSearch} label={searchLabel ?? t('formBuilder.search')}>
          <CommandInput placeholder={t('formBuilder.search')} aria-label={searchLabel ?? t('formBuilder.search')} onValueChange={onSearch} />
          <CommandList className="max-h-72" label={label}>
            {loading ? (
              <p className="px-3 py-6 text-center text-sm text-muted-foreground" role="status">
                {t('formBuilder.loadingOptions')}
              </p>
            ) : error ? (
              <p className="px-3 py-6 text-center text-sm text-destructive" role="alert">
                {error}
              </p>
            ) : (
              <CommandEmpty>{t('formBuilder.noResults')}</CommandEmpty>
            )}
            <CommandGroup>
              {options.map((option) => {
                const selected = value.includes(option.value)
                return (
                  <CommandItem
                    key={option.value}
                    value={`${option.label} ${option.value}`}
                    aria-selected={selected}
                    onSelect={() => {
                      if (multiple) onChange(selected ? value.filter((item) => item !== option.value) : [...value, option.value])
                      else {
                        onChange(selected ? [] : [option.value])
                        setOpen(false)
                      }
                    }}
                    className="gap-2"
                  >
                    <Check aria-hidden className={cn('size-4 text-primary', selected ? 'opacity-100' : 'opacity-0')} />
                    <span className="flex-1">{option.label}</span>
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
