/**
 * The forms list's logic, on the list GET /forms/forms returns (every form
 * the user may see, at most 1000): the search (`_q`), the filters popover's
 * `filters[$and]` (status and access, "is" / "is not"), the sort of the
 * table headers (`sort=name:ASC`) and the page, all read from the query
 * string like the Content Manager's list view. Filtering in the browser
 * means typing in the search or changing a filter never refetches.
 */

export interface ListForm {
  id: number;
  name: string;
  slug: string;
  title: string | Record<string, string> | null;
  formStatus: string;
  access: string;
  submissionCount: number;
  lastSubmissionAt: string | null;
  opensAt: string | null;
  closesAt: string | null;
  updatedAt: string;
}

/** A form's slug from its name: lower case ASCII words joined by dashes (at most 100 characters). */
export const slugify = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 100);

/** What the server accepts as a slug. */
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const FILTERABLE = ['formStatus', 'access'] as const;
export type Filterable = (typeof FILTERABLE)[number];

export interface ListFilter {
  name: Filterable;
  operator: '$eq' | '$ne';
  value: string;
}

/** The status and access filters of `filters[$and]` (others, and other operators, are ignored). */
export function readFilters(filters: unknown): ListFilter[] {
  const and = (filters as { $and?: unknown } | undefined)?.$and;
  const entries = Array.isArray(and) ? and : and && typeof and === 'object' ? Object.values(and) : [];
  const out: ListFilter[] = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    for (const [name, condition] of Object.entries(entry as Record<string, unknown>)) {
      if (!(FILTERABLE as readonly string[]).includes(name) || !condition || typeof condition !== 'object') continue;
      for (const [operator, value] of Object.entries(condition as Record<string, unknown>)) {
        if ((operator === '$eq' || operator === '$ne') && typeof value === 'string') out.push({ name: name as Filterable, operator, value });
      }
    }
  }
  return out;
}

const titleText = (title: ListForm['title']) => (title ? (typeof title === 'string' ? title : Object.values(title).join(' ')) : '');

/** The forms matching every word of the search (name, title in any locale, slug) and every filter. */
export function filterForms<T extends ListForm>(forms: T[], { q, filters = [] }: { q?: string | null; filters?: ListFilter[] }): T[] {
  const words = (q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  return forms.filter((form) => {
    for (const filter of filters) {
      const equal = String(form[filter.name]) === filter.value;
      if (filter.operator === '$eq' ? !equal : equal) return false;
    }
    if (!words.length) return true;
    const text = `${form.name} ${form.slug} ${titleText(form.title)}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

export const SORTABLE = ['name', 'formStatus', 'access', 'opensAt', 'submissionCount', 'lastSubmissionAt', 'updatedAt'] as const;
export const DEFAULT_SORT = 'updatedAt:DESC';

/** `name:ASC` → the forms in that order (empty dates last either way, ties by name). Unknown sorts: the default (latest change first). */
export function sortForms<T extends ListForm>(forms: T[], sort: string | null | undefined, displayName: (form: T) => string = (form) => form.name): T[] {
  const [key, order] = (sort || DEFAULT_SORT).split(':');
  const field = (SORTABLE as readonly string[]).includes(key) ? (key as (typeof SORTABLE)[number]) : 'updatedAt';
  const direction = (field === key ? order : 'DESC')?.toUpperCase() === 'DESC' ? -1 : 1;
  const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
  const byName = (a: T, b: T) => collator.compare(displayName(a), displayName(b));
  return [...forms].sort((a, b) => {
    if (field === 'name') return direction * byName(a, b);
    const x = a[field];
    const y = b[field];
    if (x === y || (x == null && y == null)) return byName(a, b);
    if (x == null) return 1;
    if (y == null) return -1;
    const diff = typeof x === 'number' && typeof y === 'number' ? x - y : collator.compare(String(x), String(y));
    return diff === 0 ? byName(a, b) : direction * diff;
  });
}

export interface PageInfo {
  page: number;
  pageSize: number;
  pageCount: number;
  total: number;
}

/** One page of the list; a page past the end shows the last one. */
export function paginate<T>(items: T[], page: unknown, pageSize: unknown, defaultSize = 10): { rows: T[]; pagination: PageInfo } {
  const size = Math.min(100, Math.max(1, Number.parseInt(String(pageSize ?? ''), 10) || defaultSize));
  const pageCount = Math.ceil(items.length / size);
  const current = Math.min(Math.max(1, Number.parseInt(String(page ?? ''), 10) || 1), Math.max(1, pageCount));
  return { rows: items.slice((current - 1) * size, current * size), pagination: { page: current, pageSize: size, pageCount, total: items.length } };
}
