/**
 * The Ajv instance (JSON Schema 2020-12) shared by validation and
 * conditions, with ajv-formats and our own `time` format (a local time,
 * `HH:MM` or `HH:MM:SS`, which is what time inputs give).
 */
import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';
import * as formatsModule from 'ajv-formats';

import { interpretSchema } from './interpret.ts';

type AddFormats = (ajv: Ajv2020, formats: string[]) => Ajv2020;
// ajv-formats is CommonJS: its function is `default` of the namespace in
// Node's ESM, in tsc's CommonJS output (the module has __esModule) and in bundlers.
const formats = formatsModule as unknown as { default: AddFormats | { default: AddFormats } };
const addFormats: AddFormats = typeof formats.default === 'function' ? formats.default : formats.default.default;

export const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d{1,3})?)?$/;

let instance: Ajv2020 | undefined;

export function getAjv(): Ajv2020 {
  if (instance) return instance;
  const ajv = new Ajv2020({
    strict: false,
    allErrors: true,
    allowUnionTypes: true,
    // 19.99 is a multiple of 0.01 (floating point says otherwise).
    multipleOfPrecision: 9,
    // Ajv's own regexes for formats; patterns are written by editors (definition lint caps their length).
    unicodeRegExp: true,
  });
  addFormats(ajv, ['email', 'uri', 'date', 'date-time', 'duration']);
  ajv.addFormat('time', TIME_PATTERN);
  ajv.addKeyword({ keyword: 'x-cms', schemaType: 'object' });
  instance = ajv;
  return ajv;
}

const compiled = new Map<string, ValidateFunction>();
const MAX_CACHED = 200;

let codegen: boolean | undefined;

/**
 * Whether this page may generate code (`new Function`): not under a
 * Content-Security-Policy without 'unsafe-eval', such as the Strapi admin's.
 * There `compile` interprets schemas instead (interpret.ts).
 */
export function canGenerateCode(): boolean {
  if (codegen === undefined) {
    try {
      codegen = new Function('return true')() === true;
    } catch {
      codegen = false;
    }
  }
  return codegen;
}

/** For tests: force the interpreter (false), Ajv (true) or detection (undefined). */
export function setCodegen(value: boolean | undefined) {
  codegen = value;
  compiled.clear();
}

/**
 * Compiles (cached by the schema's JSON) with Ajv, or with the interpreter
 * where code generation is forbidden. Throws on an invalid schema (Ajv only:
 * the interpreter does not check schemas; the server does).
 */
export function compile(schema: unknown): ValidateFunction {
  const key = JSON.stringify(schema);
  let validate = compiled.get(key);
  if (!validate) {
    validate = canGenerateCode() ? getAjv().compile(schema as object) : (interpretSchema(schema) as unknown as ValidateFunction);
    if (compiled.size >= MAX_CACHED) compiled.delete(compiled.keys().next().value as string);
    compiled.set(key, validate);
  }
  return validate;
}
