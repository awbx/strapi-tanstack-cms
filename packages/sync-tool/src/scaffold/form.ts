/**
 * Form template (`cms-sync scaffold <type> --form`): the content type's
 * generated zod schema (@cms/strapi-schemas) through `useTypedForm` +
 * `standardSchemaResolver`, `SuperForm` and the typed field components,
 * submitting with `$api.useMutation` (Strapi errors onto the fields,
 * `meta.invalidates` on the list).
 */
import { isManyRelation, isMorph, type Attribute } from '../cms-types/model.js'
import { humanize } from '../utils/naming.js'
import type { ScaffoldPlan } from './plan.js'
import { importBlock } from './routes.js'

type Field =
  | { kind: 'text'; type?: string }
  | { kind: 'textarea' }
  | { kind: 'number' }
  | { kind: 'switch' }
  | { kind: 'enum'; values: string[] }
  | { kind: 'media'; multiple: boolean; accept: string[] }
  | { kind: 'relation'; target: string }
  /** Not rendered: kept in the schema only when required (with a TODO), else left out. */
  | { kind: 'todo'; why: string }

const TEXT_INPUT_TYPES: Record<string, string | undefined> = {
  string: undefined,
  uid: undefined,
  biginteger: undefined,
  email: 'email',
  password: 'password',
  date: 'date',
  datetime: 'datetime-local',
  timestamp: 'datetime-local',
  time: 'time',
}

const MEDIA_ACCEPT: Record<string, string> = { images: 'image/*', videos: 'video/*', audios: 'audio/*' }

function fieldFor(attr: Attribute): Field {
  if (attr.type in TEXT_INPUT_TYPES) return { kind: 'text', type: TEXT_INPUT_TYPES[attr.type] }
  switch (attr.type) {
    case 'text':
    case 'richtext':
      return { kind: 'textarea' }
    case 'integer':
    case 'float':
    case 'decimal':
      return { kind: 'number' }
    case 'boolean':
      return { kind: 'switch' }
    case 'enumeration':
      return { kind: 'enum', values: attr.enum ?? [] }
    case 'media': {
      const allowed = Array.isArray(attr.allowedTypes) ? (attr.allowedTypes as string[]) : []
      const accept = allowed.every((t) => t in MEDIA_ACCEPT) ? allowed.map((t) => MEDIA_ACCEPT[t]) : []
      return { kind: 'media', multiple: Boolean(attr.multiple), accept }
    }
    case 'relation':
      if (isMorph(attr)) return { kind: 'todo', why: `polymorphic relation (${attr.relation})` }
      if (isManyRelation(attr)) return { kind: 'todo', why: `${attr.relation} relation to ${attr.target}: a multi-select of documentIds` }
      return { kind: 'relation', target: attr.target ?? '' }
    case 'component':
      return { kind: 'todo', why: `component ${attr.component}${attr.repeatable ? ' (repeatable)' : ''}` }
    case 'dynamiczone':
      return { kind: 'todo', why: `dynamic zone of ${(attr.components ?? []).length} components` }
    default:
      return { kind: 'todo', why: `${attr.type} field` }
  }
}

const fileName = (plan: ScaffoldPlan) => `${plan.name}-form.tsx`
export const formFileName = fileName

export function formFile(plan: ScaffoldPlan): string {
  const { camel, pascal, label, apiPath, zodSchema } = plan
  const single = plan.kind === 'single'
  const formSchema = `${camel}FormSchema`
  const fields = Object.entries(plan.model.attributes)
    .filter(([, attr]) => !attr.private)
    .map(([name, attr]) => ({ name, attr, field: fieldFor(attr), label: humanize(name) }))

  const picked = fields.filter((f) => f.field.kind !== 'todo' || f.attr.required)
  const media = fields.filter((f) => f.field.kind === 'media')
  const used = new Set(fields.map((f) => f.field.kind))
  const multipleMedia = media.some((f) => f.field.kind === 'media' && f.field.multiple)

  const out: string[] = []
  out.push('/**')
  const what = single ? `Saves the ${label.toLowerCase()}` : `Creates ${/^[aeiou]/i.test(label) ? 'an' : 'a'} ${label.toLowerCase()}`
  out.push(` * ${what} (\`${single ? 'PUT' : 'POST'} ${apiPath}\`). Fields and validation come from`)
  out.push(` * \`${zodSchema}\` (@cms/strapi-schemas, generated from the Strapi schema by \`pnpm cms-types\`).`)
  out.push(' */')
  const fieldImports: string[] = []
  if (used.has('text')) fieldImports.push(`import { TextField } from '@/components/forms/fields/text'`)
  if (used.has('textarea')) fieldImports.push(`import { TextareaField } from '@/components/forms/fields/textarea'`)
  if (used.has('number')) fieldImports.push(`import { NumberField } from '@/components/forms/fields/number'`)
  if (used.has('switch')) fieldImports.push(`import { SwitchField } from '@/components/forms/fields/switch'`)
  if (used.has('enum') || used.has('relation')) fieldImports.push(`import { SelectField } from '@/components/forms/fields/select'`)
  if (media.length) {
    const kinds = [
      ...(media.some((f) => f.field.kind === 'media' && !f.field.multiple) ? ['OneFileField'] : []),
      ...(multipleMedia ? ['MultipleFileField'] : []),
    ]
    fieldImports.push(`import { ${kinds.sort().join(', ')} } from '@/components/forms/fields/file'`)
    fieldImports.push(`import { uploadedMediaSchema } from '@/components/forms/upload'`)
  }
  out.push(
    importBlock([
      [
        `import { ${zodSchema} } from '@cms/strapi-schemas'`,
        `import { standardSchemaResolver } from '@hookform/resolvers/standard-schema'`,
        multipleMedia ? `import { z } from 'zod'` : `import type { z } from 'zod'`,
      ],
      [
        ...fieldImports,
        `import { SubmitButton } from '@/components/forms/fields/submit'`,
        `import { setStrapiErrors } from '@/components/forms/strapi-errors'`,
        `import { SuperForm } from '@/components/forms/super-form'`,
        `import { useTypedForm } from '@/components/forms/use-typed-form'`,
        `import { $api } from '@/lib/api'`,
      ],
    ]),
  )
  out.push('')

  // Schema: the fields the form edits; media hold the uploaded file (linked by id on submit).
  const left = fields.filter((f) => f.field.kind === 'todo' && !f.attr.required)
  if (left.length) {
    out.push('/*')
    out.push(' * Left out of this form (add them as needed):')
    for (const f of left) out.push(` * - ${f.name}: ${(f.field as { why: string }).why}`)
    out.push(' */')
  }
  const pickArg = `{ ${picked.map((f) => `${f.name}: true`).join(', ')} }`
  const oneLine = `const ${formSchema} = ${zodSchema}.pick(${pickArg})`
  if (!media.length && oneLine.length <= 120) {
    out.push(oneLine)
  } else {
    out.push(`const ${formSchema} = ${zodSchema}`)
    const pick = `  .pick(${pickArg})`
    if (pick.length <= 120) out.push(pick)
    else out.push('  .pick({', ...picked.map((f) => `    ${f.name}: true,`), '  })')
  }
  if (media.length) {
    const ext = media.map((f) => {
      const multiple = f.field.kind === 'media' && f.field.multiple
      const base = multiple ? 'z.array(uploadedMediaSchema)' : 'uploadedMediaSchema'
      return `${f.name}: ${f.attr.required ? base : multiple ? `${base}.optional()` : `${base}.nullable().optional()`}`
    })
    out.push(`  .extend({ ${ext.join(', ')} })`)
  }
  out.push('')
  out.push(`type ${pascal}FormInput = z.input<typeof ${formSchema}>`)
  out.push(`type ${pascal}FormOutput = z.output<typeof ${formSchema}>`)
  out.push('')

  const callback = single ? 'onSaved' : 'onCreated'
  out.push(`export function ${pascal}Form({ ${callback} }: { ${callback}?: (documentId: string) => void }) {`)
  out.push(
    `  const save = $api.useMutation('${single ? 'put' : 'post'}', '${apiPath}', { meta: { invalidates: [['get', '${apiPath}']] } })`,
  )
  out.push(`  const form = useTypedForm<${pascal}FormInput, ${pascal}FormOutput>({`)
  const defaults = picked.flatMap((f) => {
    const d = defaultValue(f.attr, f.field)
    return d === undefined ? [] : [`${f.name}: ${d}`]
  })
  const defaultsLine = `    defaultValues: { ${defaults.join(', ')} },`
  if (defaultsLine.length <= 120) out.push(defaultsLine)
  else out.push('    defaultValues: {', ...defaults.map((d) => `      ${d},`), '    },')
  out.push(`    resolver: standardSchemaResolver(${formSchema}),`)
  out.push('  })')
  out.push('')
  out.push('  return (')
  out.push('    <SuperForm')
  out.push('      form={form}')
  out.push("      formProps={{ className: 'space-y-4' }}")
  const mediaNames = media.map((f) => f.name)
  out.push(`      onSubmit={async (${mediaNames.length ? `{ ${[...mediaNames, '...values'].join(', ')} }` : 'values'}) => {`)
  out.push('        try {')
  const data = mediaNames.length
    ? `{ ...values, ${media
        .map((f) => {
          const multiple = f.field.kind === 'media' && f.field.multiple
          const opt = f.attr.required ? '' : '?'
          return `${f.name}: ${multiple ? `${f.name}${opt}.map((file) => file.id)` : `${f.name}${opt}.id`}`
        })
        .join(', ')} }`
    : 'values'
  out.push(`          const { data } = await save.mutateAsync({ body: { data: ${data} } })`)
  if (!single) out.push('          form.reset()')
  out.push(`          ${callback}?.(data.documentId)`)
  out.push('        } catch (error) {')
  out.push('          setStrapiErrors(form, error)')
  out.push('        }')
  out.push('      }}')
  out.push('    >')
  for (const f of fields) out.push(...fieldLines(f.name, f.label, f.attr, f.field))
  out.push(`      <SubmitButton label="${single ? `Save ${label.toLowerCase()}` : `Create ${label.toLowerCase()}`}" loadingText="Saving…" />`)
  out.push('    </SuperForm>')
  out.push('  )')
  out.push('}')
  out.push('')
  return out.join('\n')
}

function defaultValue(attr: Attribute, field: Field): string | undefined {
  if (attr.default !== undefined && field.kind !== 'media' && field.kind !== 'todo') {
    return typeof attr.default === 'string' ? `'${attr.default.replace(/'/g, "\\'")}'` : JSON.stringify(attr.default)
  }
  if (field.kind === 'textarea') return "''"
  if (field.kind === 'text' && field.type === undefined && attr.type !== 'biginteger') return "''"
  if (field.kind === 'text' && field.type === 'password') return "''"
  if (field.kind === 'switch') return 'false'
  return undefined
}

/** `<Tag a b />` on one line, or one prop per line past 120 columns (like prettier). */
function element(tag: string, props: string[]): string[] {
  const line = `      <${tag} ${props.join(' ')} />`
  if (line.length <= 120) return [line]
  const out = [`      <${tag}`]
  for (const prop of props) {
    // A long array prop: one entry per line.
    const array = /^(\w+)=\{\[(.*)\]\}$/.exec(prop)
    if (array && `        ${prop}`.length > 120) {
      out.push(`        ${array[1]}={[`, ...array[2].split(/(?<=\}), /).map((entry) => `          ${entry},`), '        ]}')
    } else {
      out.push(`        ${prop}`)
    }
  }
  out.push('      />')
  return out
}

function fieldLines(name: string, label: string, attr: Attribute, field: Field): string[] {
  const base = ['control={form.control}', `name="${name}"`, `label="${label}"`]
  const required = attr.required ? ['required'] : []
  switch (field.kind) {
    case 'text':
      return element('TextField', [...base, ...(field.type ? [`type="${field.type}"`] : []), ...required])
    case 'textarea':
      return element('TextareaField', [...base, ...required])
    case 'number':
      return element('NumberField', [...base, ...(attr.type === 'integer' ? ['step={1}'] : []), ...required])
    case 'switch':
      return element('SwitchField', base)
    case 'enum': {
      const options = field.values.map((v) => `{ label: '${humanize(v)}', value: '${v}' }`)
      return element('SelectField', [
        ...base,
        `placeholder="Select ${label.toLowerCase()}"`,
        `options={[${options.join(', ')}]}`,
        ...required,
      ])
    }
    case 'media': {
      const accept = field.accept.length ? [`acceptedTypes={[${field.accept.map((a) => `'${a}'`).join(', ')}]}`] : []
      return element(field.multiple ? 'MultipleFileField' : 'OneFileField', [...base, ...accept, ...required])
    }
    case 'relation':
      return [
        `      {/* TODO: options for ${name} (${field.target}): its documentIds and labels, from a query */}`,
        ...element('SelectField', [...base, `placeholder="Select ${label.toLowerCase()}"`, 'options={[]}', ...required]),
      ]
    case 'todo':
      return attr.required
        ? [`      {/* TODO: ${name} (${field.why}) is required: add its field, the form does not validate without it */}`]
        : []
  }
}
