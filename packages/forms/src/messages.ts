/**
 * Built-in texts in English and French (other locales fall back to English):
 * validation messages per keyword, and the defaults of buttons and choices.
 * A field's `x-cms.messages` replaces a message for that field.
 */

type Params = Record<string, unknown>;
type Message = (params: Params) => string;

const plural = (count: unknown, one: string, many: string) => (Number(count) === 1 ? one : many);

const MESSAGES: Record<'en' | 'fr', Record<string, Message>> = {
  en: {
    required: () => 'This field is required.',
    type: () => 'This value is not valid.',
    email: () => 'Enter a valid email address, like name@example.com.',
    uri: () => 'Enter a valid web address starting with http:// or https://.',
    date: () => 'Enter a valid date.',
    time: () => 'Enter a valid time.',
    'date-time': () => 'Enter a valid date and time.',
    duration: () => 'Enter a valid duration.',
    phone: () => 'Enter a valid phone number with its country code.',
    color: () => 'Choose a valid colour.',
    format: () => 'This value is not in the expected format.',
    pattern: () => 'This value is not in the expected format.',
    minLength: (p) => `Enter at least ${p.limit} ${plural(p.limit, 'character', 'characters')}.`,
    maxLength: (p) => `Enter at most ${p.limit} ${plural(p.limit, 'character', 'characters')}.`,
    minimum: (p) => `Enter ${p.limit} or more.`,
    maximum: (p) => `Enter ${p.limit} or less.`,
    exclusiveMinimum: (p) => `Enter more than ${p.limit}.`,
    exclusiveMaximum: (p) => `Enter less than ${p.limit}.`,
    multipleOf: (p) => `Enter a multiple of ${p.multipleOf}.`,
    minItems: (p) => `Choose at least ${p.limit}.`,
    maxItems: (p) => `Choose at most ${p.limit}.`,
    uniqueItems: () => 'Each answer can only be chosen once.',
    choice: () => 'Choose one of the options.',
    const: () => 'This field is required.',
    consent: () => 'Please accept to continue.',
    dateRange: () => 'The end date must be on or after the start date.',
    minDate: (p) => `Choose a date on or after ${p.limit}.`,
    maxDate: (p) => `Choose a date on or before ${p.limit}.`,
    file: () => 'This file is not available. Upload it again.',
    fileType: () => 'This type of file is not accepted.',
    fileSize: (p) => `This file is too large (${p.limit} at most).`,
    collection: () => 'Choose one of the options.',
    limits: () => 'The answers are too large or malformed.',
    additionalProperties: () => 'This field is not part of the form.',
    default: () => 'This value is not valid.',
  },
  fr: {
    required: () => 'Ce champ est obligatoire.',
    type: () => "Cette valeur n'est pas valide.",
    email: () => 'Saisissez une adresse e-mail valide, par exemple nom@exemple.fr.',
    uri: () => 'Saisissez une adresse web valide commençant par http:// ou https://.',
    date: () => 'Saisissez une date valide.',
    time: () => 'Saisissez une heure valide.',
    'date-time': () => 'Saisissez une date et une heure valides.',
    duration: () => 'Saisissez une durée valide.',
    phone: () => 'Saisissez un numéro de téléphone valide avec son indicatif.',
    color: () => 'Choisissez une couleur valide.',
    format: () => "Cette valeur n'est pas au format attendu.",
    pattern: () => "Cette valeur n'est pas au format attendu.",
    minLength: (p) => `Saisissez au moins ${p.limit} ${plural(p.limit, 'caractère', 'caractères')}.`,
    maxLength: (p) => `Saisissez au plus ${p.limit} ${plural(p.limit, 'caractère', 'caractères')}.`,
    minimum: (p) => `Saisissez ${p.limit} ou plus.`,
    maximum: (p) => `Saisissez ${p.limit} ou moins.`,
    exclusiveMinimum: (p) => `Saisissez plus de ${p.limit}.`,
    exclusiveMaximum: (p) => `Saisissez moins de ${p.limit}.`,
    multipleOf: (p) => `Saisissez un multiple de ${p.multipleOf}.`,
    minItems: (p) => `Choisissez-en au moins ${p.limit}.`,
    maxItems: (p) => `Choisissez-en au plus ${p.limit}.`,
    uniqueItems: () => 'Chaque réponse ne peut être choisie qu’une fois.',
    choice: () => 'Choisissez une des options.',
    const: () => 'Ce champ est obligatoire.',
    consent: () => 'Veuillez accepter pour continuer.',
    dateRange: () => 'La date de fin doit être égale ou postérieure à la date de début.',
    minDate: (p) => `Choisissez une date à partir du ${p.limit}.`,
    maxDate: (p) => `Choisissez une date jusqu’au ${p.limit} au plus tard.`,
    file: () => "Ce fichier n'est pas disponible. Envoyez-le à nouveau.",
    fileType: () => "Ce type de fichier n'est pas accepté.",
    fileSize: (p) => `Ce fichier est trop volumineux (${p.limit} au plus).`,
    collection: () => 'Choisissez une des options.',
    limits: () => 'Les réponses sont trop volumineuses ou mal formées.',
    additionalProperties: () => "Ce champ ne fait pas partie du formulaire.",
    default: () => "Cette valeur n'est pas valide.",
  },
};

const languageOf = (locale: string): 'en' | 'fr' => (locale.split('-')[0] === 'fr' ? 'fr' : 'en');

/** The built-in message for a keyword (or a format name), in the locale's language. */
export function builtInMessage(keyword: string, locale: string, params: Params = {}): string {
  const table = MESSAGES[languageOf(locale)];
  return (table[keyword] ?? table.default)(params);
}

/** Default texts of the form's chrome. */
export const DEFAULT_TEXTS: Record<'en' | 'fr', Record<string, string>> = {
  en: { submitLabel: 'Submit', nextLabel: 'Next', previousLabel: 'Back', other: 'Other…', yes: 'Yes', no: 'No', add: 'Add', remove: 'Remove' },
  fr: { submitLabel: 'Envoyer', nextLabel: 'Suivant', previousLabel: 'Retour', other: 'Autre…', yes: 'Oui', no: 'Non', add: 'Ajouter', remove: 'Retirer' },
};

export const defaultText = (key: string, locale: string) => DEFAULT_TEXTS[languageOf(locale)][key] ?? DEFAULT_TEXTS.en[key] ?? '';

/** "2 MB", "512 KB". */
export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}
