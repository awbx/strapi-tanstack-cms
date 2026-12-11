/**
 * The Ajv instance (JSON Schema 2020-12) shared by validation and
 * conditions, with ajv-formats and our own `time` format (a local time,
 * `HH:MM` or `HH:MM:SS`, which is what time inputs give).
 */
import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';
import * as formatsModule from 'ajv-formats';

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

/** Compiles (cached by the schema's JSON). Throws on an invalid schema. */
export function compile(schema: unknown): ValidateFunction {
  const key = JSON.stringify(schema);
  let validate = compiled.get(key);
  if (!validate) {
    validate = getAjv().compile(schema as object);
    if (compiled.size >= MAX_CACHED) compiled.delete(compiled.keys().next().value as string);
    compiled.set(key, validate);
  }
  return validate;
}
