/**
 * `validateSubmission(resolved, answers)` (SPEC.md §8): what the server
 * accepts, and what the site checks before sending (same code, same result).
 *
 * 1. Limits: a plain object, at most `maxBytes` of JSON, `maxDepth` deep,
 *    no `__proto__` / `constructor` / `prototype` keys.
 * 2. Clean-up: strings trimmed, empty answers dropped, values sent for
 *    calculated fields dropped.
 * 3. Until nothing changes: calculated fields computed, conditions
 *    evaluated, answers of hidden fields (and of steps off the path) dropped.
 * 4. Ajv (JSON Schema 2020-12, ajv-formats) with the fields' `required`
 *    replaced by ours: visible fields required by the schema or by
 *    `requiredWhen`.
 * 5. Our checks: date ranges in order, consent given.
 *
 * File references and "dropdown from a collection" answers are listed for
 * the server to check against its storage (`files`, `collections`).
 */
import type { ErrorObject } from 'ajv';

import { compile } from './ajv.ts';
import { formState, type FormState } from './conditions.ts';
import { evaluateFormula, toNumber, toText } from './expression.ts';
import { FILE_TYPES, fieldTypeOf } from './fields.ts';
import { builtInMessage, formatBytes } from './messages.ts';
import type { DataFieldType, FieldError, JsonSchema, ResolvedForm, SchemaExtension } from './types.ts';
import { isObject, listFields } from './walk.ts';

export const SUBMISSION_LIMITS = {
  /** JSON size of the answers. */
  maxBytes: 256 * 1024,
  maxDepth: 16,
  /** Strings without a maxLength of their own. */
  maxString: 10_000,
  /** Items across all arrays. */
  maxItems: 5_000,
} as const;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export interface FileUse {
  /** Data path with indexes: `cv`, `attendees.0.photo`. */
  path: string;
  /** Field path: `attendees.photo`. */
  field: string;
  refs: string[];
  accept: string[];
  maxFileSize?: number;
}

export interface CollectionUse {
  path: string;
  field: string;
  value: string;
  source: NonNullable<SchemaExtension['source']>;
}

export interface ValidationResult {
  ok: boolean;
  /** The answers as they are stored: cleaned, hidden ones dropped, calculations computed. */
  data: Record<string, unknown>;
  errors: FieldError[];
  /** Data paths of answers dropped because their field was hidden. */
  hidden: string[];
  /** Steps on the visitor's path (multi-step forms). */
  steps: number[];
  files: FileUse[];
  collections: CollectionUse[];
  /** Data paths of password fields (the server stores a hash). */
  passwords: string[];
}

export interface ValidateOptions {
  /** Only report errors of the fields of this step (the site's "Next"). */
  step?: number;
  maxBytes?: number;
  /** The day `today` date limits are relative to (`YYYY-MM-DD`); default: the current UTC day. */
  today?: string;
}

/** A date limit (`x-cms.minDate` / `maxDate`): `YYYY-MM-DD`, `today`, `today+N`, `today-N` (days). */
export const DATE_LIMIT = /^(today([+-]\d{1,5})?|\d{4}-\d{2}-\d{2})$/;

/** The day a date limit stands for (`YYYY-MM-DD`), or null when it is not one. */
export function resolveDateLimit(limit: unknown, today: string = new Date().toISOString().slice(0, 10)): string | null {
  if (typeof limit !== 'string' || !DATE_LIMIT.test(limit)) return null;
  if (!limit.startsWith('today')) return limit;
  const offset = Number(limit.slice(5) || 0);
  const day = new Date(`${today}T00:00:00Z`);
  if (Number.isNaN(day.getTime())) return null;
  day.setUTCDate(day.getUTCDate() + offset);
  return day.toISOString().slice(0, 10);
}

const error =(path: string[], keyword: string, message: string): FieldError => ({ path, keyword, message, name: 'ValidationError' });

/** The limits of step 1: returns an error, or null. */
function checkLimits(answers: unknown, maxBytes: number): string | null {
  if (!isObject(answers)) return 'Answers must be an object';
  let json: string;
  try {
    json = JSON.stringify(answers);
  } catch {
    return 'Answers must be JSON';
  }
  if (new TextEncoder().encode(json).length > maxBytes) return `Answers larger than ${maxBytes} bytes`;
  let items = 0;
  const visit = (value: unknown, depth: number): string | null => {
    if (depth > SUBMISSION_LIMITS.maxDepth) return 'Answers nested too deeply';
    if (Array.isArray(value)) {
      items += value.length;
      if (items > SUBMISSION_LIMITS.maxItems) return 'Too many items';
      for (const item of value) {
        const problem = visit(item, depth + 1);
        if (problem) return problem;
      }
    } else if (isObject(value)) {
      for (const key of Object.keys(value)) {
        if (FORBIDDEN_KEYS.has(key)) return `Forbidden key "${key}"`;
        const problem = visit(value[key], depth + 1);
        if (problem) return problem;
      }
    } else if (typeof value === 'string' && value.length > SUBMISSION_LIMITS.maxString * 10) return 'Text too long';
    return null;
  };
  return visit(answers, 0);
}

/** Trims strings and drops empty values (`null`, `""`, empty objects) at every level. */
function normalize(value: unknown): unknown {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) return value.map((item) => normalize(item));
  if (isObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
      const normalized = normalize(child);
      if (normalized === null || normalized === undefined || normalized === '') continue;
      if (isObject(normalized) && Object.keys(normalized).length === 0) continue;
      out[key] = normalized;
    }
    return out;
  }
  return value;
}

/** `normalize` per field: rich text and passwords are kept as typed (spaces matter), repeater items field by field. */
function normalizeFields(data: Record<string, unknown>, container: JsonSchema | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    const fieldSchema = container?.properties && Object.prototype.hasOwnProperty.call(container.properties, key) ? container.properties[key] : undefined;
    const type = fieldTypeOf(fieldSchema);
    let normalized: unknown;
    if (type === 'richText' || type === 'password') normalized = value;
    else if (type === 'repeater' && Array.isArray(value)) normalized = value.map((item) => (isObject(item) ? normalizeFields(item, fieldSchema?.items) : item));
    else normalized = normalize(value);
    if (normalized === null || normalized === undefined || normalized === '') continue;
    if (isObject(normalized) && Object.keys(normalized).length === 0) continue;
    out[key] = normalized;
  }
  return out;
}

/** Fields of the root or of a repeater item, with their types. */
function containerFields(schema: JsonSchema | undefined) {
  return Object.entries(schema?.properties ?? {}).map(([name, child]) => ({ name, schema: child, type: fieldTypeOf(child) }));
}

/** Drops values the visitor may not set: calculated fields (recomputed) at the root and in repeater items. */
function dropCalculated(data: Record<string, unknown>, schema: JsonSchema) {
  for (const field of containerFields(schema)) {
    if (field.type === 'calculated') delete data[field.name];
    else if (field.type === 'repeater' && Array.isArray(data[field.name])) {
      for (const item of data[field.name] as unknown[]) if (isObject(item)) dropCalculated(item, field.schema.items ?? {});
    }
  }
}

/** The value of a calculated field: a number for numeric fields (null if not finite), else text. */
function calculatedValue(schema: JsonSchema, formula: string, root: unknown, scope?: unknown): unknown {
  const result = evaluateFormula(formula, root, scope);
  if (result === null) return undefined;
  const type = Array.isArray(schema.type) ? schema.type[0] : schema.type;
  if (type === 'number' || type === 'integer') {
    const number = toNumber(result as never);
    if (!Number.isFinite(number)) return undefined;
    return type === 'integer' ? Math.round(number) : number;
  }
  if (type === 'boolean') return Boolean(result);
  const text = toText(result as never);
  return text === '' ? undefined : text;
}

/** Computes every calculated field (repeated so fields may use one another; cycles are refused by the lint). */
export function computeCalculations(data: Record<string, unknown>, schema: JsonSchema): Record<string, unknown> {
  const fields = containerFields(schema);
  const passes = fields.length + 1;
  for (let pass = 0; pass < passes; pass += 1) {
    let changed = false;
    const apply = (target: Record<string, unknown>, container: JsonSchema, scope?: Record<string, unknown>) => {
      for (const field of containerFields(container)) {
        if (field.type === 'calculated') {
          const formula = field.schema['x-cms']?.formula;
          if (typeof formula !== 'string') continue;
          const value = calculatedValue(field.schema, formula, data, scope);
          if (JSON.stringify(value) !== JSON.stringify(target[field.name])) {
            changed = true;
            if (value === undefined) delete target[field.name];
            else target[field.name] = value;
          }
        } else if (field.type === 'repeater' && Array.isArray(target[field.name])) {
          for (const item of target[field.name] as unknown[]) if (isObject(item)) apply(item, field.schema.items ?? {}, item);
        }
      }
    };
    apply(data, schema);
    if (!changed) break;
  }
  return data;
}

/** Removes the value at a dotted data path (`attendees.0.email`); true when there was one. */
function removePath(data: Record<string, unknown>, path: string): boolean {
  const parts = path.split('.');
  let current: unknown = data;
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (Array.isArray(current)) current = current[Number(parts[i])];
    else if (isObject(current)) current = current[parts[i]];
    else return false;
  }
  const last = parts[parts.length - 1];
  if (!isObject(current) || !Object.prototype.hasOwnProperty.call(current, last)) return false;
  delete current[last];
  return true;
}

/**
 * Calculations and conditions until stable: hidden answers can neither be
 * stored nor drive another condition. Returns the final state.
 */
export function settle(data: Record<string, unknown>, form: Pick<ResolvedForm, 'schema' | 'uischema'>): { data: Record<string, unknown>; state: FormState; hidden: Set<string> } {
  const dropped = new Set<string>();
  let state = formState(form.schema, form.uischema, data);
  for (let round = 0; round < 10; round += 1) {
    const before = JSON.stringify(data);
    computeCalculations(data, form.schema);
    state = formState(form.schema, form.uischema, data);
    // Deepest paths first, so a repeater item index stays valid.
    for (const path of [...state.hidden].sort((a, b) => b.split('.').length - a.split('.').length)) {
      if (removePath(data, path)) dropped.add(path);
    }
    if (JSON.stringify(data) === before) break;
  }
  return { data, state, hidden: dropped };
}

/** The schema Ajv checks: the fields' own `required` lists removed (ours replace them), at the root and in repeater items. */
function relaxRequired(schema: JsonSchema): JsonSchema {
  const copy: JsonSchema = { ...schema };
  delete copy.required;
  if (copy.properties) {
    copy.properties = Object.fromEntries(
      Object.entries(copy.properties).map(([name, child]) => {
        if (fieldTypeOf(child) === 'repeater' && child.items) return [name, { ...child, items: relaxRequired(child.items) }];
        return [name, child];
      }),
    );
  }
  return copy;
}

const relaxedCache = new WeakMap<JsonSchema, JsonSchema>();
function validationSchema(schema: JsonSchema) {
  let relaxed = relaxedCache.get(schema);
  if (!relaxed) {
    relaxed = relaxRequired(schema);
    relaxedCache.set(schema, relaxed);
  }
  return relaxed;
}

const pointerToPath = (pointer: string) => (pointer ? pointer.slice(1).split('/').map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~')) : []);

/** The field schema at a data path with indexes (`attendees/0/email`). */
function fieldSchemaAt(schema: JsonSchema, path: string[]): JsonSchema | undefined {
  let current: JsonSchema | undefined = schema;
  let field: JsonSchema | undefined;
  for (const segment of path) {
    if (!current) return field;
    if (current.type === 'array' && /^\d+$/.test(segment)) {
      current = current.items;
      continue;
    }
    const next: JsonSchema | undefined = current.properties?.[segment];
    if (!next) return field;
    current = next;
    if (fieldTypeOf(next)) field = next;
  }
  return field;
}

const KEYWORD_RANK: Record<string, number> = { required: 0, type: 1, format: 2, pattern: 3 };
const CHOICE_KEYWORDS = new Set(['oneOf', 'anyOf', 'enum', 'const']);

/** Ajv errors to one message per answer path, in the form's locale (field messages first). */
function mapAjvErrors(errors: ErrorObject[], schema: JsonSchema, locale: string): FieldError[] {
  const byPath = new Map<string, ErrorObject[]>();
  for (const item of errors) {
    if (item.keyword === 'if' || item.keyword === 'then') continue;
    const segments = pointerToPath(item.instancePath);
    if (item.keyword === 'required') segments.push(String((item.params as { missingProperty?: string }).missingProperty ?? ''));
    if (item.keyword === 'additionalProperties') segments.push(String((item.params as { additionalProperty?: string }).additionalProperty ?? ''));
    const key = segments.join('/');
    byPath.set(key, [...(byPath.get(key) ?? []), item]);
  }
  const out: FieldError[] = [];
  for (const [key, list] of byPath) {
    const path = key ? key.split('/') : [];
    const choice = list.some((item) => CHOICE_KEYWORDS.has(item.keyword));
    const best = [...list].sort((a, b) => (KEYWORD_RANK[a.keyword] ?? 5) - (KEYWORD_RANK[b.keyword] ?? 5))[0];
    let keyword = best.keyword;
    if (choice && !['required', 'type', 'additionalProperties'].includes(keyword)) keyword = 'choice';
    const fieldSchema = fieldSchemaAt(schema, path);
    const ext = fieldSchema?.['x-cms'];
    const custom = ext?.messages?.[keyword] ?? (keyword === 'choice' ? ext?.messages?.enum : undefined);
    let message: string;
    if (typeof custom === 'string' && custom) message = custom;
    else if (keyword === 'format') message = builtInMessage(String((best.params as { format?: string }).format), locale);
    else if (keyword === 'pattern' && ext?.type === 'phone') message = builtInMessage('phone', locale);
    else if (keyword === 'pattern' && ext?.type === 'color') message = builtInMessage('color', locale);
    else if (keyword === 'pattern' && (ext?.type === 'file' || ext?.type === 'imageCapture' || ext?.type === 'signature')) message = builtInMessage('file', locale);
    else if (keyword === 'const' && ext?.type === 'consent') message = builtInMessage('consent', locale);
    else message = builtInMessage(keyword, locale, best.params as Record<string, unknown>);
    out.push(error(path, keyword, message));
  }
  return out;
}

const isEmpty = (value: unknown, type: DataFieldType | null) =>
  value === undefined ||
  value === null ||
  value === '' ||
  (Array.isArray(value) && value.length === 0) ||
  (isObject(value) && Object.keys(value).length === 0) ||
  (type === 'consent' && value !== true);

export function validateSubmission(form: ResolvedForm, answers: unknown, options: ValidateOptions = {}): ValidationResult {
  const fail = (message: string): ValidationResult => ({
    ok: false,
    data: {},
    errors: [error([], 'limits', `${builtInMessage('limits', form.locale)} (${message})`)],
    hidden: [],
    steps: [],
    files: [],
    collections: [],
    passwords: [],
  });
  const problem = checkLimits(answers, options.maxBytes ?? SUBMISSION_LIMITS.maxBytes);
  if (problem) return fail(problem);

  const data = normalizeFields(JSON.parse(JSON.stringify(answers)) as Record<string, unknown>, form.schema);
  dropCalculated(data, form.schema);
  const settled = settle(data, form);
  const { state } = settled;

  const errors: FieldError[] = [];
  // Required: by our rules (the schema's lists are relaxed for Ajv).
  for (const field of state.fields.values()) {
    if (!field.required) continue;
    const segments = field.path.split('.');
    let value: unknown = data;
    for (const segment of segments) value = Array.isArray(value) ? value[Number(segment)] : isObject(value) ? value[segment] : undefined;
    const fieldSchema = fieldSchemaAt(form.schema, segments);
    const type = fieldTypeOf(fieldSchema);
    if (isEmpty(value, type)) {
      const custom = fieldSchema?.['x-cms']?.messages?.required;
      const message = typeof custom === 'string' && custom ? custom : builtInMessage(type === 'consent' ? 'consent' : 'required', form.locale);
      errors.push(error(segments, 'required', message));
    }
  }

  const validate = compile(validationSchema(form.schema));
  if (!validate(data)) {
    const requiredPaths = new Set(errors.map((item) => item.path.join('/')));
    for (const item of mapAjvErrors(validate.errors ?? [], form.schema, form.locale)) {
      if (!requiredPaths.has(item.path.join('/'))) errors.push(item);
    }
  }

  // Our checks, and what the server must look up.
  const files: FileUse[] = [];
  const collections: CollectionUse[] = [];
  const passwords: string[] = [];
  const visit = (container: JsonSchema | undefined, target: Record<string, unknown>, prefix: string[], fieldPrefix: string[]) => {
    for (const { name, schema, type } of containerFields(container)) {
      const value = target[name];
      if (value === undefined) continue;
      const path = [...prefix, name];
      const field = [...fieldPrefix, name].join('.');
      const ext = schema['x-cms'] ?? {};
      if ((type === 'date' || type === 'datetime' || type === 'dateRange') && (ext.minDate || ext.maxDate)) {
        const min = resolveDateLimit(ext.minDate, options.today);
        const max = resolveDateLimit(ext.maxDate, options.today);
        const parts: Array<[string | null, unknown]> = type === 'dateRange' ? (isObject(value) ? [['start', value.start], ['end', value.end]] : []) : [[null, value]];
        for (const [part, answer] of parts) {
          if (typeof answer !== 'string' || answer.length < 10) continue;
          const day = answer.slice(0, 10);
          const keyword = min && day < min ? 'minDate' : max && day > max ? 'maxDate' : null;
          const at = part ? [...path, part] : path;
          // One message per answer: a malformed date is already reported.
          if (!keyword || errors.some((item) => item.path.join('/') === at.join('/'))) continue;
          const custom = ext.messages?.[keyword];
          errors.push(error(at, keyword, typeof custom === 'string' && custom ? custom : builtInMessage(keyword, form.locale, { limit: keyword === 'minDate' ? min : max })));
        }
      }
      if (type && FILE_TYPES.has(type)) {
        const refs = (Array.isArray(value) ? value : [value]).filter((ref): ref is string => typeof ref === 'string');
        files.push({ path: path.join('.'), field, refs, accept: ext.accept ?? [], ...(ext.maxFileSize ? { maxFileSize: ext.maxFileSize } : {}) });
      } else if (type === 'collection' && typeof value === 'string' && ext.source) {
        collections.push({ path: path.join('.'), field, value, source: ext.source });
      } else if (type === 'password' && typeof value === 'string') {
        passwords.push(path.join('.'));
      } else if (type === 'dateRange' && isObject(value) && typeof value.start === 'string' && typeof value.end === 'string' && value.end < value.start) {
        const custom = ext.messages?.dateRange;
        errors.push(error([...path, 'end'], 'dateRange', typeof custom === 'string' && custom ? custom : builtInMessage('dateRange', form.locale)));
      } else if (type === 'repeater' && Array.isArray(value)) {
        value.forEach((item, index) => {
          if (isObject(item)) visit(schema.items, item, [...path, String(index)], [...fieldPrefix, name]);
        });
      }
    }
  };
  visit(form.schema, data, [], []);

  let reported = errors;
  if (options.step !== undefined) {
    const inStep = new Set([...state.fields.values()].filter((field) => field.step === options.step).map((field) => field.path.split('.')[0]));
    reported = errors.filter((item) => item.path.length > 0 && inStep.has(item.path[0]));
  }
  return {
    ok: reported.length === 0,
    data,
    errors: reported,
    hidden: [...settled.hidden],
    steps: state.steps,
    files,
    collections,
    passwords,
  };
}

/** Error helper for the server's own checks (files, collections), in the form's locale. */
export function submissionError(form: Pick<ResolvedForm, 'locale' | 'schema'>, path: string, keyword: 'file' | 'fileType' | 'fileSize' | 'collection', params: Record<string, unknown> = {}): FieldError {
  const segments = path.split('.');
  const custom = fieldSchemaAt(form.schema, segments)?.['x-cms']?.messages?.[keyword];
  const shown = keyword === 'fileSize' && typeof params.limit === 'number' ? { ...params, limit: formatBytes(params.limit) } : params;
  return error(segments, keyword, typeof custom === 'string' && custom ? custom : builtInMessage(keyword, form.locale, shown));
}

/** Fields of a resolved form whose answers are files (for the upload route). */
export function fileFields(form: Pick<ResolvedForm, 'schema' | 'uischema'>) {
  return listFields(form).filter((field) => FILE_TYPES.has(field.type));
}
