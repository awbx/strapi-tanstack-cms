/**
 * One submission's logic (no React): its answers grouped by the step and
 * section of the form version that took them, the answer texts split back
 * into rows (matrix, ranking), a map pin's point and its text, and the previous / next
 * submission of the table (keyboard navigation of the detail page).
 */
import { elementAt, listFields, stepsOf, translate, type FormDefinition, type UISchemaElement } from '@cms/forms';

export interface SummaryRow {
  path: string;
  label: string;
  type: string;
  text: string;
}

export interface AnswerGroup {
  /** Stable key: the step's index and the section's place. */
  key: string;
  /** The step's label (multi-step forms), else empty. */
  step: string;
  /** The section's (Group's) legend, else empty. */
  section: string;
  rows: SummaryRow[];
}

/**
 * The answers in groups: one per step and section, in the form's order.
 * Answers the definition does not place (removed since, or no definition)
 * go in a last group without a title.
 */
export function groupAnswers(summary: SummaryRow[], definition: FormDefinition | null | undefined, locale: string): AnswerGroup[] {
  const where = new Map<string, { step: string; section: string; key: string }>();
  if (definition) {
    const text = (value: unknown) => translate(value as never, locale, definition.defaultLocale);
    const steps = stepsOf(definition.uischema);
    for (const field of listFields(definition)) {
      if (field.parent || !field.elementPath) continue;
      let section = '';
      let sectionPath = '';
      // The nearest Group above the field's Control.
      for (let depth = field.elementPath.length - 1; depth > 0; depth -= 1) {
        const element = elementAt(definition.uischema, field.elementPath.slice(0, depth)) as UISchemaElement | undefined;
        if (element?.type === 'Group') {
          section = text((element as { label?: unknown }).label);
          sectionPath = field.elementPath.slice(0, depth).join('.');
          break;
        }
      }
      const stepIndex = field.step ?? -1;
      where.set(field.path, { step: stepIndex >= 0 ? text(steps[stepIndex]?.label) : '', section, key: `${stepIndex}:${sectionPath}` });
    }
  }
  const groups: AnswerGroup[] = [];
  const rest: SummaryRow[] = [];
  for (const row of summary) {
    const place = where.get(row.path);
    if (!place) {
      rest.push(row);
      continue;
    }
    // Consecutive answers of the same step and section share a card.
    const last = groups[groups.length - 1];
    if (last && last.key.startsWith(`${place.key}#`)) last.rows.push(row);
    else groups.push({ key: `${place.key}#${groups.length}`, step: place.step, section: place.section, rows: [row] });
  }
  if (rest.length) groups.push({ key: 'other', step: '', section: '', rows: rest });
  return groups;
}

/** A matrix answer's text (`Row: answer; Row: answer`) as rows. */
export function matrixRows(text: string): Array<{ row: string; answer: string }> {
  if (!text) return [];
  return text.split('; ').map((line) => {
    const [row, ...rest] = line.split(': ');
    return { row, answer: rest.join(': ') };
  });
}

/** A ranking answer's text (`1. A, 2. B`) as the ordered items. */
export function rankingItems(text: string): string[] {
  if (!text) return [];
  return text.split(/, (?=\d+\. )/).map((item) => item.replace(/^\d+\.\s*/, ''));
}

/** A map pin's point, or null. */
export function mapPoint(value: unknown): { lat: number; lng: number } | null {
  const point = value as { lat?: unknown; lng?: unknown } | null | undefined;
  if (!point || typeof point.lat !== 'number' || typeof point.lng !== 'number' || !Number.isFinite(point.lat) || !Number.isFinite(point.lng)) return null;
  if (Math.abs(point.lat) > 90 || Math.abs(point.lng) > 180) return null;
  return { lat: point.lat, lng: point.lng };
}

/** A point as people read it: `48.85660° N, 2.35220° E`. */
export function pointText(point: { lat: number; lng: number }): string {
  const part = (value: number, positive: string, negative: string) => `${Math.abs(value).toFixed(5)}° ${value >= 0 ? positive : negative}`;
  return `${part(point.lat, 'N', 'S')}, ${part(point.lng, 'E', 'W')}`;
}

/**
 * The previous and next submission of the table around `id`: on the same
 * page, or the first / last of the next / previous page (`page` says which
 * page to look at, `index` which row; -1 is the last row).
 */
export function neighbours(ids: string[], id: string, page: number, pageCount: number): { previous: { page: number; index: number } | null; next: { page: number; index: number } | null } {
  const at = ids.indexOf(id);
  if (at < 0) return { previous: null, next: null };
  const previous = at > 0 ? { page, index: at - 1 } : page > 1 ? { page: page - 1, index: -1 } : null;
  const next = at < ids.length - 1 ? { page, index: at + 1 } : page < pageCount ? { page: page + 1, index: 0 } : null;
  return { previous, next };
}

/** A file size for people (KB under a megabyte). */
export function fileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.ceil(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
