/**
 * The form definition model (SPEC.md §2). A definition is standard JSON
 * Schema 2020-12 (the answers) plus a JSON Forms UI schema (the layout),
 * both extended under `x-cms` keys, with every human text either a plain
 * string or a `Translatable` (`{ en: "…", fr: "…" }`).
 *
 * `resolveForm(definition, locale)` turns it into plain JSON Schema + UI
 * schema for one locale (texts as strings): what the public API serves.
 */

/** A text in one or more locales: `"Hello"` (every locale) or `{ en: "Hello", fr: "Bonjour" }`. */
export type Translatable = string | { [locale: string]: string };

/** Definition format version (`definition.version`). */
export const FORMAT_VERSION = 1;

// ─── JSON Schema ──────────────────────────────────────────────────────────────

/**
 * The subset of JSON Schema 2020-12 definitions use, with translatable
 * `title` / `description` (strings once resolved). Other standard keywords
 * are allowed and passed to Ajv as they are.
 */
export interface JsonSchema {
  $schema?: string;
  $id?: string;
  $ref?: string;
  $defs?: Record<string, JsonSchema>;
  type?: JsonType | JsonType[];
  title?: Translatable;
  description?: Translatable;
  const?: unknown;
  enum?: unknown[];
  default?: unknown;
  readOnly?: boolean;
  // strings
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  format?: string;
  contentMediaType?: string;
  // numbers
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  multipleOf?: number;
  // arrays
  items?: JsonSchema;
  minItems?: number;
  maxItems?: number;
  uniqueItems?: boolean;
  // objects
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: boolean | JsonSchema;
  propertyNames?: JsonSchema;
  // combinators
  oneOf?: JsonSchema[];
  anyOf?: JsonSchema[];
  allOf?: JsonSchema[];
  not?: JsonSchema;
  /** Our extensions (SPEC.md §4). Ignored by other tools. */
  'x-cms'?: SchemaExtension;
  [keyword: string]: unknown;
}

export type JsonType = 'string' | 'number' | 'integer' | 'boolean' | 'object' | 'array' | 'null';

/** `x-cms` on a schema property (a field) or on an option (`oneOf` entry). */
export interface SchemaExtension {
  /** The field type (FIELD_TYPES); decides validation extras, exports and filters. */
  type?: DataFieldType;
  /** Messages per Ajv keyword (`required`, `pattern`, `minimum`, …) replacing the built-in ones. */
  messages?: Record<string, Translatable>;
  /** `select`/`multiSelect`/`radio`/`checkboxes`/`imageChoice`: offer a free "Other…" answer. */
  allowOther?: boolean;
  /** Label of the "Other…" choice. */
  otherLabel?: Translatable;
  /** `select`/`multiSelect`: a search box over the options. */
  searchable?: boolean;
  /** `oneOf` option: its image (`imageChoice`). */
  image?: string;
  /** `oneOf` option: the image's alternative text. */
  alt?: Translatable;
  /** `currency`: ISO 4217 code. */
  currency?: string;
  /** `phone`: the country preselected in the country code picker (ISO 3166-1 alpha-2). */
  defaultCountry?: string;
  /** `password`: digits only (a PIN). Answers are stored hashed, never shown. */
  pin?: boolean;
  /** `scale`: preset 0–10 with NPS wording. */
  nps?: boolean;
  /** `scale` / `slider` / `rating`: labels at both ends. */
  minLabel?: Translatable;
  maxLabel?: Translatable;
  /** `yesNo`: button labels. */
  yesLabel?: Translatable;
  noLabel?: Translatable;
  /** `calculated`: the formula (SPEC.md §7). Recomputed by the server. */
  formula?: string;
  /** `calculated`: how to show the value. */
  display?: 'number' | 'currency' | 'percentage' | 'text';
  /** `file` / `imageCapture` / `signature`: accepted MIME types (`image/*` allowed). */
  accept?: string[];
  /** `file` / `imageCapture` / `signature`: largest file, in bytes. */
  maxFileSize?: number;
  /** `collection`: the option source (a key of the server's allow-list) and what to show. */
  source?: CollectionSource;
  /** `hidden` (and any field): prefill from the URL or the signed-in profile. */
  prefill?: Prefill;
  /** `mapPin`: initial map view. */
  center?: { lat: number; lng: number };
  zoom?: number;
  /** `consent`: the text is the field's title; a link shown with it. */
  link?: { href: string; label?: Translatable };
  /** `repeater`: button labels. */
  addLabel?: Translatable;
  removeLabel?: Translatable;
  /**
   * `date` / `datetime` / `dateRange`: the earliest and latest date answered
   * (both ends of a range): `YYYY-MM-DD`, or relative to the day of the check
   * (`today`, `today+30`, `today-7`, days; UTC on the server). Keywords
   * `minDate` / `maxDate` (custom messages under `messages`).
   */
  minDate?: string;
  maxDate?: string;
  /** `richText` answers: allowed marks (default bold, italic, link). */
  marks?: Array<'bold' | 'italic' | 'underline' | 'link'>;
  [key: string]: unknown;
}

export interface CollectionSource {
  /** A key of the server's allow-list (`FORMS_OPTION_SOURCES`), e.g. `events`. */
  collection: string;
  /** Narrow the entries (equality on whitelisted fields), e.g. `{ category: "workshops" }`. */
  filters?: Record<string, string | number | boolean>;
}

export type Prefill =
  | { param: string }
  | { profile: 'email' | 'firstname' | 'lastname' | 'fullName' | 'phone' | 'username' | 'company' | 'language' };

// ─── UI schema (JSON Forms) ──────────────────────────────────────────────────

export type RuleEffect = 'SHOW' | 'HIDE' | 'ENABLE' | 'DISABLE';

/** A JSON Forms condition (SPEC.md §5). */
export type Condition = SchemaBasedCondition | LeafCondition | ComposedCondition;

export interface SchemaBasedCondition {
  /** JSON pointer-like scope: `#/properties/plan` (relative to the repeater item inside a repeater). */
  scope: string;
  schema: JsonSchema;
  /** true: an absent value fails the condition (JSON Forms default: an absent value is tested as `undefined`, which passes most schemas). */
  failWhenUndefined?: boolean;
}

/** Deprecated in JSON Forms, accepted: `{ scope, expectedValue }`. */
export interface LeafCondition {
  type: 'LEAF';
  scope: string;
  expectedValue: unknown;
}

export interface ComposedCondition {
  type: 'AND' | 'OR';
  conditions: Condition[];
}

export interface Rule {
  effect: RuleEffect;
  condition: Condition;
}

/** `x-cms` on a UI element. */
export interface UIExtension {
  /** Presentation: the field type's own widget unless set (`dropdown` vs `radio` …), or the structure element's kind. */
  widget?: string;
  /** Stable id of the element (steps: the target of skip logic; any element: the builder's handle). */
  id?: string;
  placeholder?: Translatable;
  /** Help under the field (the schema's `description` is shown above). */
  help?: Translatable;
  /** The field is required while this holds (in addition to the schema's `required`). */
  requiredWhen?: Condition;
  /** Step (Category): where "Next" goes. First matching rule wins; none: the next visible step. */
  next?: Array<{ when: Condition; goto: string }>;
  /** Heading level (`heading`), 2–4. */
  level?: number;
  /** `image`: source and alternative text. */
  src?: string;
  alt?: Translatable;
  [key: string]: unknown;
}

interface UIBase {
  rule?: Rule;
  'x-cms'?: UIExtension;
  options?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface ControlElement extends UIBase {
  type: 'Control';
  /** `#/properties/<name>` */
  scope: string;
  /** Overrides the schema's title. Usually left out: the title is the label. */
  label?: Translatable | boolean;
}

export interface LayoutElement extends UIBase {
  type: 'VerticalLayout' | 'HorizontalLayout' | 'Group';
  /** Group: the fieldset's legend. */
  label?: Translatable;
  elements: UISchemaElement[];
}

export interface CategorizationElement extends UIBase {
  type: 'Categorization';
  label?: Translatable;
  elements: CategoryElement[];
}

export interface CategoryElement extends UIBase {
  type: 'Category';
  label?: Translatable;
  elements: UISchemaElement[];
}

/** Text and structure without data (heading, paragraph, image, divider, captcha): `x-cms.widget` says which. */
export interface LabelElement extends UIBase {
  type: 'Label';
  text?: Translatable;
}

export type UISchemaElement = ControlElement | LayoutElement | CategorizationElement | CategoryElement | LabelElement;

// ─── The definition ──────────────────────────────────────────────────────────

/** Form-wide texts and behaviour that are not fields. */
export interface FormSettings {
  submitLabel?: Translatable;
  nextLabel?: Translatable;
  previousLabel?: Translatable;
  /** Steps: how progress shows. */
  progress?: 'steps' | 'bar' | 'none';
  /** Keep answers in the browser between visits (resume on reload). Default true. */
  resume?: boolean;
}

/** What is stored, versioned and edited (the builder and the JSON tab). */
export interface FormDefinition {
  version: typeof FORMAT_VERSION;
  /** Fallback for every text missing in a locale. */
  defaultLocale: string;
  /** Locales the form is written in (the default first). */
  locales: string[];
  /** The answers: `type: "object"`, one property per field. */
  schema: JsonSchema;
  /** The layout. A root `Categorization` makes the form multi-step. */
  uischema: UISchemaElement;
  settings?: FormSettings;
}

/** A definition resolved for one locale: every Translatable is a string. What the public API serves. */
export interface ResolvedForm {
  version: typeof FORMAT_VERSION;
  /** The locale asked for when the form has it, else the default. */
  locale: string;
  defaultLocale: string;
  locales: string[];
  schema: JsonSchema;
  uischema: UISchemaElement;
  settings: { submitLabel: string; nextLabel: string; previousLabel: string; progress: 'steps' | 'bar' | 'none'; resume: boolean };
}

// ─── Field types ─────────────────────────────────────────────────────────────

export const DATA_FIELD_TYPES = [
  'shortText',
  'longText',
  'richText',
  'email',
  'phone',
  'url',
  'password',
  'number',
  'currency',
  'slider',
  'percentage',
  'date',
  'time',
  'datetime',
  'dateRange',
  'duration',
  'select',
  'multiSelect',
  'radio',
  'checkboxes',
  'yesNo',
  'collection',
  'imageChoice',
  'rating',
  'scale',
  'matrix',
  'ranking',
  'fullName',
  'address',
  'country',
  'language',
  'file',
  'imageCapture',
  'signature',
  'mapPin',
  'color',
  'consent',
  'hidden',
  'calculated',
  'repeater',
] as const;
export type DataFieldType = (typeof DATA_FIELD_TYPES)[number];

/** UI-only elements (no answer). `section` is a JSON Forms Group, `step` a Category. */
export const STRUCTURE_TYPES = ['heading', 'paragraph', 'image', 'divider', 'captcha', 'section', 'step'] as const;
export type StructureType = (typeof STRUCTURE_TYPES)[number];

export type FieldType = DataFieldType | StructureType;

/** An option of a choice field (`oneOf` entry). Values are identical across locales. */
export interface ChoiceOption {
  value: string;
  label: Translatable;
  image?: string;
  alt?: Translatable;
}

/**
 * Where an element is in the UI schema: indexes into `elements`, and
 * `"detail"` to enter a repeater Control's `options.detail` layout.
 * `[]` is the root, `[1, 0]` the first element of the root's second element.
 */
export type ElementPath = Array<number | 'detail'>;

/** One field found in a definition (`listFields`). */
export interface FieldInfo {
  /** Data path, dot-separated: `email`, `attendees.name` (inside a repeater: the item's field). */
  path: string;
  /** The property name (last segment). */
  name: string;
  type: DataFieldType;
  /** The schema property (translatable texts as stored). */
  schema: JsonSchema;
  /** The Control that shows it, if any. */
  control?: ControlElement;
  /** Its position in the UI schema (`elementAt`), if shown. */
  elementPath?: ElementPath;
  /** Index of the step that holds it (multi-step forms). */
  step?: number;
  /** Required by the schema (not counting `requiredWhen`). */
  required: boolean;
  /** Set for fields inside a repeater: the repeater's path. */
  parent?: string;
}

/** A validation problem, shaped like Strapi's `details.errors` items. */
export interface FieldError {
  /** Path segments of the answer: `["attendees", "0", "email"]`. Empty: the whole submission. */
  path: string[];
  /** Ajv keyword or our own (`required`, `format`, `file`, `limits`, …). */
  keyword: string;
  /** In the submission's locale. */
  message: string;
  name: 'ValidationError';
}
