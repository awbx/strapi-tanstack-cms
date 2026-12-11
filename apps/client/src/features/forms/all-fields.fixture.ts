/**
 * A form with every field type and structure element, in English and
 * French, built with the builder helpers of @cms/forms: the renderer's
 * component tests and the e2e spec (apps/e2e/tests/fixtures/all-fields.json,
 * kept equal to this by all-fields.fixture.test.ts; UPDATE_FIXTURES=1
 * rewrites it). Test-only: nothing in the app imports it.
 *
 * Steps: text · numbers · dates · choices · survey · people · files and
 * place · the rest. Conditions: `details` shows when `wantsMore` is yes and
 * is then required; the "extras" step is skipped unless `plan` is `pro`.
 * `total` is calculated, the summary paragraph pipes `{{name.first}}` and
 * `{{total}}`.
 */
import {
  addElement,
  addField,
  addStep,
  condition,
  createDefinition,
  resolveForm,
  setRequiredWhen,
  setRule,
  setStepNext,
  type AddFieldOptions,
  type DataFieldType,
  type ElementPath,
  type FormDefinition,
  type ResolvedForm,
  type StructureType,
  type Translatable,
} from '@cms/forms'

import type { SiteForm } from './api'

const t = (en: string, fr: string): Translatable => ({ en, fr })
const opt = (value: string, en: string, fr: string, extra: { image?: string; alt?: Translatable } = {}) => ({ value, label: t(en, fr), ...extra })

/** Tiny inline pictures (no network in tests). */
const swatch = (color: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 3"><rect width="4" height="3" fill="${color}"/></svg>`)}`

class Draft {
  definition: FormDefinition = createDefinition({ locales: ['en', 'fr'] })
  paths = new Map<string, ElementPath>()

  field(type: DataFieldType, name: string, label: Translatable, options: Omit<AddFieldOptions, 'name' | 'label'> = {}) {
    const result = addField(this.definition, type, { name, label, ...options })
    this.definition = result.definition
    if (result.elementPath) this.paths.set(result.path, result.elementPath)
    return result.elementPath!
  }

  element(type: StructureType, text?: Translatable, options: { parent?: ElementPath; level?: number; src?: string; alt?: Translatable } = {}) {
    const result = addElement(this.definition, type, { text, ...options })
    this.definition = result.definition
    return result.elementPath
  }

  step(id: string, label: Translatable) {
    this.definition = addStep(this.definition, { id, label }).definition
  }
}

export function allFieldsDefinition(): FormDefinition {
  const d = new Draft()
  d.step('text', t('Text', 'Texte'))
  d.element('heading', t('About you', 'À propos de vous'), { level: 2 })
  d.element('paragraph', t('Every kind of text answer.', 'Tous les types de réponses texte.'))
  d.field('fullName', 'name', t('Your name', 'Votre nom'), { required: true })
  d.field('shortText', 'nickname', t('Nickname', 'Surnom'), { placeholder: t('e.g. Sam', 'ex. Sam'), help: t('How we greet you.', 'Comment vous saluer.') })
  d.field('longText', 'bio', t('Short bio', 'Courte biographie'), { maxLength: 500 })
  d.field('richText', 'story', t('Your story', 'Votre histoire'))
  d.field('email', 'email', t('Email', 'E-mail'), { required: true, prefill: { param: 'email' } })
  d.field('phone', 'phone', t('Phone', 'Téléphone'), { defaultCountry: 'FR' })
  d.field('url', 'website', t('Website', 'Site web'))
  d.field('password', 'pin', t('PIN', 'Code PIN'), { pin: true })

  d.step('numbers', t('Numbers', 'Nombres'))
  d.field('number', 'quantity', t('Quantity', 'Quantité'), { integer: true, minimum: 1, maximum: 10 })
  d.field('currency', 'budget', t('Budget', 'Budget'), { currency: 'EUR', minimum: 0 })
  d.field('slider', 'volume', t('Volume', 'Volume'), { minimum: 0, maximum: 10, step: 1 })
  d.field('percentage', 'share', t('Share', 'Part'))
  d.field('calculated', 'total', t('Total (€)', 'Total (€)'), { formula: 'quantity * 25 + budget', display: 'currency', currency: 'EUR' })

  d.step('dates', t('Dates', 'Dates'))
  d.field('date', 'day', t('Day', 'Jour'))
  d.field('time', 'hour', t('Time', 'Heure'))
  d.field('datetime', 'meeting', t('Meeting', 'Rendez-vous'))
  d.field('dateRange', 'stay', t('Stay', 'Séjour'))
  d.field('duration', 'length', t('Length', 'Durée'))

  d.step('choices', t('Choices', 'Choix'))
  d.field('select', 'plan', t('Plan', 'Formule'), { options: [opt('basic', 'Basic', 'Basique'), opt('pro', 'Pro', 'Pro')], allowOther: true })
  d.field('select', 'city', t('City', 'Ville'), { options: [opt('paris', 'Paris', 'Paris'), opt('lyon', 'Lyon', 'Lyon'), opt('nantes', 'Nantes', 'Nantes')], searchable: true })
  d.field('multiSelect', 'topics', t('Topics', 'Sujets'), { options: [opt('design', 'Design', 'Design'), opt('code', 'Code', 'Code'), opt('ops', 'Operations', 'Exploitation')] })
  d.field('radio', 'size', t('Size', 'Taille'), { options: [opt('s', 'Small', 'Petit'), opt('m', 'Medium', 'Moyen'), opt('l', 'Large', 'Grand')], allowOther: true })
  d.field('checkboxes', 'days', t('Days', 'Jours'), { options: [opt('mon', 'Monday', 'Lundi'), opt('tue', 'Tuesday', 'Mardi')] })
  d.field('yesNo', 'wantsMore', t('Tell us more?', 'En dire plus ?'))
  d.field('longText', 'details', t('Details', 'Détails'))
  d.definition = setRule(d.definition, d.paths.get('details')!, { effect: 'SHOW', condition: condition('wantsMore', 'isTrue') })
  d.definition = setRequiredWhen(d.definition, d.paths.get('details')!, condition('wantsMore', 'isTrue'))
  d.field('collection', 'event', t('Event', 'Événement'), { source: { collection: 'events' } })
  d.field('imageChoice', 'colour', t('Favourite colour', 'Couleur préférée'), {
    options: [opt('red', 'Red', 'Rouge', { image: swatch('#c0392b'), alt: t('A red swatch', 'Un carré rouge') }), opt('blue', 'Blue', 'Bleu', { image: swatch('#2c6fbb'), alt: t('A blue swatch', 'Un carré bleu') })],
  })

  d.step('extras', t('Pro extras', 'Options Pro'))
  d.field('checkboxes', 'extras', t('Extras', 'Options'), { options: [opt('support', 'Priority support', 'Support prioritaire'), opt('sso', 'Single sign-on', 'Authentification unique')] })

  d.step('survey', t('Survey', 'Sondage'))
  d.field('rating', 'stars', t('Rating', 'Note'))
  d.field('scale', 'nps', t('Recommend us?', 'Nous recommanderiez-vous ?'), { nps: true })
  d.field('matrix', 'aspects', t('Rate each aspect', 'Notez chaque aspect'), {
    rows: [opt('speed', 'Speed', 'Rapidité'), opt('quality', 'Quality', 'Qualité')],
    columns: [opt('1', 'Poor', 'Mauvais'), opt('2', 'Good', 'Bon'), opt('3', 'Great', 'Excellent')],
  })
  d.field('ranking', 'priorities', t('Rank these', 'Classez-les'), { options: [opt('price', 'Price', 'Prix'), opt('quality', 'Quality', 'Qualité'), opt('speed', 'Speed', 'Rapidité')] })

  d.step('people', t('People', 'Personnes'))
  const section = d.element('section', t('Where you are', 'Où vous êtes'))
  d.field('address', 'address', t('Address', 'Adresse'), { parent: section })
  d.field('country', 'country', t('Country', 'Pays'), { parent: section })
  d.field('language', 'language', t('Language', 'Langue'), { parent: section })
  const guests = d.field('repeater', 'guests', t('Guests', 'Invités'), { maxItems: 3 })
  d.field('shortText', 'name', t('Guest name', 'Nom de l’invité'), { parent: guests, required: true })
  d.field('number', 'age', t('Age', 'Âge'), { parent: guests, integer: true, minimum: 0, maximum: 120 })

  d.step('files', t('Files and place', 'Fichiers et lieu'))
  d.field('file', 'attachment', t('Attachment', 'Pièce jointe'), { accept: ['application/pdf', 'image/png'], maxItems: 2 })
  d.field('imageCapture', 'photo', t('Photo', 'Photo'))
  d.field('signature', 'signature', t('Signature', 'Signature'))
  d.field('mapPin', 'spot', t('Meeting point', 'Point de rendez-vous'))

  d.step('end', t('Last details', 'Derniers détails'))
  d.element('image', undefined, { src: swatch('#e8e2d9'), alt: t('A beige banner', 'Un bandeau beige') })
  d.element('divider')
  d.field('color', 'favourite', t('Colour', 'Couleur'))
  d.field('hidden', 'campaign', t('Campaign', 'Campagne'), { prefill: { param: 'utm_campaign' } })
  d.element('paragraph', t('{{name.first}}, your total is €{{total}}.', '{{name.first}}, votre total est de {{total}} €.'))
  d.field('consent', 'terms', t('I agree to the terms.', 'J’accepte les conditions.'), { required: true })
  d.element('captcha')

  // Only the Pro plan has extras.
  d.definition = setStepNext(d.definition, 3, [{ when: condition('plan', 'notEquals', 'pro'), goto: 'survey' }])
  return d.definition
}

/** The form as the public API serves it (`GET /api/forms/all-fields?locale=`). */
export function allFieldsSite(locale: 'en' | 'fr' = 'en', overrides: Partial<SiteForm> = {}): SiteForm {
  const form: ResolvedForm = resolveForm(allFieldsDefinition(), locale)
  return {
    documentId: 'doc-all-fields',
    slug: 'all-fields',
    version: 1,
    locale,
    locales: ['en', 'fr'],
    title: locale === 'fr' ? 'Tous les champs' : 'Every field',
    description: '',
    access: 'public',
    noindex: false,
    availability: 'open',
    opensAt: null,
    closesAt: null,
    closedMessage: '',
    form,
    success: { type: 'message', message: 'Thanks {{name.first}}' },
    spam: { honeypotField: 'website', minFillMs: 0, turnstile: false },
    files: { maxFileBytes: 10 * 1024 * 1024, maxSubmissionBytes: 25 * 1024 * 1024 },
    ...overrides,
  }
}
