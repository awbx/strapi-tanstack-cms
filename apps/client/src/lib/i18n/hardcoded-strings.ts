/**
 * A cheap check for UI strings written in JSX instead of `t('…')`: text
 * between tags and literal text in the attributes people read (`aria-label`,
 * `title`, `placeholder`, `alt`, a field's `label`/`description`…).
 *
 * A heuristic over the source text (regular expressions, no parser): it
 * finds the common cases, not every one. hardcoded-strings.test.ts runs it
 * over src/; a line that must stay as it is (a brand name, an example)
 * carries `i18n-ignore` in a comment on it or the line above.
 */

export interface HardcodedString {
  line: number
  text: string
}

/** Attributes whose value is read by people (or screen readers). */
const READ_ATTRIBUTES = [
  'aria-label',
  'aria-description',
  'aria-roledescription',
  'title',
  'placeholder',
  'alt',
  'label',
  'description',
  'loadingText',
  'resetLabel',
  'emptyText',
  'submitLabel',
  'text',
  'eyebrow',
  'pendingText',
  'aria-valuetext',
]

const WORD = /\p{L}{2,}/u

/** Text that is not a sentence: code, a number, a symbol, an entity. */
function isProse(text: string) {
  const s = text.trim()
  if (!s || !WORD.test(s)) return false
  // Entities, code-ish leftovers the regex picked up.
  if (/^&\w+;$/.test(s)) return false
  if (/=>|&&|\|\||[;()=]|\?\.|\.\.\./.test(s) && !/\p{L}[.!?…]$/u.test(s)) return false
  // Type members (`onSubmit: Parameters<…>`) between a generic's `>` and `<`.
  if (s.split('\n').some((line) => /^\s*[\w$]+\??:\s/.test(line)) && s.includes('\n')) return false
  if (/^[,&|[\]:]/.test(s)) return false
  // TypeScript between a generic's `>` and a `{` or `<` (`Omit<A, 'b'> & {`).
  if (/^\s*(return|export|interface|extends|implements|case|const|let|function|type|import|as|keyof|typeof)\b|[&|]\s*$|\b(extends|implements)\b/.test(s)) return false
  if (/^\s*[\w$.?]+\s*[,:]/.test(s) && !/\s\p{L}+\s/u.test(s.split(/[,:]/)[1] ?? '')) return false
  return true
}

function lineOf(source: string, index: number) {
  return source.slice(0, index).split('\n').length
}

function ignored(lines: string[], line: number) {
  return /i18n-ignore/.test(lines[line - 1] ?? '') || /i18n-ignore/.test(lines[line - 2] ?? '')
}

/** The hard-coded strings in a .tsx source. */
export function findHardcodedStrings(source: string): HardcodedString[] {
  const found: HardcodedString[] = []
  const lines = source.split('\n')
  const add = (index: number, text: string) => {
    const line = lineOf(source, index)
    if (!ignored(lines, line)) found.push({ line, text: text.trim().replace(/\s+/g, ' ') })
  }

  // Comments out of the way (JSX `{/* … */}` and `// …`), keeping offsets.
  const blank = (s: string) => s.replace(/[^\n]/g, ' ')
  const code = source.replace(/\{\/\*[\s\S]*?\*\/\}|\/\*[\s\S]*?\*\/|(^|[^:'"`])\/\/[^\n]*/g, (m) => blank(m))

  // Text between a tag's `>` and the next `<` or `{`: JSX children.
  const text = />([^<>{}]+)(?=[<{])/g
  for (let m = text.exec(code); m; m = text.exec(code)) {
    const value = m[1]!
    // Generic type arguments and comparisons (`a > b`) are not JSX text.
    const before = code.slice(Math.max(0, m.index - 1), m.index + 1)
    if (/[=-]>/.test(before)) continue
    if (!isProse(value)) continue
    if (/^\s*[\w$.]+\s*$/.test(value) && !/^\s*\p{Lu}/u.test(value)) continue
    add(m.index + 1 + (value.length - value.trimStart().length), value)
  }

  // Literal attribute values: label="Email", aria-label={'Close'}, title={`Page ${n}`}.
  const attr = new RegExp(`\\s(${READ_ATTRIBUTES.join('|')})=(?:"([^"]*)"|\\{'([^']*)'\\}|\\{"([^"]*)"\\}|\\{\`([^\`]*)\`\\})`, 'g')
  for (let m = attr.exec(code); m; m = attr.exec(code)) {
    const value = m[2] ?? m[3] ?? m[4] ?? m[5] ?? ''
    if (!isProse(value.replace(/\$\{[^}]*\}/g, ''))) continue
    add(m.index, `${m[1]}="${value}"`)
  }
  return found
}
