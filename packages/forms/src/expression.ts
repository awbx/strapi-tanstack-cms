/**
 * The calculation language (SPEC.md §7): a small, safe expression language
 * for `calculated` fields. Parsed into an AST and interpreted: no `eval`, no
 * `Function`, no property access beyond answer paths, a whitelist of
 * operators and functions, bounded size and depth.
 *
 *   price * quantity + (express ? 25 : 0)
 *   round(sum(attendees.ticket) * 1.2, 2)
 *   if(country == "FR", "Bonjour", "Hello") + " " + fullName.first
 */

export type Value = number | string | boolean | null | Value[];

export type Node =
  | { kind: 'literal'; value: number | string | boolean | null }
  | { kind: 'ref'; path: string[] }
  | { kind: 'unary'; op: '-' | '+' | '!'; arg: Node }
  | { kind: 'binary'; op: BinaryOp; left: Node; right: Node }
  | { kind: 'conditional'; test: Node; then: Node; otherwise: Node }
  | { kind: 'call'; name: string; args: Node[] };

type BinaryOp = '+' | '-' | '*' | '/' | '%' | '==' | '!=' | '<' | '<=' | '>' | '>=' | '&&' | '||';

export const FORMULA_LIMITS = { length: 2000, tokens: 1000, depth: 48, text: 10_000, items: 10_000 } as const;

export class FormulaError extends Error {
  /** Character offset in the formula. */
  readonly position: number;
  constructor(message: string, position: number) {
    super(`${message} (at ${position + 1})`);
    this.name = 'FormulaError';
    this.position = position;
  }
}

// ─── Tokens ──────────────────────────────────────────────────────────────────

type Token =
  | { type: 'number'; value: number; at: number }
  | { type: 'string'; value: string; at: number }
  | { type: 'ident'; value: string; at: number }
  | { type: 'op'; value: string; at: number }
  | { type: 'end'; at: number };

const OPERATORS = ['==', '!=', '<=', '>=', '&&', '||', '+', '-', '*', '/', '%', '<', '>', '!', '?', ':', '(', ')', ',', '.'];
const WORD_OPERATORS = new Map([['and', '&&'], ['or', '||'], ['not', '!']]);

function tokenize(source: string): Token[] {
  if (source.length > FORMULA_LIMITS.length) throw new FormulaError(`Formula longer than ${FORMULA_LIMITS.length} characters`, 0);
  const tokens: Token[] = [];
  let i = 0;
  while (i < source.length) {
    const char = source[i];
    if (/\s/.test(char)) {
      i += 1;
      continue;
    }
    const at = i;
    const last = tokens[tokens.length - 1];
    const afterOperand = last !== undefined && (last.type === 'ident' || last.type === 'number' || (last.type === 'op' && last.value === ')'));
    if (/[0-9]/.test(char) || (char === '.' && !afterOperand && /[0-9]/.test(source[i + 1] ?? ''))) {
      // After a ".", an item index (`attendees.1.ticket`), not a decimal.
      const afterDot = tokens.length > 0 && tokens[tokens.length - 1].type === 'op' && (tokens[tokens.length - 1] as { value: string }).value === '.';
      const match = (afterDot ? /^\d+/ : /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/).exec(source.slice(i))!;
      tokens.push({ type: 'number', value: Number(match[0]), at });
      i += match[0].length;
    } else if (char === '"' || char === "'") {
      let value = '';
      i += 1;
      while (i < source.length && source[i] !== char) {
        if (source[i] === '\\' && i + 1 < source.length) {
          const next = source[i + 1];
          value += next === 'n' ? '\n' : next === 't' ? '\t' : next;
          i += 2;
        } else {
          value += source[i];
          i += 1;
        }
      }
      if (source[i] !== char) throw new FormulaError('Unterminated string', at);
      i += 1;
      tokens.push({ type: 'string', value, at });
    } else if (/[A-Za-z_]/.test(char)) {
      const match = /^[A-Za-z_][A-Za-z0-9_]*/.exec(source.slice(i))!;
      const word = match[0];
      const wordOperator = WORD_OPERATORS.get(word);
      if (wordOperator) tokens.push({ type: 'op', value: wordOperator, at });
      else tokens.push({ type: 'ident', value: word, at });
      i += word.length;
    } else {
      const op = OPERATORS.find((candidate) => source.startsWith(candidate, i));
      if (!op) throw new FormulaError(`Unexpected character "${char}"`, at);
      tokens.push({ type: 'op', value: op, at });
      i += op.length;
    }
    if (tokens.length > FORMULA_LIMITS.tokens) throw new FormulaError('Formula too long', at);
  }
  tokens.push({ type: 'end', at: source.length });
  return tokens;
}

// ─── Parser (precedence climbing) ────────────────────────────────────────────

const FORBIDDEN_SEGMENTS = new Set(['__proto__', 'prototype', 'constructor']);

/** Parses a formula. Throws FormulaError on a syntax error or an unknown function. */
export function parseFormula(source: string): Node {
  const tokens = tokenize(source);
  let pos = 0;
  let depth = 0;
  const peek = () => tokens[pos];
  const isOp = (value: string) => {
    const token = peek();
    return token.type === 'op' && token.value === value;
  };
  const expectOp = (value: string) => {
    if (!isOp(value)) throw new FormulaError(`Expected "${value}"`, peek().at);
    pos += 1;
  };
  const enter = () => {
    depth += 1;
    if (depth > FORMULA_LIMITS.depth) throw new FormulaError('Formula nested too deeply', peek().at);
  };

  function conditional(): Node {
    enter();
    const test = binary(0);
    let node = test;
    if (isOp('?')) {
      pos += 1;
      const then = conditional();
      expectOp(':');
      const otherwise = conditional();
      node = { kind: 'conditional', test, then, otherwise };
    }
    depth -= 1;
    return node;
  }

  const LEVELS: BinaryOp[][] = [['||'], ['&&'], ['==', '!='], ['<', '<=', '>', '>='], ['+', '-'], ['*', '/', '%']];

  function binary(level: number): Node {
    if (level === LEVELS.length) return unary();
    let left = binary(level + 1);
    for (;;) {
      const token = peek();
      if (token.type !== 'op' || !LEVELS[level].includes(token.value as BinaryOp)) return left;
      pos += 1;
      const right = binary(level + 1);
      left = { kind: 'binary', op: token.value as BinaryOp, left, right };
    }
  }

  function unary(): Node {
    const token = peek();
    if (token.type === 'op' && (token.value === '-' || token.value === '+' || token.value === '!')) {
      pos += 1;
      enter();
      const arg = unary();
      depth -= 1;
      return { kind: 'unary', op: token.value, arg };
    }
    return primary();
  }

  function primary(): Node {
    const token = peek();
    if (token.type === 'number') {
      pos += 1;
      return { kind: 'literal', value: token.value };
    }
    if (token.type === 'string') {
      pos += 1;
      return { kind: 'literal', value: token.value };
    }
    if (token.type === 'op' && token.value === '(') {
      pos += 1;
      const inner = conditional();
      expectOp(')');
      return inner;
    }
    if (token.type === 'ident') {
      pos += 1;
      if (token.value === 'true' || token.value === 'false') return { kind: 'literal', value: token.value === 'true' };
      if (token.value === 'null') return { kind: 'literal', value: null };
      if (isOp('(')) {
        const name = token.value;
        if (!Object.prototype.hasOwnProperty.call(FUNCTIONS, name)) throw new FormulaError(`Unknown function "${name}"`, token.at);
        pos += 1;
        const args: Node[] = [];
        if (!isOp(')')) {
          for (;;) {
            args.push(conditional());
            if (isOp(',')) {
              pos += 1;
              continue;
            }
            break;
          }
        }
        expectOp(')');
        const { min, max } = FUNCTIONS[name];
        if (args.length < min || args.length > max) {
          throw new FormulaError(`${name}() takes ${min === max ? min : `${min} to ${max === Infinity ? 'any number of' : max}`} argument${max === 1 ? '' : 's'}`, token.at);
        }
        return { kind: 'call', name, args };
      }
      const path = [token.value];
      while (isOp('.')) {
        pos += 1;
        const next = peek();
        if (next.type === 'ident') path.push(next.value);
        else if (next.type === 'number' && Number.isInteger(next.value)) path.push(String(next.value));
        else throw new FormulaError('Expected a field name after "."', next.at);
        pos += 1;
      }
      for (const segment of path) if (FORBIDDEN_SEGMENTS.has(segment)) throw new FormulaError(`"${segment}" cannot be used`, token.at);
      return { kind: 'ref', path };
    }
    throw new FormulaError(token.type === 'end' ? 'Unexpected end of formula' : `Unexpected "${(token as { value: unknown }).value}"`, token.at);
  }

  const ast = conditional();
  if (peek().type !== 'end') throw new FormulaError(`Unexpected "${(peek() as { value: unknown }).value}"`, peek().at);
  return ast;
}

/** The answer paths a formula reads (`["price"]`, `["attendees", "ticket"]`), deduplicated. */
export function formulaReferences(node: Node): string[][] {
  const found = new Map<string, string[]>();
  const visit = (current: Node) => {
    switch (current.kind) {
      case 'ref':
        found.set(current.path.join('.'), current.path);
        break;
      case 'unary':
        visit(current.arg);
        break;
      case 'binary':
        visit(current.left);
        visit(current.right);
        break;
      case 'conditional':
        visit(current.test);
        visit(current.then);
        visit(current.otherwise);
        break;
      case 'call':
        current.args.forEach(visit);
        break;
      default:
        break;
    }
  };
  visit(node);
  return [...found.values()];
}

// ─── Values ──────────────────────────────────────────────────────────────────

/** Numbers from values: empty → 0, booleans → 1/0, numeric text → its number, anything else → NaN. */
export function toNumber(value: Value | undefined): number {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return /^[-+]?(\d+(\.\d*)?|\.\d+)([eE][-+]?\d+)?$/.test(trimmed) ? Number(trimmed) : NaN;
  }
  return NaN;
}

const clipText = (text: string) => (text.length > FORMULA_LIMITS.text ? text.slice(0, FORMULA_LIMITS.text) : text);

export function toText(value: Value | undefined): string {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return clipText(value.map(toText).filter(Boolean).join(', '));
  if (typeof value === 'number') return Number.isFinite(value) ? String(Math.round(value * 1e10) / 1e10) : '';
  return clipText(String(value));
}

export function truthy(value: Value | undefined): boolean {
  if (Array.isArray(value)) return value.length > 0;
  return value !== null && value !== undefined && value !== '' && value !== 0 && value !== false && !(typeof value === 'number' && Number.isNaN(value));
}

const numeric = (value: Value | undefined) => value !== null && value !== undefined && value !== '' && !Array.isArray(value) && !Number.isNaN(toNumber(value));

function equals(a: Value | undefined, b: Value | undefined): boolean {
  const left = a ?? null;
  const right = b ?? null;
  if (left === null || right === null) return left === right || (left === null && right === '') || (left === '' && right === null);
  if (Array.isArray(left) || Array.isArray(right)) return JSON.stringify(left) === JSON.stringify(right);
  if (typeof left === 'number' || typeof right === 'number') return numeric(left) && numeric(right) && toNumber(left) === toNumber(right);
  return left === right;
}

const finite = (value: number): number | null => (Number.isFinite(value) ? value : null);

/** Every value of nested arrays, flattened (bounded). */
function flatten(values: Value[]): Value[] {
  const out: Value[] = [];
  const add = (value: Value) => {
    if (out.length >= FORMULA_LIMITS.items) return;
    if (Array.isArray(value)) value.forEach(add);
    else out.push(value);
  };
  values.forEach(add);
  return out;
}

const numbersOf = (values: Value[]) => flatten(values).filter((value) => value !== null && value !== '').map(toNumber).filter((value) => !Number.isNaN(value));

function parseDate(value: Value): number | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return null;
  const time = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(time) ? null : time;
}

interface FunctionSpec {
  min: number;
  max: number;
  /** Lazy: receives thunks (only `if` and `coalesce` need it). */
  lazy?: boolean;
  fn: (...args: Value[]) => Value;
}

const DAY = 86_400_000;

/** The whitelist (SPEC.md §7). */
export const FUNCTIONS: Record<string, FunctionSpec> = {
  sum: { min: 1, max: Infinity, fn: (...args) => finite(numbersOf(args).reduce((total, value) => total + value, 0)) },
  avg: {
    min: 1,
    max: Infinity,
    fn: (...args) => {
      const values = numbersOf(args);
      return values.length ? finite(values.reduce((total, value) => total + value, 0) / values.length) : null;
    },
  },
  min: { min: 1, max: Infinity, fn: (...args) => (numbersOf(args).length ? Math.min(...numbersOf(args)) : null) },
  max: { min: 1, max: Infinity, fn: (...args) => (numbersOf(args).length ? Math.max(...numbersOf(args)) : null) },
  count: {
    min: 1,
    max: 1,
    fn: (value) => (Array.isArray(value) ? flatten(value).filter((item) => item !== null && item !== '').length : value === null || value === '' ? 0 : 1),
  },
  round: {
    min: 1,
    max: 2,
    fn: (value, digits = 0) => {
      const places = Math.max(0, Math.min(10, Math.trunc(toNumber(digits))));
      const factor = 10 ** places;
      const number = toNumber(value);
      return finite(Math.round((number + Number.EPSILON * Math.sign(number)) * factor) / factor);
    },
  },
  floor: { min: 1, max: 1, fn: (value) => finite(Math.floor(toNumber(value))) },
  ceil: { min: 1, max: 1, fn: (value) => finite(Math.ceil(toNumber(value))) },
  abs: { min: 1, max: 1, fn: (value) => finite(Math.abs(toNumber(value))) },
  pow: {
    min: 2,
    max: 2,
    fn: (base, exponent) => {
      const power = toNumber(exponent);
      return Math.abs(power) > 100 ? null : finite(toNumber(base) ** power);
    },
  },
  if: { min: 2, max: 3, lazy: true, fn: () => null },
  coalesce: { min: 1, max: Infinity, lazy: true, fn: () => null },
  number: { min: 1, max: 1, fn: (value) => (numeric(value) ? finite(toNumber(value)) : null) },
  text: { min: 1, max: 1, fn: (value) => toText(value) },
  concat: { min: 1, max: Infinity, fn: (...args) => clipText(args.map(toText).join('')) },
  len: { min: 1, max: 1, fn: (value) => (Array.isArray(value) ? value.length : toText(value).length) },
  lower: { min: 1, max: 1, fn: (value) => toText(value).toLowerCase() },
  upper: { min: 1, max: 1, fn: (value) => toText(value).toUpperCase() },
  trim: { min: 1, max: 1, fn: (value) => toText(value).trim() },
  contains: {
    min: 2,
    max: 2,
    fn: (haystack, needle) =>
      Array.isArray(haystack) ? flatten(haystack).some((item) => equals(item, needle)) : toText(haystack).includes(toText(needle)),
  },
  daysBetween: {
    min: 2,
    max: 2,
    fn: (from, to) => {
      const start = parseDate(from);
      const end = parseDate(to);
      return start === null || end === null ? null : Math.round((end - start) / DAY);
    },
  },
  year: {
    min: 1,
    max: 1,
    fn: (value) => {
      const time = parseDate(value);
      return time === null ? null : new Date(time).getUTCFullYear();
    },
  },
  /** Today's date (UTC) as `YYYY-MM-DD`. */
  today: { min: 0, max: 0, fn: () => new Date().toISOString().slice(0, 10) },
};

export type Resolver = (path: string[]) => unknown;

/**
 * A JSON value from the answers as a formula value. An object (a composite
 * answer, a repeater item) reads as `true`: present, but only its parts
 * (`fullName.first`) have values.
 */
function fromAnswer(value: unknown): Value {
  if (value === undefined || value === null) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.slice(0, FORMULA_LIMITS.items).map(fromAnswer);
  return true;
}

/**
 * Reads a path in the answers: own properties only; through an array, the
 * path applies to every item (`attendees.ticket` → every attendee's ticket);
 * a numeric segment picks one item (`attendees.0.ticket`).
 */
export function readPath(data: unknown, path: string[]): unknown {
  let current: unknown = data;
  for (let i = 0; i < path.length; i += 1) {
    const segment = path[i];
    if (FORBIDDEN_SEGMENTS.has(segment)) return undefined;
    if (Array.isArray(current)) {
      if (/^\d+$/.test(segment)) {
        current = current[Number(segment)];
        continue;
      }
      const rest = path.slice(i);
      return current.map((item) => readPath(item, rest));
    }
    if (typeof current !== 'object' || current === null || !Object.prototype.hasOwnProperty.call(current, segment)) return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

/** Evaluates a parsed formula. Never throws on data: bad arithmetic gives null. */
export function evaluate(node: Node, resolve: Resolver): Value {
  switch (node.kind) {
    case 'literal':
      return node.value;
    case 'ref':
      return fromAnswer(resolve(node.path));
    case 'unary': {
      const arg = evaluate(node.arg, resolve);
      if (node.op === '!') return !truthy(arg);
      const number = toNumber(arg);
      return Number.isNaN(number) ? null : node.op === '-' ? -number : number;
    }
    case 'conditional':
      return truthy(evaluate(node.test, resolve)) ? evaluate(node.then, resolve) : evaluate(node.otherwise, resolve);
    case 'call': {
      if (node.name === 'if') {
        return truthy(evaluate(node.args[0], resolve)) ? evaluate(node.args[1], resolve) : node.args[2] ? evaluate(node.args[2], resolve) : null;
      }
      if (node.name === 'coalesce') {
        for (const arg of node.args) {
          const value = evaluate(arg, resolve);
          if (value !== null && value !== '' && !(Array.isArray(value) && value.length === 0)) return value;
        }
        return null;
      }
      return FUNCTIONS[node.name].fn(...node.args.map((arg) => evaluate(arg, resolve)));
    }
    case 'binary': {
      if (node.op === '&&') return truthy(evaluate(node.left, resolve)) && truthy(evaluate(node.right, resolve));
      if (node.op === '||') return truthy(evaluate(node.left, resolve)) || truthy(evaluate(node.right, resolve));
      const left = evaluate(node.left, resolve);
      const right = evaluate(node.right, resolve);
      switch (node.op) {
        case '==':
          return equals(left, right);
        case '!=':
          return !equals(left, right);
        case '<':
        case '<=':
        case '>':
        case '>=': {
          if (left === null || right === null) return false;
          let order: number;
          if (numeric(left) && numeric(right)) order = toNumber(left) - toNumber(right);
          else order = toText(left) < toText(right) ? -1 : toText(left) > toText(right) ? 1 : 0;
          return node.op === '<' ? order < 0 : node.op === '<=' ? order <= 0 : node.op === '>' ? order > 0 : order >= 0;
        }
        case '+':
          if (typeof left === 'string' && !numeric(left)) return clipText(left + toText(right));
          if (typeof right === 'string' && !numeric(right)) return clipText(toText(left) + right);
          return finiteOrNull(toNumber(left) + toNumber(right));
        case '-':
          return finiteOrNull(toNumber(left) - toNumber(right));
        case '*':
          return finiteOrNull(toNumber(left) * toNumber(right));
        case '/':
          return toNumber(right) === 0 ? null : finiteOrNull(toNumber(left) / toNumber(right));
        case '%':
          return toNumber(right) === 0 ? null : finiteOrNull(toNumber(left) % toNumber(right));
        default:
          return null;
      }
    }
    default:
      return null;
  }
}

const finiteOrNull = (value: number) => (Number.isFinite(value) ? value : null);

/** Parses (cached) and evaluates. A formula that does not parse gives null. */
const cache = new Map<string, Node | FormulaError>();
export function compileFormula(source: string): Node {
  let entry = cache.get(source);
  if (!entry) {
    try {
      entry = parseFormula(source);
    } catch (error) {
      entry = error instanceof FormulaError ? error : new FormulaError(String(error), 0);
    }
    if (cache.size > 500) cache.clear();
    cache.set(source, entry);
  }
  if (entry instanceof FormulaError) throw entry;
  return entry;
}

export function evaluateFormula(source: string, data: unknown, scope?: unknown): Value {
  let node: Node;
  try {
    node = compileFormula(source);
  } catch {
    return null;
  }
  // Inside a repeater item, a name is looked up in the item first, then in the whole form.
  const resolve: Resolver = (path) => {
    if (scope !== undefined && typeof scope === 'object' && scope !== null && Object.prototype.hasOwnProperty.call(scope, path[0])) return readPath(scope, path);
    return readPath(data, path);
  };
  return evaluate(node, resolve);
}

/**
 * Renames an answer path in a formula, keeping everything else as written:
 * every reference starting with `from` gets its last `from` segment renamed
 * to `to` (`renameInFormula("price * qty", ["qty"], "quantity")`). A formula
 * that does not parse is returned unchanged.
 */
export function renameInFormula(source: string, from: string[], to: string): string {
  let tokens: Token[];
  try {
    tokens = tokenize(source);
  } catch {
    return source;
  }
  const edits: Array<{ at: number; length: number }> = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token.type !== 'ident') continue;
    const previous = tokens[i - 1];
    if (previous?.type === 'op' && previous.value === '.') continue;
    const next = tokens[i + 1];
    if (next?.type === 'op' && next.value === '(') continue;
    // The chain: ident (. ident|number)*
    const chain: Array<{ value: string; at: number }> = [{ value: token.value, at: token.at }];
    let j = i + 1;
    for (;;) {
      const dot = tokens[j];
      const part = tokens[j + 1];
      if (dot?.type !== 'op' || dot.value !== '.' || !part || (part.type !== 'ident' && part.type !== 'number')) break;
      chain.push({ value: String(part.value), at: part.at });
      j += 2;
    }
    if (chain.length >= from.length && from.every((segment, index) => chain[index].value === segment)) {
      const target = chain[from.length - 1];
      edits.push({ at: target.at, length: target.value.length });
    }
    i = j - 1;
  }
  let out = source;
  for (const edit of edits.sort((a, b) => b.at - a.at)) out = out.slice(0, edit.at) + to + out.slice(edit.at + edit.length);
  return out;
}
