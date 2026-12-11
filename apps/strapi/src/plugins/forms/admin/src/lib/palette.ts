/**
 * The builder's field palette: every field type (SPEC.md §9) and structure
 * element (§10), grouped, with the label a new one gets in each locale.
 * Pure data: no React (unit tested with node --test).
 */
import { DATA_FIELD_TYPES, STRUCTURE_TYPES, type DataFieldType, type StructureType } from '@cms/forms';

export type PaletteType = DataFieldType | StructureType;

export interface PaletteGroup {
  id: string;
  label: { en: string; fr: string };
  types: PaletteType[];
}

export const PALETTE: PaletteGroup[] = [
  { id: 'text', label: { en: 'Text', fr: 'Texte' }, types: ['shortText', 'longText', 'richText', 'email', 'phone', 'url', 'password'] },
  { id: 'numbers', label: { en: 'Numbers', fr: 'Nombres' }, types: ['number', 'currency', 'slider', 'percentage'] },
  { id: 'dates', label: { en: 'Date and time', fr: 'Date et heure' }, types: ['date', 'time', 'datetime', 'dateRange', 'duration'] },
  { id: 'choices', label: { en: 'Choices', fr: 'Choix' }, types: ['select', 'multiSelect', 'radio', 'checkboxes', 'yesNo', 'collection', 'imageChoice'] },
  { id: 'opinion', label: { en: 'Opinion', fr: 'Avis' }, types: ['rating', 'scale', 'matrix', 'ranking'] },
  { id: 'people', label: { en: 'People and places', fr: 'Personnes et lieux' }, types: ['fullName', 'address', 'country', 'language', 'mapPin'] },
  { id: 'files', label: { en: 'Files', fr: 'Fichiers' }, types: ['file', 'imageCapture', 'signature'] },
  { id: 'other', label: { en: 'Other', fr: 'Autres' }, types: ['color', 'consent', 'hidden', 'calculated'] },
  { id: 'layout', label: { en: 'Layout', fr: 'Mise en page' }, types: ['heading', 'paragraph', 'image', 'divider', 'section', 'repeater', 'step', 'captcha'] },
];

/** Names of the types, in the admin's language and as the first label of a new field. */
export const TYPE_LABELS: Record<PaletteType, { en: string; fr: string }> = {
  shortText: { en: 'Short text', fr: 'Texte court' },
  longText: { en: 'Long text', fr: 'Texte long' },
  richText: { en: 'Rich text', fr: 'Texte enrichi' },
  email: { en: 'Email', fr: 'E-mail' },
  phone: { en: 'Phone', fr: 'Téléphone' },
  url: { en: 'Website', fr: 'Site web' },
  password: { en: 'Password or PIN', fr: 'Mot de passe ou code' },
  number: { en: 'Number', fr: 'Nombre' },
  currency: { en: 'Amount', fr: 'Montant' },
  slider: { en: 'Slider', fr: 'Curseur' },
  percentage: { en: 'Percentage', fr: 'Pourcentage' },
  date: { en: 'Date', fr: 'Date' },
  time: { en: 'Time', fr: 'Heure' },
  datetime: { en: 'Date and time', fr: 'Date et heure' },
  dateRange: { en: 'Date range', fr: 'Période' },
  duration: { en: 'Duration', fr: 'Durée' },
  select: { en: 'Dropdown', fr: 'Liste déroulante' },
  multiSelect: { en: 'Multiple choice list', fr: 'Liste à choix multiples' },
  radio: { en: 'Single choice', fr: 'Choix unique' },
  checkboxes: { en: 'Checkboxes', fr: 'Cases à cocher' },
  yesNo: { en: 'Yes / no', fr: 'Oui / non' },
  collection: { en: 'Choice from content', fr: 'Choix dans le contenu' },
  imageChoice: { en: 'Image choice', fr: 'Choix d’image' },
  rating: { en: 'Rating', fr: 'Note' },
  scale: { en: 'Scale / NPS', fr: 'Échelle / NPS' },
  matrix: { en: 'Matrix', fr: 'Matrice' },
  ranking: { en: 'Ranking', fr: 'Classement' },
  fullName: { en: 'Full name', fr: 'Nom complet' },
  address: { en: 'Address', fr: 'Adresse' },
  country: { en: 'Country', fr: 'Pays' },
  language: { en: 'Language', fr: 'Langue' },
  file: { en: 'File upload', fr: 'Fichier' },
  imageCapture: { en: 'Photo', fr: 'Photo' },
  signature: { en: 'Signature', fr: 'Signature' },
  mapPin: { en: 'Location on a map', fr: 'Position sur une carte' },
  color: { en: 'Colour', fr: 'Couleur' },
  consent: { en: 'I agree to the terms', fr: 'J’accepte les conditions' },
  hidden: { en: 'Hidden value', fr: 'Valeur cachée' },
  calculated: { en: 'Calculated value', fr: 'Valeur calculée' },
  repeater: { en: 'Repeatable group', fr: 'Groupe répétable' },
  heading: { en: 'Heading', fr: 'Titre' },
  paragraph: { en: 'Paragraph', fr: 'Paragraphe' },
  image: { en: 'Image', fr: 'Image' },
  divider: { en: 'Divider', fr: 'Séparateur' },
  captcha: { en: 'CAPTCHA', fr: 'CAPTCHA' },
  section: { en: 'Section', fr: 'Section' },
  step: { en: 'Step (page break)', fr: 'Étape (saut de page)' },
};

/** A label in every locale of the form (English for locales without a translation here). */
export function labelFor(type: PaletteType, locales: string[]): Record<string, string> {
  const names = TYPE_LABELS[type];
  return Object.fromEntries(locales.map((locale) => [locale, locale.startsWith('fr') ? names.fr : names.en]));
}

export const isStructure = (type: PaletteType): type is StructureType => (STRUCTURE_TYPES as readonly string[]).includes(type);
export const isDataField = (type: PaletteType): type is DataFieldType => (DATA_FIELD_TYPES as readonly string[]).includes(type);

/** Admin language of a name: `fr` for French admins, else English. */
export const typeName = (type: PaletteType, adminLocale: string) => (adminLocale.startsWith('fr') ? TYPE_LABELS[type].fr : TYPE_LABELS[type].en);

const fold = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();

/**
 * The palette for a search: a group whose name matches keeps all its types,
 * otherwise only the types whose name (English, French) or id matches.
 */
export function filterPalette(query: string): PaletteGroup[] {
  const needle = fold(query);
  if (!needle) return PALETTE;
  return PALETTE.map((group) => {
    if ([group.label.en, group.label.fr].some((label) => fold(label).includes(needle))) return group;
    return { ...group, types: group.types.filter((type) => [type, TYPE_LABELS[type].en, TYPE_LABELS[type].fr].some((name) => fold(name).includes(needle))) };
  }).filter((group) => group.types.length > 0);
}
