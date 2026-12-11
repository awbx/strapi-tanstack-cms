/**
 * Editors write `pattern`s that run on every submission (Ajv, the
 * interpreter): a pattern with nested repetition, like `(a+)+$` or
 * `(\w+\s?)*$`, takes exponential time on a crafted answer (ReDoS). The
 * definition lint refuses them with `unsafePatternReason`.
 *
 * The check is the classic "star height" one (as safe-regex): a repeated
 * group (`*`, `+`, `{n,}`, `{n,m}` with m > 1) that contains a repeated part,
 * one of the two unbounded. One common safe shape is allowed: a group that
 * starts with a fixed character none of its repeated parts can match, as in
 * `^[a-z]+(-[a-z]+)*$` (each round must start with `-`). Backreferences are
 * refused too. Anything the parser does not understand is refused.
 */

interface Quantifier {
  min: number;
  max: number;
}

interface Node {
  kind: 'char' | 'class' | 'group' | 'anchor' | 'backref';
  /** The atom's source, without its quantifier (chars and classes). */
  source: string;
  /** Alternatives of a group, each a sequence. */
  alternatives?: Node[][];
  quantifier?: Quantifier;
}

class Unsupported extends Error {}

function parse(pattern: string): Node[][] {
  let at = 0;

  const quantifier = (): Quantifier | undefined => {
    const c = pattern[at];
    let q: Quantifier | undefined;
    if (c === '*') q = { min: 0, max: Infinity };
    else if (c === '+') q = { min: 1, max: Infinity };
    else if (c === '?') q = { min: 0, max: 1 };
    else if (c === '{') {
      const match = /^\{(\d+)(,(\d*))?\}/.exec(pattern.slice(at));
      if (!match) return undefined;
      const min = Number(match[1]);
      const max = match[2] === undefined ? min : match[3] === '' ? Infinity : Number(match[3]);
      at += match[0].length - 1;
      q = { min, max };
    }
    if (!q) return undefined;
    at += 1;
    if (pattern[at] === '?') at += 1; // lazy
    return q;
  };

  const escape = (): Node => {
    const start = at;
    at += 1; // backslash
    const c = pattern[at];
    if (c === undefined) throw new Unsupported('trailing backslash');
    if (/[1-9]/.test(c) || (c === 'k' && pattern[at + 1] === '<')) return { kind: 'backref', source: pattern.slice(start, at + 1) };
    if ((c === 'p' || c === 'P' || c === 'u') && pattern[at + 1] === '{') {
      const end = pattern.indexOf('}', at);
      if (end === -1) throw new Unsupported('escape');
      at = end + 1;
      return { kind: 'class', source: pattern.slice(start, at) };
    }
    if (c === 'u') at += 5;
    else if (c === 'x') at += 3;
    else if (c === 'c') at += 2;
    else at += 1;
    const source = pattern.slice(start, at);
    if (c === 'b' || c === 'B') return { kind: 'anchor', source };
    return { kind: /[dDwWsS]/.test(c) ? 'class' : 'char', source };
  };

  const charClass = (): Node => {
    const start = at;
    at += 1;
    if (pattern[at] === '^') at += 1;
    while (at < pattern.length && pattern[at] !== ']') at += pattern[at] === '\\' ? 2 : 1;
    if (pattern[at] !== ']') throw new Unsupported('unclosed class');
    at += 1;
    return { kind: 'class', source: pattern.slice(start, at) };
  };

  const alternatives = (inGroup: boolean): Node[][] => {
    const all: Node[][] = [[]];
    while (at < pattern.length) {
      const c = pattern[at];
      if (c === ')') {
        if (!inGroup) throw new Unsupported('unbalanced');
        return all;
      }
      if (c === '|') {
        all.push([]);
        at += 1;
        continue;
      }
      let node: Node;
      if (c === '\\') node = escape();
      else if (c === '[') node = charClass();
      else if (c === '(') {
        at += 1;
        if (pattern[at] === '?') {
          const head = /^\?(:|=|!|<=|<!|<[A-Za-z_][A-Za-z0-9_]*>)/.exec(pattern.slice(at));
          if (!head) throw new Unsupported('group');
          at += head[0].length;
        }
        const inner = alternatives(true);
        if (pattern[at] !== ')') throw new Unsupported('unclosed group');
        at += 1;
        node = { kind: 'group', source: '', alternatives: inner };
      } else if (c === '^' || c === '$') {
        at += 1;
        node = { kind: 'anchor', source: c };
      } else if (c === '.') {
        at += 1;
        node = { kind: 'class', source: '.' };
      } else if ('*+?{'.includes(c) && quantifier()) {
        throw new Unsupported('nothing to repeat');
      } else {
        // A literal, by code point.
        const char = String.fromCodePoint(pattern.codePointAt(at)!);
        at += char.length;
        node = { kind: 'char', source: char };
      }
      node.quantifier = quantifier();
      all[all.length - 1].push(node);
    }
    if (inGroup) throw new Unsupported('unclosed group');
    return all;
  };

  return alternatives(false);
}

const repeats = (q: Quantifier | undefined) => !!q && q.max > 1;
const unbounded = (q: Quantifier | undefined) => !!q && q.max === Infinity;

/** Every repeated node inside these alternatives (at any depth). */
function repeatedInside(alternatives: Node[][]): Node[] {
  const found: Node[] = [];
  for (const sequence of alternatives) {
    for (const node of sequence) {
      if (repeats(node.quantifier)) found.push(node);
      if (node.alternatives) found.push(...repeatedInside(node.alternatives));
    }
  }
  return found;
}

/** `(-[a-z]+)*`: one alternative starting with a fixed character none of the repeated parts can match. */
function startsWithSeparator(group: Node, inner: Node[]): boolean {
  if (group.alternatives!.length !== 1) return false;
  const first = group.alternatives![0][0];
  if (!first || first.kind !== 'char' || first.quantifier) return false;
  // A plain character, or an escaped punctuation one (`\.`, `\-`).
  const literal = /^\\[^A-Za-z0-9]$/u.test(first.source) ? first.source.slice(1) : first.source.startsWith('\\') ? null : first.source;
  if (!literal) return false;
  return inner.every((node) => {
    if (node.kind !== 'class' && node.kind !== 'char') return false;
    try {
      return !new RegExp(`^(?:${node.source})$`, 'u').test(literal);
    } catch {
      return false;
    }
  });
}

function nestedRepetition(alternatives: Node[][]): boolean {
  for (const sequence of alternatives) {
    for (const node of sequence) {
      if (!node.alternatives) continue;
      if (repeats(node.quantifier)) {
        const inner = repeatedInside(node.alternatives);
        const risky = inner.filter((child) => unbounded(node.quantifier) || unbounded(child.quantifier));
        if (risky.length && !startsWithSeparator(node, risky)) return true;
      }
      if (nestedRepetition(node.alternatives)) return true;
    }
  }
  return false;
}

function hasBackreference(alternatives: Node[][]): boolean {
  return alternatives.some((sequence) => sequence.some((node) => node.kind === 'backref' || (node.alternatives ? hasBackreference(node.alternatives) : false)));
}

/** Why the pattern may take exponential time, or null when it is safe. */
export function unsafePatternReason(pattern: string): string | null {
  let tree: Node[][];
  try {
    tree = parse(pattern);
  } catch {
    return 'it could not be checked';
  }
  if (hasBackreference(tree)) return 'it uses a backreference';
  if (nestedRepetition(tree)) return 'it repeats a group that repeats (like (a+)+), which can take exponential time';
  return null;
}
