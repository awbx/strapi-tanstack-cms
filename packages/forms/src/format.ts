/**
 * Answers as text, for people: piping, emails, exports, the admin table and
 * the search text. Choice values become their labels in the form's locale,
 * countries and languages their names (Intl.DisplayNames), composites one line.
 */
import { choiceList } from './fields.ts';
import { defaultText } from './messages.ts';
import type { DataFieldType, JsonSchema, ResolvedForm } from './types.ts';
import { listFields } from './walk.ts';

const MASK = '••••••';

function displayName(type: 'region' | 'language', code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type, fallback: 'code' }).of(code) ?? code;
  } catch {
    return code;
  }
}

export const countryName = (code: string, locale: string) => displayName('region', code, locale);
export const languageName = (code: string, locale: string) => displayName('language', code, locale);

function choiceLabel(schema: JsonSchema | undefined, value: unknown): string {
  const option = (choiceList(schema) ?? []).find((entry) => entry.const === value);
  return option && typeof option.title === 'string' && option.title ? option.title : String(value);
}

function richTextToPlain(node: unknown): string {
  if (typeof node !== 'object' || node === null) return '';
  const { type, text, content } = node as { type?: string; text?: string; content?: unknown[] };
  if (type === 'text') return text ?? '';
  if (type === 'hardBreak') return '\n';
  const inner = Array.isArray(content) ? content.map(richTextToPlain) : [];
  if (type === 'doc' || type === 'bulletList' || type === 'orderedList') return inner.join('\n');
  if (type === 'listItem') return `- ${inner.join(' ')}`;
  return inner.join('');
}

function number(value: unknown, locale: string, options: Intl.NumberFormatOptions = {}): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return value === null || value === undefined ? '' : String(value);
  try {
    return new Intl.NumberFormat(locale, options).format(value);
  } catch {
    return String(value);
  }
}

/** One answer as text. `type` and `schema` are the field's (resolved: titles are strings). */
export function formatAnswer(type: DataFieldType, schema: JsonSchema | undefined, value: unknown, locale: string): string {
  if (value === undefined || value === null || value === '') return '';
  const ext = schema?.['x-cms'] ?? {};
  switch (type) {
    case 'select':
    case 'radio':
    case 'imageChoice':
      if (Array.isArray(value)) return value.map((item) => choiceLabel(schema, item)).join(', ');
      return choiceLabel(schema, value);
    case 'multiSelect':
    case 'checkboxes':
      return Array.isArray(value) ? value.map((item) => choiceLabel(schema, item)).join(', ') : String(value);
    case 'ranking':
      return Array.isArray(value) ? value.map((item, index) => `${index + 1}. ${choiceLabel(schema, item)}`).join(', ') : String(value);
    case 'yesNo': {
      const yes = typeof ext.yesLabel === 'string' && ext.yesLabel ? ext.yesLabel : defaultText('yes', locale);
      const no = typeof ext.noLabel === 'string' && ext.noLabel ? ext.noLabel : defaultText('no', locale);
      return value === true ? yes : value === false ? no : String(value);
    }
    case 'consent':
      return value === true ? defaultText('yes', locale) : defaultText('no', locale);
    case 'country':
      return countryName(String(value), locale);
    case 'language':
      return languageName(String(value), locale);
    case 'fullName': {
      const name = value as { first?: string; last?: string };
      return [name.first, name.last].filter(Boolean).join(' ');
    }
    case 'address': {
      const address = value as Record<string, string | undefined>;
      return [address.line1, address.line2, [address.postalCode, address.city].filter(Boolean).join(' '), address.region, address.country ? countryName(address.country, locale) : '']
        .filter(Boolean)
        .join(', ');
    }
    case 'dateRange': {
      const range = value as { start?: string; end?: string };
      return [range.start, range.end].filter(Boolean).join(' – ');
    }
    case 'mapPin': {
      const point = value as { lat?: number; lng?: number };
      return typeof point.lat === 'number' && typeof point.lng === 'number' ? `${point.lat}, ${point.lng}` : '';
    }
    case 'matrix': {
      if (typeof value !== 'object') return String(value);
      return Object.entries(value as Record<string, unknown>)
        .map(([row, answer]) => {
          const rowSchema = schema?.properties?.[row];
          const rowLabel = typeof rowSchema?.title === 'string' && rowSchema.title ? rowSchema.title : row;
          return `${rowLabel}: ${choiceLabel(rowSchema, answer)}`;
        })
        .join('; ');
    }
    case 'file':
    case 'imageCapture': {
      const count = Array.isArray(value) ? value.length : 1;
      return locale.startsWith('fr') ? `${count} fichier${count > 1 ? 's' : ''}` : `${count} file${count === 1 ? '' : 's'}`;
    }
    case 'signature':
      return locale.startsWith('fr') ? 'Signé' : 'Signed';
    case 'password':
      return MASK;
    case 'richText':
      return richTextToPlain(value).trim();
    case 'currency':
      return number(value, locale, { style: 'currency', currency: typeof ext.currency === 'string' ? ext.currency : 'EUR' });
    case 'percentage':
      return `${number(value, locale)} %`;
    case 'calculated':
      if (ext.display === 'currency') return number(value, locale, { style: 'currency', currency: typeof ext.currency === 'string' ? ext.currency : 'EUR' });
      if (ext.display === 'percentage') return `${number(value, locale)} %`;
      return typeof value === 'number' ? number(value, locale, { maximumFractionDigits: 10 }) : String(value);
    case 'number':
    case 'slider':
    case 'rating':
    case 'scale':
      return typeof value === 'number' ? String(value) : String(value);
    case 'repeater': {
      if (!Array.isArray(value)) return '';
      const items = schema?.items?.properties ?? {};
      return value
        .map((item) =>
          Object.entries(item as Record<string, unknown>)
            .map(([name, answer]) => {
              const child = items[name];
              const label = typeof child?.title === 'string' && child.title ? child.title : name;
              const childType = child?.['x-cms']?.type ?? 'shortText';
              return `${label}: ${formatAnswer(childType as DataFieldType, child, answer, locale)}`;
            })
            .join(', '),
        )
        .join(' | ');
    }
    default:
      return typeof value === 'object' ? JSON.stringify(value) : String(value);
  }
}

export interface AnswerRow {
  /** Field path (`email`, `attendees`). */
  path: string;
  label: string;
  type: DataFieldType;
  value: unknown;
  text: string;
}

/**
 * The top-level fields of a resolved form with their answers as text, in
 * the form's order (repeaters as one entry). What emails and exports list.
 * Passwords are masked.
 */
export function summarizeAnswers(form: ResolvedForm, answers: Record<string, unknown>): AnswerRow[] {
  return listFields(form)
    .filter((field) => !field.parent)
    .map((field) => {
      const value = answers[field.name];
      return {
        path: field.path,
        label: typeof field.schema.title === 'string' && field.schema.title ? field.schema.title : field.name,
        type: field.type,
        value,
        text: formatAnswer(field.type, field.schema, value, form.locale),
      };
    });
}

/**
 * Text to search answers by: every answer as text, one per line, passwords
 * left out. Stored next to the answers (the admin's full-text search).
 */
export function searchText(form: ResolvedForm, answers: Record<string, unknown>): string {
  return summarizeAnswers(form, answers)
    .filter((row) => row.type !== 'password' && row.text)
    .map((row) => row.text)
    .join('\n');
}
