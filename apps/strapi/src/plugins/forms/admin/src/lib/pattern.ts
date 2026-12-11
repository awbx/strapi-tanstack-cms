/**
 * The pattern (regular expression) editor's logic: presets, the checks the
 * server makes (ECMAScript syntax with the `u` flag, as Ajv's
 * `unicodeRegExp`; the ReDoS lint of @cms/forms) with the position of a
 * syntax error, and the test box. JSON Schema patterns are not anchored:
 * `[0-9]{5}` matches "abc12345xyz"; write `^…$` to match the whole answer.
 * Plain data, no React.
 */
import { DEFINITION_LIMITS, unsafePatternReason } from '@cms/forms';

export interface PatternPreset {
  id: string;
  pattern: string;
  /** A value it accepts (shown as the test box's example). */
  example: string;
}

export const PATTERN_PRESETS: PatternPreset[] = [
  { id: 'email', pattern: '^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$', example: 'name@example.com' },
  { id: 'phoneE164', pattern: '^\\+[1-9][0-9]{1,14}$', example: '+33612345678' },
  { id: 'url', pattern: '^https?://[^\\s/$.?#][^\\s]*$', example: 'https://example.com/page' },
  { id: 'postalCodeFr', pattern: '^(?:0[1-9]|[1-8][0-9]|9[0-8])[0-9]{3}$', example: '75011' },
  { id: 'alphanumeric', pattern: '^[A-Za-z0-9]+$', example: 'AB12' },
  { id: 'letters', pattern: "^[\\p{L} '-]+$", example: 'Anne-Sophie' },
  { id: 'digits', pattern: '^[0-9]+$', example: '012345' },
  { id: 'slug', pattern: '^[a-z0-9]+(?:-[a-z0-9]+)*$', example: 'my-event-2026' },
  { id: 'siret', pattern: '^[0-9]{14}$', example: '73282932000074' },
];

/** The preset a pattern is, or "custom". */
export const presetOf = (pattern: string): string => PATTERN_PRESETS.find((preset) => preset.pattern === pattern)?.id ?? (pattern ? 'custom' : '');

export type PatternCheck =
  | { ok: true; anchored: boolean }
  | { ok: false; kind: 'syntax'; message: string; /** 0-based index of the character where the pattern stops making sense. */ position: number }
  | { ok: false; kind: 'unsafe'; message: string }
  | { ok: false; kind: 'length'; limit: number };

const compiles = (source: string) => {
  try {
    new RegExp(source, 'u');
    return true;
  } catch {
    return false;
  }
};

const UNFINISHED = /(\(\?(<[A-Za-z]*|<?[=!:]?)?|\{\d*(,\d*)?|\\[pPu]\{[^}]*|\\[pPkcux]|\\u[0-9a-fA-F]{0,3}|\\x[0-9a-fA-F]?|\\k<[A-Za-z]*)$/;

/**
 * Where a broken pattern goes wrong: the first prefix that cannot be
 * completed by closing its open groups and character class.
 */
function errorPosition(pattern: string): number {
  let depth = 0;
  let inClass = false;
  for (let index = 0; index < pattern.length; index += 1) {
    const c = pattern[index];
    if (c === '\\') {
      index += 1;
    } else if (inClass) {
      if (c === ']') inClass = false;
    } else if (c === '[') inClass = true;
    else if (c === '(') depth += 1;
    else if (c === ')') depth -= 1;
    const prefix = pattern.slice(0, index + 1);
    // Constructs still being written: a group opener, a quantifier, an escape with braces or hex digits.
    if (UNFINISHED.test(prefix)) continue;
    // A trailing backslash is completed by any character.
    const closing = `${prefix.endsWith('\\') && !prefix.endsWith('\\\\') ? 'x' : ''}${inClass ? ']' : ''}${')'.repeat(Math.max(0, depth))}`;
    if (depth < 0 || !compiles(prefix + closing)) return index;
  }
  return Math.max(0, pattern.length - 1);
}

/** The server's verdict on a pattern, with details the editor shows. */
export function checkPattern(pattern: string): PatternCheck {
  if (pattern.length > DEFINITION_LIMITS.maxPattern) return { ok: false, kind: 'length', limit: DEFINITION_LIMITS.maxPattern };
  try {
    new RegExp(pattern, 'u');
  } catch (failure) {
    const message = (failure as Error).message.replace(/^Invalid regular expression: \/.*\/u?: /, '');
    return { ok: false, kind: 'syntax', message, position: errorPosition(pattern) };
  }
  const unsafe = unsafePatternReason(pattern);
  if (unsafe) return { ok: false, kind: 'unsafe', message: unsafe };
  return { ok: true, anchored: pattern.startsWith('^') && pattern.endsWith('$') && !pattern.endsWith('\\$') };
}

/** Whether a test value matches (null when the pattern does not compile). */
export function testPattern(pattern: string, value: string): boolean | null {
  try {
    return new RegExp(pattern, 'u').test(value);
  } catch {
    return null;
  }
}
