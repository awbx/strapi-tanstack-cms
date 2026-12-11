/**
 * The submissions table's logic: its columns (fixed ones and one per
 * field, from `meta.fields` of GET /forms/forms/:id/submissions), the
 * per-user column preferences (shown, order; kept in localStorage), the
 * filters per field type and the query string they make.
 */

export interface TableField {
  path: string;
  label: string;
  type: string;
  removed: boolean;
  options?: Array<{ value: string; label: string }>;
}

export interface Column {
  id: string;
  label: string;
  /** `field`: an answer (cells[path]). */
  kind: 'fixed' | 'field';
  type?: string;
  removed?: boolean;
  /** The `sort` value of the list route. */
  sort?: { asc: string; desc: string };
}

export const FIXED_COLUMNS: Column[] = [
  { id: 'createdAt', label: 'Received', kind: 'fixed', sort: { asc: 'createdAt:asc', desc: 'createdAt:desc' } },
  { id: 'submissionStatus', label: 'Status', kind: 'fixed', sort: { asc: 'submissionStatus:asc', desc: 'submissionStatus:desc' } },
  { id: 'email', label: 'Email', kind: 'fixed' },
  { id: 'language', label: 'Language', kind: 'fixed' },
  { id: 'version', label: 'Version', kind: 'fixed' },
  { id: 'assignee', label: 'Assignee', kind: 'fixed' },
];

/** Columns shown when the user never chose: received, status, the first four fields, the assignee. */
const DEFAULT_VISIBLE = new Set(['createdAt', 'submissionStatus', 'assignee']);

export const fieldColumnId = (path: string) => `field:${path}`;

export function columnsOf(fields: TableField[]): Column[] {
  const sortable = new Set(['shortText', 'longText', 'email', 'phone', 'url', 'number', 'currency', 'slider', 'percentage', 'date', 'time', 'datetime', 'duration', 'select', 'radio', 'yesNo', 'rating', 'scale', 'country', 'language', 'color', 'consent', 'hidden', 'calculated', 'collection', 'imageChoice']);
  return [
    ...FIXED_COLUMNS,
    ...fields.map((field) => ({
      id: fieldColumnId(field.path),
      label: field.label,
      kind: 'field' as const,
      type: field.type,
      removed: field.removed,
      ...(sortable.has(field.type) ? { sort: { asc: `answers.${field.path}:asc`, desc: `answers.${field.path}:desc` } } : {}),
    })),
  ];
}

export interface ColumnPrefs {
  /** Column ids in the user's order (unknown ones ignored, new ones appended). */
  order: string[];
  hidden: string[];
  shown: string[];
}

export const prefsKey = (formId: number | string, userId: number | string | undefined) => `cms-forms:columns:${userId ?? 'anonymous'}:${formId}`;

export function readPrefs(storage: Pick<Storage, 'getItem'> | undefined, key: string): ColumnPrefs | null {
  try {
    const raw = storage?.getItem(key);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<ColumnPrefs>;
    return { order: Array.isArray(value.order) ? value.order : [], hidden: Array.isArray(value.hidden) ? value.hidden : [], shown: Array.isArray(value.shown) ? value.shown : [] };
  } catch {
    return null;
  }
}

export function writePrefs(storage: Pick<Storage, 'setItem'> | undefined, key: string, prefs: ColumnPrefs) {
  try {
    storage?.setItem(key, JSON.stringify(prefs));
  } catch {
    // Private mode or full storage: the choice lasts for this page only.
  }
}

/** The columns in the user's order, each with whether it is shown. */
export function arrange(columns: Column[], prefs: ColumnPrefs | null): Array<Column & { visible: boolean }> {
  const byId = new Map(columns.map((column) => [column.id, column]));
  const ordered = [...(prefs?.order ?? []).filter((id) => byId.has(id)), ...columns.map((column) => column.id).filter((id) => !(prefs?.order ?? []).includes(id))];
  const fieldIds = columns.filter((column) => column.kind === 'field' && !column.removed).slice(0, 4).map((column) => column.id);
  return ordered.map((id) => {
    const column = byId.get(id)!;
    const defaultVisible = DEFAULT_VISIBLE.has(id) || fieldIds.includes(id);
    const visible = prefs?.hidden.includes(id) ? false : prefs?.shown.includes(id) ? true : defaultVisible;
    return { ...column, visible };
  });
}

export function toggleColumn(arranged: Array<Column & { visible: boolean }>, id: string): ColumnPrefs {
  const next = arranged.map((column) => (column.id === id ? { ...column, visible: !column.visible } : column));
  return prefsOf(next);
}

export function moveColumn(arranged: Array<Column & { visible: boolean }>, id: string, delta: -1 | 1): ColumnPrefs {
  const list = [...arranged];
  const index = list.findIndex((column) => column.id === id);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= list.length) return prefsOf(list);
  [list[index], list[target]] = [list[target], list[index]];
  return prefsOf(list);
}

const prefsOf = (arranged: Array<Column & { visible: boolean }>): ColumnPrefs => ({
  order: arranged.map((column) => column.id),
  hidden: arranged.filter((column) => !column.visible).map((column) => column.id),
  shown: arranged.filter((column) => column.visible).map((column) => column.id),
});

// ─── Filters ─────────────────────────────────────────────────────────────────

/** How a field is filtered: a value picked among the options, yes/no, a number, a date, or typed text (equality, SPEC.md §12). */
export type FilterInput = 'options' | 'boolean' | 'number' | 'date' | 'text' | 'none';

export function filterInput(field: TableField): FilterInput {
  if (field.options?.length) return 'options';
  switch (field.type) {
    case 'yesNo':
    case 'consent':
      return 'boolean';
    case 'number':
    case 'currency':
    case 'slider':
    case 'percentage':
    case 'rating':
    case 'scale':
    case 'calculated':
      return 'number';
    case 'date':
      return 'date';
    case 'file':
    case 'imageCapture':
    case 'signature':
    case 'mapPin':
    case 'matrix':
    case 'repeater':
    case 'richText':
    case 'fullName':
    case 'address':
    case 'dateRange':
      return 'none';
    default:
      return 'text';
  }
}

export interface TableQuery {
  page?: string;
  pageSize?: string;
  submissionStatus?: string;
  q?: string;
  sort?: string;
  from?: string;
  to?: string;
  language?: string;
  assignee?: string;
  version?: string;
  /** `answers[path]=value` filters. */
  answers?: Record<string, string>;
}

const LIST_KEYS = ['page', 'pageSize', 'submissionStatus', 'q', 'sort', 'from', 'to', 'language', 'assignee', 'version'] as const;

/** The list route's query string. `forExport` leaves out the pages. */
export function toSearch(query: TableQuery, { forExport = false } = {}): string {
  const params = new URLSearchParams();
  for (const key of LIST_KEYS) {
    if (forExport && (key === 'page' || key === 'pageSize' || key === 'sort')) continue;
    const value = query[key];
    if (value) params.set(key, value);
  }
  if (!forExport) {
    if (!params.has('page')) params.set('page', '1');
    if (!params.has('pageSize')) params.set('pageSize', '25');
  }
  for (const [path, value] of Object.entries(query.answers ?? {})) if (value !== '') params.set(`answers[${path}]`, value);
  return params.toString();
}

/** The table's state from the page's query string (the reverse of `toSearch`). */
export function parseSearch(search: string | URLSearchParams): TableQuery {
  const params = typeof search === 'string' ? new URLSearchParams(search) : search;
  const query: TableQuery = {};
  for (const key of LIST_KEYS) {
    const value = params.get(key);
    if (value) query[key] = value;
  }
  const answers: Record<string, string> = {};
  for (const [key, value] of params) {
    const match = /^answers\[(.+)\]$/.exec(key);
    if (match && value !== '') answers[match[1]] = value;
  }
  if (Object.keys(answers).length) query.answers = answers;
  return query;
}

/** A per-field filter changed: back to the first page. */
export function withAnswerFilter(query: TableQuery, path: string, value: string): TableQuery {
  const answers = { ...(query.answers ?? {}) };
  if (value === '') delete answers[path];
  else answers[path] = value;
  return { ...query, answers, page: '1' };
}

/** Active filters, for the chips above the table. */
export function activeFilters(query: TableQuery, fields: TableField[]): Array<{ key: string; label: string; value: string }> {
  const chips: Array<{ key: string; label: string; value: string }> = [];
  for (const key of ['submissionStatus', 'language', 'assignee', 'version', 'from', 'to'] as const) if (query[key]) chips.push({ key, label: key, value: query[key]! });
  for (const [path, value] of Object.entries(query.answers ?? {})) {
    if (value === '') continue;
    const field = fields.find((candidate) => candidate.path === path);
    const option = field?.options?.find((candidate) => candidate.value === value);
    chips.push({ key: `answers.${path}`, label: field?.label ?? path, value: option?.label ?? value });
  }
  return chips;
}

/** Without one filter (a chip's key). */
export function withoutFilter(query: TableQuery, key: string): TableQuery {
  if (key.startsWith('answers.')) {
    const answers = { ...(query.answers ?? {}) };
    delete answers[key.slice('answers.'.length)];
    return { ...query, answers, page: '1' };
  }
  return { ...query, [key]: undefined, page: '1' };
}

/** The next sort when a header is clicked: descending first, then ascending, then the default. */
export function nextSort(column: Column, current: string | undefined): string | undefined {
  if (!column.sort) return current;
  if (current === column.sort.desc) return column.sort.asc;
  if (current === column.sort.asc) return undefined;
  return column.sort.desc;
}

// ─── Statistics ──────────────────────────────────────────────────────────────

/** Bars of a per-day chart scaled to a box: x, y, width, height per day. */
export function bars(days: Array<{ day: string; count: number }>, width: number, height: number) {
  const max = Math.max(1, ...days.map((day) => day.count));
  const step = days.length ? width / days.length : width;
  const barWidth = Math.max(1, step * 0.7);
  return days.map((day, index) => {
    const barHeight = (day.count / max) * height;
    return { ...day, x: index * step + (step - barWidth) / 2, y: height - barHeight, width: barWidth, height: barHeight };
  });
}
