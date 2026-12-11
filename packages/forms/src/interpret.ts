/**
 * A JSON Schema 2020-12 validator that interprets the schema instead of
 * generating code: Ajv compiles schemas to JavaScript (`new Function`),
 * which a Content-Security-Policy without 'unsafe-eval' forbids (the Strapi
 * admin panel's, for one). `compile` (ajv.ts) falls back to it there, so
 * conditions, the live preview and definition checks still work.
 *
 * It covers the keywords form definitions use (SPEC.md §2, §9) and reports
 * errors in Ajv's shape (`keyword`, `instancePath`, `params`), so
 * `validateSubmission` turns them into the same messages. The server keeps
 * using Ajv: what it says is authoritative.
 */
import { fullFormats } from 'ajv-formats/dist/formats.js';

import { TIME_PATTERN } from './ajv.ts';

export interface InterpretedError {
  keyword: string;
  instancePath: string;
  schemaPath: string;
  params: Record<string, unknown>;
  message?: string;
}

export interface InterpretedValidate {
  (data: unknown): boolean;
  errors?: InterpretedError[] | null;
  schema: unknown;
}

type Schema = Record<string, unknown> | boolean;
type FormatCheck = (value: string) => boolean;

const formatChecks: Record<string, FormatCheck> = {};
for (const name of ['email', 'uri', 'date', 'date-time', 'duration'] as const) {
  const format = (fullFormats as Record<string, unknown>)[name];
  if (format instanceof RegExp) formatChecks[name] = (value) => format.test(value);
  else if (typeof format === 'function') formatChecks[name] = format as FormatCheck;
  else if (format && typeof (format as { validate?: unknown }).validate === 'function') {
    const validate = (format as { validate: unknown }).validate;
    formatChecks[name] = validate instanceof RegExp ? (value) => validate.test(value) : (validate as FormatCheck);
  }
}
formatChecks.time = (value) => TIME_PATTERN.test(value);

const escapePointer = (key: string) => key.replace(/~/g, '~0').replace(/\//g, '~1');

const typeOf = (value: unknown): string => {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number';
  return typeof value;
};

const matchesType = (value: unknown, type: string) => {
  const actual = typeOf(value);
  return actual === type || (type === 'number' && actual === 'integer');
};

const equal = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === (b as unknown[]).length && a.every((item, index) => equal(item, (b as unknown[])[index]));
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => equal((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
};

const length = (text: string) => [...text].length;

const patterns = new Map<string, RegExp>();
function pattern(source: string): RegExp {
  let regex = patterns.get(source);
  if (!regex) {
    regex = new RegExp(source, 'u');
    patterns.set(source, regex);
  }
  return regex;
}

/** `#/$defs/name` (and `#/definitions/name`, `#`) inside the root schema. */
function resolveRef(root: Schema, ref: string): Schema {
  if (!ref.startsWith('#')) throw new Error(`Unsupported $ref "${ref}"`);
  let at: unknown = root;
  for (const part of ref.slice(1).split('/').filter(Boolean)) {
    const key = decodeURIComponent(part).replace(/~1/g, '/').replace(/~0/g, '~');
    at = (at as Record<string, unknown> | undefined)?.[key];
  }
  if (at === undefined) throw new Error(`Cannot resolve $ref "${ref}"`);
  return at as Schema;
}

/** Validates `data`; errors are pushed to `out` (all of them, like Ajv's allErrors). Returns validity. */
function check(root: Schema, schema: Schema, data: unknown, path: string, schemaPath: string, out: InterpretedError[], depth: number): boolean {
  if (schema === true) return true;
  if (schema === false) {
    out.push({ keyword: 'false schema', instancePath: path, schemaPath, params: {} });
    return false;
  }
  if (depth > 64) throw new Error('Schema too deep');
  const s = schema;
  let valid = true;
  const fail = (keyword: string, params: Record<string, unknown> = {}) => {
    out.push({ keyword, instancePath: path, schemaPath: `${schemaPath}/${keyword}`, params });
    valid = false;
  };
  const sub = (child: Schema, value: unknown, childPath: string, childSchemaPath: string, into = out) => check(root, child, value, childPath, childSchemaPath, into, depth + 1);

  if (typeof s.$ref === 'string' && !sub(resolveRef(root, s.$ref), data, path, `${schemaPath}/$ref`)) valid = false;

  if (s.type !== undefined) {
    const types = Array.isArray(s.type) ? (s.type as string[]) : [s.type as string];
    if (!types.some((type) => matchesType(data, type))) {
      fail('type', { type: types.join(',') });
      return false;
    }
  }
  if ('const' in s && !equal(data, s.const)) fail('const', { allowedValue: s.const });
  if (Array.isArray(s.enum) && !s.enum.some((item) => equal(item, data))) fail('enum', { allowedValues: s.enum });

  if (typeof data === 'string') {
    if (typeof s.minLength === 'number' && length(data) < s.minLength) fail('minLength', { limit: s.minLength });
    if (typeof s.maxLength === 'number' && length(data) > s.maxLength) fail('maxLength', { limit: s.maxLength });
    if (typeof s.pattern === 'string' && !pattern(s.pattern).test(data)) fail('pattern', { pattern: s.pattern });
    if (typeof s.format === 'string' && formatChecks[s.format] && !formatChecks[s.format](data)) fail('format', { format: s.format });
  }

  if (typeof data === 'number') {
    if (typeof s.minimum === 'number' && data < s.minimum) fail('minimum', { comparison: '>=', limit: s.minimum });
    if (typeof s.maximum === 'number' && data > s.maximum) fail('maximum', { comparison: '<=', limit: s.maximum });
    if (typeof s.exclusiveMinimum === 'number' && data <= s.exclusiveMinimum) fail('exclusiveMinimum', { comparison: '>', limit: s.exclusiveMinimum });
    if (typeof s.exclusiveMaximum === 'number' && data >= s.exclusiveMaximum) fail('exclusiveMaximum', { comparison: '<', limit: s.exclusiveMaximum });
    if (typeof s.multipleOf === 'number' && s.multipleOf > 0) {
      const ratio = data / s.multipleOf;
      if (Math.abs(Math.round(ratio) - ratio) > 1e-9) fail('multipleOf', { multipleOf: s.multipleOf });
    }
  }

  if (Array.isArray(data)) {
    if (typeof s.minItems === 'number' && data.length < s.minItems) fail('minItems', { limit: s.minItems });
    if (typeof s.maxItems === 'number' && data.length > s.maxItems) fail('maxItems', { limit: s.maxItems });
    if (s.uniqueItems === true) {
      for (let i = 0; i < data.length; i += 1) {
        const j = data.findIndex((other, index) => index > i && equal(other, data[i]));
        if (j > 0) {
          fail('uniqueItems', { i, j });
          break;
        }
      }
    }
    const prefix = Array.isArray(s.prefixItems) ? (s.prefixItems as Schema[]) : [];
    prefix.forEach((item, index) => {
      if (index < data.length && !sub(item, data[index], `${path}/${index}`, `${schemaPath}/prefixItems/${index}`)) valid = false;
    });
    if (s.items !== undefined) {
      for (let index = prefix.length; index < data.length; index += 1) {
        if (!sub(s.items as Schema, data[index], `${path}/${index}`, `${schemaPath}/items`)) valid = false;
      }
    }
    if (s.contains !== undefined) {
      const local: InterpretedError[] = [];
      const count = data.filter((item, index) => sub(s.contains as Schema, item, `${path}/${index}`, `${schemaPath}/contains`, local)).length;
      const min = typeof s.minContains === 'number' ? s.minContains : 1;
      if (count < min || (typeof s.maxContains === 'number' && count > s.maxContains)) {
        out.push(...local);
        fail('contains', { minContains: min });
      }
    }
  }

  if (typeOf(data) === 'object') {
    const object = data as Record<string, unknown>;
    const keys = Object.keys(object);
    if (Array.isArray(s.required)) {
      for (const name of s.required as string[]) if (!(name in object) || object[name] === undefined) fail('required', { missingProperty: name });
    }
    if (typeof s.minProperties === 'number' && keys.length < s.minProperties) fail('minProperties', { limit: s.minProperties });
    if (typeof s.maxProperties === 'number' && keys.length > s.maxProperties) fail('maxProperties', { limit: s.maxProperties });
    const properties = (s.properties ?? {}) as Record<string, Schema>;
    const patternProperties = (s.patternProperties ?? {}) as Record<string, Schema>;
    for (const key of keys) {
      if (object[key] === undefined) continue;
      let known = false;
      if (Object.prototype.hasOwnProperty.call(properties, key)) {
        known = true;
        if (!sub(properties[key], object[key], `${path}/${escapePointer(key)}`, `${schemaPath}/properties/${escapePointer(key)}`)) valid = false;
      }
      for (const [source, child] of Object.entries(patternProperties)) {
        if (pattern(source).test(key)) {
          known = true;
          if (!sub(child, object[key], `${path}/${escapePointer(key)}`, `${schemaPath}/patternProperties`)) valid = false;
        }
      }
      if (!known && s.additionalProperties !== undefined) {
        if (s.additionalProperties === false) fail('additionalProperties', { additionalProperty: key });
        else if (!sub(s.additionalProperties as Schema, object[key], `${path}/${escapePointer(key)}`, `${schemaPath}/additionalProperties`)) valid = false;
      }
    }
    if (s.propertyNames !== undefined) {
      for (const key of keys) if (!sub(s.propertyNames as Schema, key, path, `${schemaPath}/propertyNames`, [])) fail('propertyNames', { propertyName: key });
    }
    if (s.dependentRequired && typeof s.dependentRequired === 'object') {
      for (const [key, needed] of Object.entries(s.dependentRequired as Record<string, string[]>)) {
        if (key in object) for (const name of needed) if (!(name in object)) fail('dependentRequired', { property: key, missingProperty: name, deps: needed.join(', '), depsCount: needed.length });
      }
    }
  }

  if (Array.isArray(s.allOf)) (s.allOf as Schema[]).forEach((child, index) => {
    if (!sub(child, data, path, `${schemaPath}/allOf/${index}`)) valid = false;
  });
  if (Array.isArray(s.anyOf)) {
    const local: InterpretedError[] = [];
    if (!(s.anyOf as Schema[]).some((child, index) => sub(child, data, path, `${schemaPath}/anyOf/${index}`, local))) {
      out.push(...local);
      fail('anyOf');
    }
  }
  if (Array.isArray(s.oneOf)) {
    const local: InterpretedError[] = [];
    const passing = (s.oneOf as Schema[]).map((child, index) => sub(child, data, path, `${schemaPath}/oneOf/${index}`, local)).filter(Boolean).length;
    if (passing !== 1) {
      if (passing === 0) out.push(...local);
      fail('oneOf', { passingSchemas: passing === 0 ? null : passing });
    }
  }
  if (s.not !== undefined && sub(s.not as Schema, data, path, `${schemaPath}/not`, [])) fail('not');
  if (s.if !== undefined) {
    const holds = sub(s.if as Schema, data, path, `${schemaPath}/if`, []);
    const branch = holds ? s.then : s.else;
    if (branch !== undefined && !sub(branch as Schema, data, path, `${schemaPath}/${holds ? 'then' : 'else'}`)) {
      fail('if', { failingKeyword: holds ? 'then' : 'else' });
    }
  }
  return valid;
}

/** An Ajv-like validate function for a schema, without generating code. */
export function interpretSchema(schema: unknown): InterpretedValidate {
  if (typeof schema !== 'boolean' && (typeof schema !== 'object' || schema === null || Array.isArray(schema))) throw new Error('schema must be an object or a boolean');
  const root = schema as Schema;
  const validate = ((data: unknown) => {
    const errors: InterpretedError[] = [];
    const valid = check(root, root, data, '', '#', errors, 0);
    validate.errors = valid ? null : errors;
    return valid;
  }) as InterpretedValidate;
  validate.schema = schema;
  validate.errors = null;
  return validate;
}
