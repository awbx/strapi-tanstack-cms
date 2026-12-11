/**
 * Test helpers of the renderer's component tests: a form rendered with its
 * providers, and small one-step forms made with the builder helpers.
 */
import { addField, createDefinition, resolveForm, type AddFieldOptions, type DataFieldType, type FormDefinition, type Translatable } from '@cms/forms'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'

import { I18nProvider } from '@/lib/i18n/use-t'

import { allFieldsSite } from './all-fields.fixture'
import type { SiteForm } from './api'
import { FormRenderer } from './renderer'

export const tr = (en: string, fr = en): Translatable => ({ en, fr })

export function show(site: SiteForm, props: Partial<Parameters<typeof FormRenderer>[0]> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <I18nProvider locale={site.form.locale}>
        <FormRenderer site={site} {...props} />
      </I18nProvider>
    </QueryClientProvider>,
  )
}

/** A one-step form from a few fields (builder helpers, like the admin's); labels are the names. */
export function small(
  fields: Array<[DataFieldType, string, Omit<AddFieldOptions, 'name'>?]>,
  change?: (definition: FormDefinition) => FormDefinition,
  overrides: Partial<SiteForm> = {},
  locale: 'en' | 'fr' = 'en',
): SiteForm {
  let definition = createDefinition({ locales: ['en', 'fr'] })
  for (const [type, name, options] of fields) definition = addField(definition, type, { name, label: tr(name), ...options }).definition
  if (change) definition = change(definition)
  return allFieldsSite(locale, { slug: 'small', form: resolveForm(definition, locale), ...overrides })
}
