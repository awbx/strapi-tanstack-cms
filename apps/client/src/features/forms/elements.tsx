/**
 * The UI schema as elements: layouts, sections (fieldsets), text and
 * structure (heading, paragraph, image, divider, captcha), and Controls as
 * field widgets (./fields). Rules (SHOW/HIDE/ENABLE/DISABLE) are evaluated
 * with the answers (in a repeater, the item's), the engine of @cms/forms.
 */
import {
  defaultText,
  fieldTypeOf,
  ruleEnables,
  ruleShows,
  scopeToPath,
  type ControlElement,
  type DataFieldType,
  type JsonSchema,
  type UISchemaElement,
} from '@cms/forms'
import { Plus, Trash2 } from 'lucide-react'
import type { ComponentType } from 'react'
import { useFieldArray, useWatch } from 'react-hook-form'

import { Button } from '@/components/ui/button'
import { normalizeStrapiUrl } from '@/lib/utils/url'
import { useT } from '@/lib/i18n/use-t'
import { cn } from '@/lib/utils'

import { controlId, useFormRuntime, usePipe } from './context'
import { FieldShell } from './field-shell'
import { CheckboxesField, CollectionField, ImageChoiceField, RadioField, SelectField, YesNoField } from './fields/choice'
import { AddressField, ConsentField, CountryField, FullNameField, LanguageField } from './fields/composite'
import { DateField, DateRangeField, DurationField } from './fields/dates'
import { FileField, SignatureField } from './fields/files'
import { MapPinField } from './fields/map'
import { CalculatedField, NumberField, RatingField, ScaleField, SliderField } from './fields/number'
import { MatrixField, RankingField } from './fields/survey'
import { ColorField, PhoneField, RichTextField, TextInputField } from './fields/text'
import { textOf, type FieldProps } from './fields/types'

/** The widget of each field type (repeaters and hidden fields are handled here). */
export const WIDGETS: Record<Exclude<DataFieldType, 'repeater' | 'hidden'>, ComponentType<FieldProps>> = {
  shortText: TextInputField,
  longText: TextInputField,
  email: TextInputField,
  url: TextInputField,
  password: TextInputField,
  phone: PhoneField,
  richText: RichTextField,
  color: ColorField,
  number: NumberField,
  currency: NumberField,
  percentage: NumberField,
  slider: SliderField,
  rating: RatingField,
  scale: ScaleField,
  calculated: CalculatedField,
  date: DateField,
  time: DateField,
  datetime: DateField,
  dateRange: DateRangeField,
  duration: DurationField,
  select: SelectField,
  multiSelect: CheckboxesField,
  radio: RadioField,
  checkboxes: CheckboxesField,
  yesNo: YesNoField,
  collection: CollectionField,
  imageChoice: ImageChoiceField,
  matrix: MatrixField,
  ranking: RankingField,
  fullName: FullNameField,
  address: AddressField,
  country: CountryField,
  language: LanguageField,
  file: FileField,
  imageCapture: FileField,
  signature: SignatureField,
  mapPin: MapPinField,
  consent: ConsentField,
}

interface Scope {
  /** The answers the rules test: the whole form, or the repeater item. */
  data: unknown
  /** Data path prefix (`attendees.0.`). */
  prefix: string
  /** Field path prefix without indexes (`attendees.`). */
  fieldPrefix: string
  /** The object whose `properties` the Controls' scopes name. */
  container: JsonSchema
  enabled: boolean
}

export function Elements({ elements, scope }: { elements: readonly UISchemaElement[]; scope: Scope }) {
  return (
    <>
      {elements.map((element, index) => (
        <Element key={index} element={element} scope={scope} />
      ))}
    </>
  )
}

export function Element({ element, scope }: { element: UISchemaElement; scope: Scope }) {
  const pipe = usePipe()
  const { form, captcha, headingShift } = useFormRuntime()
  if (!element || typeof element !== 'object') return null
  if (!ruleShows(element.rule, scope.data)) return null
  const enabled = scope.enabled && ruleEnables(element.rule, scope.data)
  const inner = { ...scope, enabled }
  const ext = element['x-cms'] ?? {}

  switch (element.type) {
    case 'VerticalLayout':
      return (
        <div className="flex flex-col gap-7">
          <Elements elements={element.elements ?? []} scope={inner} />
        </div>
      )
    case 'HorizontalLayout':
      return (
        <div className="grid gap-7 sm:auto-cols-fr sm:grid-flow-col">
          <Elements elements={element.elements ?? []} scope={inner} />
        </div>
      )
    case 'Group':
      return (
        <fieldset className="flex min-w-0 flex-col gap-7 rounded-2xl border border-border p-5 sm:p-7">
          {textOf(element.label) && <legend className="px-2 text-lg font-semibold">{pipe(element.label)}</legend>}
          <Elements elements={element.elements ?? []} scope={inner} />
        </fieldset>
      )
    case 'Categorization':
    case 'Category':
      // Steps are the renderer's (renderer.tsx); nested ones show as plain groups.
      return (
        <div className="flex flex-col gap-7">
          <Elements elements={(element.elements ?? []) as UISchemaElement[]} scope={inner} />
        </div>
      )
    case 'Label': {
      const widget = ext.widget ?? 'paragraph'
      if (widget === 'divider') return <hr className="border-border" />
      if (widget === 'captcha') return captcha ? <>{captcha}</> : null
      if (widget === 'image') {
        const src = textOf(ext.src)
        if (!src) return null
        return <img src={normalizeStrapiUrl(src)} alt={textOf(ext.alt) ?? ''} loading="lazy" className="max-h-96 w-auto max-w-full rounded-xl object-contain" />
      }
      const text = pipe(element.text)
      if (!text) return null
      if (widget === 'heading') {
        const level = Math.min(4, Math.max(2, Number(ext.level) || 2))
        // Under the page's or the step's own heading: one level down per level above it.
        const Heading = `h${Math.min(6, level + headingShift)}` as 'h2' | 'h3' | 'h4' | 'h5' | 'h6'
        return <Heading className={cn('font-semibold', level === 2 ? 'text-2xl' : level === 3 ? 'text-xl' : 'text-lg')}>{text}</Heading>
      }
      return <p className="whitespace-pre-line text-base leading-7 text-muted-foreground">{text}</p>
    }
    case 'Control':
      return <Control control={element} scope={inner} locale={form.locale} />
    default:
      return null
  }
}

function Control({ control, scope }: { control: ControlElement; scope: Scope; locale: string }) {
  const pipe = usePipe()
  const { live } = useFormRuntime()
  const own = scopeToPath(control.scope)
  if (!own || own.length !== 1) return null
  const name = own[0]!
  const schema = scope.container.properties?.[name]
  const type = fieldTypeOf(schema)
  if (!schema || !type || type === 'hidden') return null
  const path = `${scope.prefix}${name}`
  const state = live.state.fields.get(path)
  // The engine decides (a field shown by another Control, a step off the path).
  if (state && !state.visible) return null
  const ext = control['x-cms'] ?? {}
  const label = typeof control.label === 'string' && control.label ? control.label : (textOf(schema.title) ?? name)
  const props: FieldProps = {
    path,
    fieldPath: `${scope.fieldPrefix}${name}`,
    type,
    schema,
    control,
    label: pipe(label),
    description: pipe(schema.description) || undefined,
    help: pipe(ext.help) || undefined,
    placeholder: textOf(ext.placeholder),
    required: state?.required ?? false,
    disabled: !scope.enabled || (state ? !state.enabled : false),
  }
  if (type === 'repeater') return <Repeater {...props} />
  const Widget = WIDGETS[type]
  return Widget ? <Widget {...props} /> : null
}

function Repeater(props: FieldProps) {
  const { path, fieldPath, schema, control, label, description, help, required, disabled } = props
  const t = useT()
  const { idPrefix, form } = useFormRuntime()
  const { fields, append, remove } = useFieldArray({ name: path })
  const items = useWatch({ name: path }) as unknown[] | undefined
  const ext = schema['x-cms'] ?? {}
  const addLabel = textOf(ext.addLabel) ?? defaultText('add', form.locale)
  const removeLabel = textOf(ext.removeLabel) ?? defaultText('remove', form.locale)
  const detail = (control.options?.detail ?? { type: 'VerticalLayout', elements: [] }) as UISchemaElement
  const max = schema.maxItems ?? 20
  const min = schema.minItems ?? 0
  const itemName = textOf(schema.items?.title) ?? label
  return (
    <FieldShell path={path} label={label} description={description} help={help} required={required} disabled={disabled} group>
      {(shell) => (
        <div className="flex flex-col gap-4">
          {fields.length === 0 && <p className="text-sm text-muted-foreground">{t('formBuilder.noItems')}</p>}
          <ol className="flex flex-col gap-4">
            {fields.map((item, index) => {
              const heading = t('formBuilder.item', { label: itemName, number: index + 1 })
              const headingId = controlId(idPrefix, `${path}.${index}-heading`)
              return (
                <li key={item.id} className="rounded-2xl border border-border bg-muted/30 p-5" aria-labelledby={headingId} data-repeater-item={index}>
                  <div className="mb-4 flex items-center justify-between gap-3">
                    <h3 id={headingId} className="text-base font-semibold">
                      {heading}
                    </h3>
                    <Button type="button" variant="ghost" size="sm" disabled={disabled || fields.length <= min} onClick={() => remove(index)} aria-label={`${removeLabel}: ${heading}`}>
                      <Trash2 aria-hidden className="size-4" />
                      {removeLabel}
                    </Button>
                  </div>
                  <Element
                    element={detail}
                    scope={{
                      data: items?.[index] ?? {},
                      prefix: `${path}.${index}.`,
                      fieldPrefix: `${fieldPath}.`,
                      container: schema.items ?? {},
                      enabled: !disabled,
                    }}
                  />
                </li>
              )
            })}
          </ol>
          <Button id={shell.id} type="button" variant="outline" className="w-fit" disabled={disabled || fields.length >= max} onClick={() => append({})} aria-describedby={shell.describedBy}>
            <Plus aria-hidden className="size-4" />
            {addLabel}
          </Button>
        </div>
      )}
    </FieldShell>
  )
}
