/**
 * Field types (SPEC.md §4): how each one is written in JSON Schema and in
 * the UI schema, the built-in `$defs` composites, and how a field's type is
 * read back from a schema property (`fieldTypeOf`).
 */
import { COUNTRY_CODES, LANGUAGE_CODES } from './codes.ts';
import type { ChoiceOption, DataFieldType, JsonSchema, SchemaExtension, StructureType, Translatable, UIExtension } from './types.ts';
import { DATA_FIELD_TYPES, STRUCTURE_TYPES } from './types.ts';

/** Field names: a letter, then letters, digits or `_` (64 at most). They are the answers' keys. */
export const FIELD_NAME = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const RESERVED_NAMES = new Set(['constructor', 'prototype', 'toString', 'valueOf', 'hasOwnProperty', 'true', 'false', 'null', 'and', 'or', 'not']);
export const isValidFieldName = (name: string) => FIELD_NAME.test(name) && !RESERVED_NAMES.has(name);

export const isDataFieldType = (value: unknown): value is DataFieldType => typeof value === 'string' && (DATA_FIELD_TYPES as readonly string[]).includes(value);
export const isStructureType = (value: unknown): value is StructureType => typeof value === 'string' && (STRUCTURE_TYPES as readonly string[]).includes(value);

/** File references returned by the upload route: 32 URL-safe characters. */
export const FILE_REF_PATTERN = '^[A-Za-z0-9_-]{32}$';
/** E.164: `+` and 7 to 15 digits. */
export const PHONE_PATTERN = '^\\+[1-9][0-9]{6,14}$';
export const COLOR_PATTERN = '^#[0-9a-fA-F]{6}$';

const DEF = (name: string) => `#/$defs/${name}`;

/** Built-in composites, added to `schema.$defs` when a field uses them (`ensureDefs`). */
export const BUILTIN_DEFS: Record<string, JsonSchema> = {
  'cms.country': { type: 'string', enum: [...COUNTRY_CODES] },
  'cms.language': { type: 'string', enum: [...LANGUAGE_CODES] },
  'cms.fileRef': { type: 'string', pattern: FILE_REF_PATTERN },
  'cms.fullName': {
    type: 'object',
    additionalProperties: false,
    properties: {
      first: { type: 'string', minLength: 1, maxLength: 100, title: { en: 'First name', fr: 'Prénom' } },
      last: { type: 'string', minLength: 1, maxLength: 100, title: { en: 'Last name', fr: 'Nom' } },
    },
    required: ['first', 'last'],
  },
  'cms.address': {
    type: 'object',
    additionalProperties: false,
    properties: {
      line1: { type: 'string', minLength: 1, maxLength: 200, title: { en: 'Address', fr: 'Adresse' } },
      line2: { type: 'string', maxLength: 200, title: { en: 'Address line 2', fr: "Complément d'adresse" } },
      city: { type: 'string', minLength: 1, maxLength: 100, title: { en: 'City', fr: 'Ville' } },
      postalCode: { type: 'string', maxLength: 20, title: { en: 'Postal code', fr: 'Code postal' } },
      region: { type: 'string', maxLength: 100, title: { en: 'State / region', fr: 'Région' } },
      country: { $ref: DEF('cms.country'), title: { en: 'Country', fr: 'Pays' } },
    },
    required: ['line1', 'city', 'country'],
  },
  'cms.geoPoint': {
    type: 'object',
    additionalProperties: false,
    properties: {
      lat: { type: 'number', minimum: -90, maximum: 90 },
      lng: { type: 'number', minimum: -180, maximum: 180 },
    },
    required: ['lat', 'lng'],
  },
  'cms.dateRange': {
    type: 'object',
    additionalProperties: false,
    properties: {
      start: { type: 'string', format: 'date', title: { en: 'From', fr: 'Du' } },
      end: { type: 'string', format: 'date', title: { en: 'To', fr: 'Au' } },
    },
    required: ['start', 'end'],
  },
  // Rich-text answers: a ProseMirror (Tiptap) document limited to paragraphs,
  // lists and a few marks. Never HTML, so nothing to sanitize.
  'cms.richText': {
    type: 'object',
    additionalProperties: false,
    properties: {
      type: { const: 'doc' },
      content: { type: 'array', maxItems: 200, items: { $ref: DEF('cms.richTextNode') } },
    },
    required: ['type'],
  },
  'cms.richTextNode': {
    type: 'object',
    additionalProperties: false,
    properties: {
      type: { enum: ['paragraph', 'bulletList', 'orderedList', 'listItem', 'hardBreak', 'text'] },
      content: { type: 'array', maxItems: 500, items: { $ref: DEF('cms.richTextNode') } },
      text: { type: 'string', maxLength: 10_000 },
      marks: { type: 'array', maxItems: 4, items: { $ref: DEF('cms.richTextMark') } },
    },
    required: ['type'],
  },
  'cms.richTextMark': {
    type: 'object',
    additionalProperties: false,
    properties: {
      type: { enum: ['bold', 'italic', 'underline', 'link'] },
      attrs: {
        type: 'object',
        additionalProperties: false,
        properties: { href: { type: 'string', maxLength: 2000, pattern: '^(https?://|mailto:)' } },
      },
    },
    required: ['type'],
  },
};

/** Built-in defs a def depends on. */
const DEF_DEPENDENCIES: Record<string, string[]> = {
  'cms.address': ['cms.country'],
  'cms.richText': ['cms.richTextNode', 'cms.richTextMark'],
  'cms.richTextNode': ['cms.richTextMark'],
};

/** The built-in defs a schema refers to (`$ref: "#/$defs/cms.*"`), with their dependencies. */
export function builtinDefsUsed(schema: unknown): string[] {
  const used = new Set<string>();
  const add = (name: string) => {
    if (used.has(name) || !BUILTIN_DEFS[name]) return;
    used.add(name);
    (DEF_DEPENDENCIES[name] ?? []).forEach(add);
  };
  const visit = (node: unknown) => {
    if (Array.isArray(node)) node.forEach(visit);
    else if (typeof node === 'object' && node !== null) {
      for (const [key, value] of Object.entries(node)) {
        if (key === '$ref' && typeof value === 'string' && value.startsWith('#/$defs/')) add(value.slice('#/$defs/'.length));
        else if (key !== '$defs') visit(value);
      }
    }
  };
  visit(schema);
  return [...used].sort();
}

/** Adds the built-in `$defs` the schema's properties use (keeps any def already there). */
export function ensureDefs(schema: JsonSchema): JsonSchema {
  const needed = builtinDefsUsed(schema.properties ?? {});
  if (needed.length === 0) return schema;
  const defs = { ...(schema.$defs ?? {}) };
  for (const name of needed) if (!defs[name]) defs[name] = structuredClone(BUILTIN_DEFS[name]);
  return { ...schema, $defs: defs };
}

// ─── Choices ─────────────────────────────────────────────────────────────────

export const CHOICE_TYPES = new Set<DataFieldType>(['select', 'multiSelect', 'radio', 'checkboxes', 'imageChoice', 'ranking']);
export const MULTI_CHOICE_TYPES = new Set<DataFieldType>(['multiSelect', 'checkboxes']);
export const FILE_TYPES = new Set<DataFieldType>(['file', 'imageCapture', 'signature']);

/** `oneOf` entries for options: `{ const, title }` (+ image). */
export function optionsToOneOf(options: ChoiceOption[]): JsonSchema[] {
  return options.map((option) => ({
    const: option.value,
    title: option.label,
    ...(option.image ? { 'x-cms': { image: option.image, ...(option.alt ? { alt: option.alt } : {}) } } : {}),
  }));
}

/** The `oneOf` list of a choice field's schema (single, multiple, with "Other…" or not), or undefined. */
export function choiceList(schema: JsonSchema | undefined): JsonSchema[] | undefined {
  if (!schema) return undefined;
  const target = schema.type === 'array' ? schema.items : schema;
  if (!target) return undefined;
  if (Array.isArray(target.oneOf)) return target.oneOf;
  if (Array.isArray(target.anyOf)) {
    const branch = target.anyOf.find((entry) => Array.isArray(entry.oneOf));
    if (branch) return branch.oneOf;
  }
  if (Array.isArray(target.enum)) return target.enum.map((value) => ({ const: value, title: String(value) }));
  return undefined;
}

/** A choice field's options back as `ChoiceOption`s. */
export function choiceOptions(schema: JsonSchema | undefined): ChoiceOption[] {
  return (choiceList(schema) ?? []).map((entry) => ({
    value: String(entry.const),
    label: (entry.title as Translatable | undefined) ?? String(entry.const),
    ...(entry['x-cms']?.image ? { image: entry['x-cms'].image } : {}),
    ...(entry['x-cms']?.alt ? { alt: entry['x-cms'].alt } : {}),
  }));
}

/** Schema of one choice value: the options, or (with "Other…") the options or free text. */
function choiceValue(options: ChoiceOption[], allowOther: boolean): JsonSchema {
  const oneOf = optionsToOneOf(options);
  if (!allowOther) return { type: 'string', oneOf };
  return { type: 'string', anyOf: [{ oneOf }, { type: 'string', minLength: 1, maxLength: 200 }] };
}

// ─── Creating fields ─────────────────────────────────────────────────────────

export interface FieldOptions {
  label?: Translatable;
  description?: Translatable;
  required?: boolean;
  placeholder?: Translatable;
  help?: Translatable;
  /** Choice fields, ranking. */
  options?: ChoiceOption[];
  allowOther?: boolean;
  searchable?: boolean;
  /** imageChoice: several answers. */
  multiple?: boolean;
  /** Text: lengths. Numbers: bounds. Arrays (multi choices, files, repeater): counts. */
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  step?: number;
  integer?: boolean;
  minItems?: number;
  maxItems?: number;
  currency?: string;
  defaultCountry?: string;
  pin?: boolean;
  nps?: boolean;
  /** matrix: rows (value = the row's key) and columns (the answer values). */
  rows?: ChoiceOption[];
  columns?: ChoiceOption[];
  formula?: string;
  display?: SchemaExtension['display'];
  accept?: string[];
  maxFileSize?: number;
  source?: SchemaExtension['source'];
  prefill?: SchemaExtension['prefill'];
  [key: string]: unknown;
}

export interface CreatedField {
  schema: JsonSchema;
  /** JSON Forms `options` of the Control. */
  uiOptions?: Record<string, unknown>;
  /** `x-cms` of the Control. */
  uiExtension?: UIExtension;
  /** No Control (hidden fields are not shown). */
  noControl?: boolean;
}

export const DEFAULT_MAX_FILE_SIZE = 10 * 1024 * 1024;
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic'];
export const DOCUMENT_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];

const defaultOptions = (): ChoiceOption[] => [
  { value: 'option1', label: { en: 'Option 1', fr: 'Option 1' } },
  { value: 'option2', label: { en: 'Option 2', fr: 'Option 2' } },
];

const clean = <T extends Record<string, unknown>>(object: T): T =>
  Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined)) as T;

/**
 * The schema (and UI bits) of a new field of `type`. `label` becomes the
 * schema's `title`, `description` its `description`.
 */
export function createField(type: DataFieldType, options: FieldOptions = {}): CreatedField {
  // Prefill (URL parameter, profile) applies to any field, not only hidden ones.
  const ext = (extra: SchemaExtension = {}): SchemaExtension => clean({ type, prefill: options.prefill, ...extra });
  const texts = clean({ title: options.label, description: options.description });
  const ui = clean({ placeholder: options.placeholder, help: options.help }) as UIExtension;
  const withUi = (created: CreatedField): CreatedField => ({
    ...created,
    schema: { ...texts, ...created.schema },
    uiExtension: Object.keys({ ...ui, ...(created.uiExtension ?? {}) }).length ? { ...ui, ...(created.uiExtension ?? {}) } : undefined,
  });
  const choices = options.options ?? defaultOptions();

  switch (type) {
    case 'shortText':
      return withUi({ schema: clean({ type: 'string', minLength: options.minLength, maxLength: options.maxLength ?? 200, 'x-cms': ext() }) });
    case 'longText':
      return withUi({ schema: clean({ type: 'string', minLength: options.minLength, maxLength: options.maxLength ?? 5000, 'x-cms': ext() }), uiOptions: { multi: true } });
    case 'richText':
      return withUi({ schema: { $ref: DEF('cms.richText'), 'x-cms': ext() } });
    case 'email':
      return withUi({ schema: { type: 'string', format: 'email', maxLength: 254, 'x-cms': ext() } });
    case 'phone':
      return withUi({ schema: { type: 'string', pattern: PHONE_PATTERN, maxLength: 16, 'x-cms': ext({ defaultCountry: options.defaultCountry }) } });
    case 'url':
      return withUi({ schema: { type: 'string', format: 'uri', pattern: '^https?://', maxLength: 2000, 'x-cms': ext() } });
    case 'password':
      return withUi({
        schema: options.pin
          ? { type: 'string', pattern: '^[0-9]{4,8}$', writeOnly: true, 'x-cms': ext({ pin: true }) }
          : { type: 'string', minLength: options.minLength ?? 8, maxLength: 200, writeOnly: true, 'x-cms': ext() },
        uiOptions: { format: 'password' },
      });
    case 'number':
      return withUi({ schema: clean({ type: options.integer ? 'integer' : 'number', minimum: options.minimum, maximum: options.maximum, multipleOf: options.step, 'x-cms': ext() }) });
    case 'currency':
      return withUi({ schema: clean({ type: 'number', minimum: options.minimum ?? 0, maximum: options.maximum, multipleOf: 0.01, 'x-cms': ext({ currency: options.currency ?? 'EUR' }) }) });
    case 'slider':
      return withUi({
        schema: { type: 'number', minimum: options.minimum ?? 0, maximum: options.maximum ?? 100, multipleOf: options.step ?? 1, default: options.minimum ?? 0, 'x-cms': ext() },
        uiOptions: { slider: true },
      });
    case 'percentage':
      return withUi({ schema: { type: 'number', minimum: 0, maximum: 100, 'x-cms': ext() } });
    case 'date':
      return withUi({ schema: { type: 'string', format: 'date', 'x-cms': ext() } });
    case 'time':
      return withUi({ schema: { type: 'string', format: 'time', 'x-cms': ext() } });
    case 'datetime':
      return withUi({ schema: { type: 'string', format: 'date-time', 'x-cms': ext() } });
    case 'dateRange':
      return withUi({ schema: { $ref: DEF('cms.dateRange'), 'x-cms': ext() } });
    case 'duration':
      return withUi({ schema: { type: 'string', format: 'duration', maxLength: 40, 'x-cms': ext() } });
    case 'select':
    case 'radio':
      return withUi({
        schema: { ...choiceValue(choices, Boolean(options.allowOther)), 'x-cms': ext({ allowOther: options.allowOther || undefined, searchable: options.searchable || undefined }) },
        ...(type === 'radio' ? { uiOptions: { format: 'radio' } } : {}),
      });
    case 'multiSelect':
    case 'checkboxes':
      return withUi({
        schema: clean({
          type: 'array',
          uniqueItems: true,
          minItems: options.minItems,
          maxItems: options.maxItems,
          items: choiceValue(choices, Boolean(options.allowOther)),
          'x-cms': ext({ allowOther: options.allowOther || undefined, searchable: options.searchable || undefined }),
        }),
      });
    case 'imageChoice': {
      const value = choiceValue(choices, false);
      return withUi({
        schema: options.multiple
          ? clean({ type: 'array', uniqueItems: true, minItems: options.minItems, maxItems: options.maxItems, items: value, 'x-cms': ext() })
          : { ...value, 'x-cms': ext() },
      });
    }
    case 'yesNo':
      return withUi({ schema: { type: 'boolean', 'x-cms': ext() } });
    case 'collection':
      return withUi({ schema: { type: 'string', maxLength: 100, 'x-cms': ext({ source: options.source ?? { collection: 'events' }, searchable: true }) } });
    case 'rating':
      return withUi({ schema: { type: 'integer', minimum: 1, maximum: options.maximum ?? 5, 'x-cms': ext() } });
    case 'scale':
      return withUi({
        schema: options.nps
          ? { type: 'integer', minimum: 0, maximum: 10, 'x-cms': ext({ nps: true, minLabel: { en: 'Not at all likely', fr: 'Pas du tout probable' }, maxLabel: { en: 'Extremely likely', fr: 'Très probable' } }) }
          : { type: 'integer', minimum: options.minimum ?? 1, maximum: options.maximum ?? 5, 'x-cms': ext() },
      });
    case 'matrix': {
      const rows = options.rows ?? [
        { value: 'row1', label: { en: 'Row 1', fr: 'Ligne 1' } },
        { value: 'row2', label: { en: 'Row 2', fr: 'Ligne 2' } },
      ];
      const columns = options.columns ?? [
        { value: '1', label: { en: 'Disagree', fr: "Pas d'accord" } },
        { value: '2', label: { en: 'Neutral', fr: 'Neutre' } },
        { value: '3', label: { en: 'Agree', fr: "D'accord" } },
      ];
      return withUi({ schema: matrixSchema(rows, columns, Boolean(options.required), ext()) });
    }
    case 'ranking': {
      const oneOf = optionsToOneOf(choices);
      return withUi({ schema: { type: 'array', uniqueItems: true, minItems: choices.length, maxItems: choices.length, items: { type: 'string', oneOf }, 'x-cms': ext() } });
    }
    case 'fullName':
      return withUi({ schema: { $ref: DEF('cms.fullName'), 'x-cms': ext() } });
    case 'address':
      return withUi({ schema: { $ref: DEF('cms.address'), 'x-cms': ext() } });
    case 'country':
      return withUi({ schema: { $ref: DEF('cms.country'), 'x-cms': ext({ searchable: true }) } });
    case 'language':
      return withUi({ schema: { $ref: DEF('cms.language'), 'x-cms': ext({ searchable: true }) } });
    case 'file':
      return withUi({
        schema: {
          type: 'array',
          items: { $ref: DEF('cms.fileRef') },
          ...(options.minItems ? { minItems: options.minItems } : {}),
          maxItems: options.maxItems ?? 1,
          'x-cms': ext({ accept: options.accept ?? DOCUMENT_TYPES, maxFileSize: options.maxFileSize ?? DEFAULT_MAX_FILE_SIZE }),
        },
      });
    case 'imageCapture':
      return withUi({
        schema: {
          type: 'array',
          items: { $ref: DEF('cms.fileRef') },
          maxItems: options.maxItems ?? 1,
          'x-cms': ext({ accept: options.accept ?? IMAGE_TYPES, maxFileSize: options.maxFileSize ?? DEFAULT_MAX_FILE_SIZE }),
        },
      });
    case 'signature':
      return withUi({ schema: { $ref: DEF('cms.fileRef'), 'x-cms': ext({ accept: ['image/png'], maxFileSize: options.maxFileSize ?? 512 * 1024 }) } });
    case 'mapPin':
      return withUi({ schema: { $ref: DEF('cms.geoPoint'), 'x-cms': ext({ center: { lat: 48.8566, lng: 2.3522 }, zoom: 12 }) } });
    case 'color':
      return withUi({ schema: { type: 'string', pattern: COLOR_PATTERN, 'x-cms': ext() } });
    case 'consent':
      return withUi({ schema: { type: 'boolean', ...(options.required ? { const: true } : {}), 'x-cms': ext() } });
    case 'hidden':
      return { ...withUi({ schema: { type: 'string', maxLength: 1000, 'x-cms': ext({ prefill: options.prefill }) } }), noControl: true };
    case 'calculated':
      return withUi({ schema: { type: 'number', readOnly: true, 'x-cms': ext({ formula: options.formula ?? '0', display: options.display ?? 'number' }) } });
    case 'repeater':
      return withUi({
        schema: clean({
          type: 'array',
          minItems: options.minItems,
          maxItems: options.maxItems ?? 20,
          items: { type: 'object', additionalProperties: false, properties: {}, required: [] },
          'x-cms': ext({ addLabel: { en: 'Add', fr: 'Ajouter' }, removeLabel: { en: 'Remove', fr: 'Retirer' } }),
        }),
        uiOptions: { detail: { type: 'VerticalLayout', elements: [] } },
      });
    default: {
      const never: never = type;
      throw new Error(`Unknown field type ${String(never)}`);
    }
  }
}

/** A matrix: one property per row, each answer one of the columns. */
export function matrixSchema(rows: ChoiceOption[], columns: ChoiceOption[], allRowsRequired: boolean, ext: SchemaExtension): JsonSchema {
  const oneOf = optionsToOneOf(columns);
  return {
    type: 'object',
    additionalProperties: false,
    properties: Object.fromEntries(rows.map((row) => [row.value, { type: 'string', title: row.label, oneOf: structuredClone(oneOf) }])),
    ...(allRowsRequired ? { required: rows.map((row) => row.value) } : {}),
    'x-cms': ext,
  };
}

/**
 * The type of a field from its schema: `x-cms.type` when set, else
 * inferred from standard keywords (definitions written by other tools).
 * Null for a property it cannot read as a field.
 */
export function fieldTypeOf(schema: JsonSchema | undefined): DataFieldType | null {
  if (!schema || typeof schema !== 'object') return null;
  const declared = schema['x-cms']?.type;
  if (isDataFieldType(declared)) return declared;
  if (typeof schema.$ref === 'string') {
    const name = schema.$ref.replace('#/$defs/', '');
    const byDef: Record<string, DataFieldType> = {
      'cms.fullName': 'fullName',
      'cms.address': 'address',
      'cms.country': 'country',
      'cms.language': 'language',
      'cms.geoPoint': 'mapPin',
      'cms.dateRange': 'dateRange',
      'cms.fileRef': 'signature',
      'cms.richText': 'richText',
    };
    return byDef[name] ?? null;
  }
  const type = Array.isArray(schema.type) ? schema.type.find((t) => t !== 'null') : schema.type;
  if (schema.readOnly && (type === 'number' || type === 'integer') && schema['x-cms']?.formula) return 'calculated';
  if (type === 'boolean') return 'yesNo';
  if (type === 'string') {
    if (choiceList(schema)) return 'select';
    switch (schema.format) {
      case 'email':
        return 'email';
      case 'date':
        return 'date';
      case 'time':
        return 'time';
      case 'date-time':
        return 'datetime';
      case 'uri':
        return 'url';
      case 'duration':
        return 'duration';
      default:
        return (schema.maxLength ?? 0) > 500 ? 'longText' : 'shortText';
    }
  }
  if (type === 'number' || type === 'integer') return 'number';
  if (type === 'array') {
    if (schema.items?.type === 'object') return 'repeater';
    if (schema.items?.$ref === DEF('cms.fileRef')) return 'file';
    if (choiceList(schema)) return 'multiSelect';
    return null;
  }
  if (type === 'object' && schema.properties) return 'matrix';
  return null;
}

/** The widget a structure element shows (`x-cms.widget` of a Label, or the layout's type). */
export function structureTypeOf(element: { type?: string; 'x-cms'?: UIExtension }): StructureType | null {
  if (element.type === 'Group') return 'section';
  if (element.type === 'Category') return 'step';
  if (element.type === 'Label') {
    const widget = element['x-cms']?.widget;
    return isStructureType(widget) ? widget : 'paragraph';
  }
  return null;
}
