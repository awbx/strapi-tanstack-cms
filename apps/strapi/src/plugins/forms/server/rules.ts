/**
 * The form builder's rules, free of Strapi (no relative imports, only
 * `@cms/forms`): unit tested in rules.test.ts. Availability, the
 * per-form role check, the success action, notification routing and emails,
 * webhook signatures and backoff, spreadsheet-safe cells.
 */
import crypto from 'node:crypto';

import { choiceOptions, evaluateCondition, fieldTypeOf, listFields, pipe, summarizeAnswers, translate, type Condition, type FormDefinition, type ResolvedForm, type Translatable } from '@cms/forms';

// ─── Availability ────────────────────────────────────────────────────────────

export type Availability = 'open' | 'scheduled' | 'closed' | 'full';

export interface FormRow {
  id: number;
  documentId: string;
  slug: string;
  name: string;
  title?: Translatable | null;
  description?: Translatable | null;
  formStatus: 'draft' | 'published' | 'closed';
  access: 'public' | 'signed-in' | 'unlisted';
  accessToken?: string | null;
  opensAt?: string | Date | null;
  closesAt?: string | Date | null;
  maxSubmissions?: number | null;
  submissionCount?: number | null;
  closedMessage?: Translatable | null;
  success?: SuccessSetting | null;
  notifications?: NotificationSettings | null;
  webhooks?: WebhookSetting[] | null;
  duplicates?: 'none' | 'user' | 'email';
  duplicateField?: string | null;
  allowedRoles?: number[] | null;
  retentionDays?: number | null;
  definition: unknown;
  version: number;
  hasChanges?: boolean;
  lastPublishedAt?: string | Date | null;
  createdAt?: string | Date;
  updatedAt?: string | Date;
}

const time = (value: string | Date | null | undefined) => (value ? new Date(value).getTime() : null);

/** Whether a published form takes answers now. */
export function availability(form: Pick<FormRow, 'formStatus' | 'opensAt' | 'closesAt' | 'maxSubmissions' | 'submissionCount'>, now = Date.now()): Availability {
  if (form.formStatus !== 'published') return 'closed';
  const opens = time(form.opensAt);
  const closes = time(form.closesAt);
  if (opens !== null && now < opens) return 'scheduled';
  if (closes !== null && now >= closes) return 'closed';
  if (form.maxSubmissions && (form.submissionCount ?? 0) >= form.maxSubmissions) return 'full';
  return 'open';
}

/** Constant-time comparison of an unlisted form's token. */
export function tokenMatches(expected: string | null | undefined, given: string | null | undefined): boolean {
  if (!expected || !given) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** A fresh secret (unlisted links, webhook secrets, file references): URL-safe, `bytes` of randomness. */
export const randomToken = (bytes = 24) => crypto.randomBytes(bytes).toString('base64url');

/** File references: exactly 32 URL-safe characters (`cms.fileRef`). */
export const fileRef = () => crypto.randomBytes(24).toString('base64url');

/**
 * The upload ticket of POST .../start: `<expires>.<HMAC>` over the form, the
 * visitor's IP hash and the expiry, with a key derived from the server's
 * secret. Uploads need one (no anonymous uploads without a started fill).
 */
export function signStartToken(key: string, formId: number, ipHash: string, expiresAt: number): string {
  const expires = Math.floor(expiresAt / 1000);
  const mac = crypto.createHmac('sha256', key).update(`forms-upload:${formId}:${ipHash}:${expires}`).digest('base64url');
  return `${expires}.${mac}`;
}

export function verifyStartToken(key: string, token: string | null | undefined, formId: number, ipHash: string, now = Date.now()): boolean {
  if (!token || !/^\d{1,12}\.[A-Za-z0-9_-]{43}$/.test(token)) return false;
  const expires = Number(token.split('.')[0]) * 1000;
  if (!(expires > now)) return false;
  return tokenMatches(signStartToken(key, formId, ipHash, expires), token);
}

/** A key for one purpose, derived from a server secret. */
export const deriveKey = (secret: string, purpose: string) => crypto.createHmac('sha256', secret).update(purpose).digest('hex');

// ─── Per-form roles ──────────────────────────────────────────────────────────

export interface AdminUser {
  id: number;
  roles?: Array<{ id: number; code?: string }>;
}

export const SUPER_ADMIN = 'strapi-super-admin';

/** A form with `allowedRoles` is only for those roles (and super admins); without, for every role with the permission. */
export function canSeeForm(user: AdminUser | null | undefined, form: Pick<FormRow, 'allowedRoles'>): boolean {
  if (!user) return false;
  const roles = user.roles ?? [];
  if (roles.some((role) => role.code === SUPER_ADMIN)) return true;
  const allowed = Array.isArray(form.allowedRoles) ? form.allowedRoles : [];
  if (allowed.length === 0) return true;
  return roles.some((role) => allowed.includes(role.id));
}

// ─── After submitting ────────────────────────────────────────────────────────

export interface SuccessSetting {
  type: 'message' | 'redirect' | 'another';
  message?: Translatable;
  url?: string;
  anotherLabel?: Translatable;
}

const DEFAULT_THANKS: Translatable = { en: 'Thank you! Your answers were sent.', fr: 'Merci ! Vos réponses ont bien été envoyées.' };
const DEFAULT_ANOTHER: Translatable = { en: 'Submit another response', fr: 'Envoyer une autre réponse' };

/** A redirect target: an http(s) URL, or a path on the site. Anything else (javascript:, //host) is dropped. */
export function safeRedirect(url: string | undefined): string | null {
  if (!url) return null;
  const value = url.trim();
  if (/^\/(?![/\\])/.test(value)) return value;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

/** The success action in a locale; `answers` given: `{{field}}` piped in (plain text). */
export function successAction(setting: SuccessSetting | null | undefined, form: Pick<ResolvedForm, 'schema' | 'locale' | 'defaultLocale'>, answers?: Record<string, unknown>) {
  const text = (value: Translatable | undefined, fallback: Translatable) => {
    const raw = translate(value ?? fallback, form.locale, form.defaultLocale) || translate(fallback, form.locale, 'en');
    return answers ? pipe(raw, form, answers) : raw;
  };
  const redirect = setting?.type === 'redirect' ? safeRedirect(setting.url) : null;
  if (redirect) return { type: 'redirect' as const, url: redirect };
  if (setting?.type === 'another') {
    return { type: 'another' as const, message: text(setting.message, DEFAULT_THANKS), anotherLabel: text(setting.anotherLabel, DEFAULT_ANOTHER) };
  }
  return { type: 'message' as const, message: text(setting?.message, DEFAULT_THANKS) };
}

// ─── Notifications ───────────────────────────────────────────────────────────

export interface StaffRoute {
  /** Fixed addresses: admin users who may read this form's submissions (checked on save and on send). */
  to?: string[];
  /**
   * Or routed by an answer: a select or radio field (`toField`). Its option
   * values map to staff addresses (`toMap`, stored with the form, never sent
   * to the site), or, without `toMap`, are themselves the addresses. A
   * visitor only picks an option: they never type the address.
   */
  toField?: string;
  toMap?: Record<string, string[]>;
  /** No longer used (was: send to an email field's typed address): accepted and dropped on save. */
  toFieldTrusted?: boolean;
  /** Only when this condition holds on the answers (@cms/forms condition). */
  when?: Condition;
}

export interface NotificationSettings {
  staff?: StaffRoute[];
  confirmation?: {
    enabled?: boolean;
    /** The email field to write to (default: the first email field). */
    emailField?: string;
    subject?: Translatable;
    /** Plain text with `{{field}}` piping; the answers are listed after it when `includeAnswers`. */
    body?: Translatable;
    includeAnswers?: boolean;
    /**
     * Also pipe and list what the visitor typed (text, email, names,
     * addresses, "Other…" answers). Off by default: anyone can make the site
     * send their own words to any address they type (spam, phishing).
     */
    includeFreeText?: boolean;
  };
}

const EMAIL = /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[^\s@<>()",;]+$/;
export const isEmail = (value: unknown): value is string => typeof value === 'string' && value.length <= 254 && EMAIL.test(value);

/** Field types a staff route may follow: one option of a fixed list. */
export const ROUTING_TYPES = new Set(['select', 'radio']);

type SchemaOnly = Pick<ResolvedForm, 'schema'>;
const topField = (form: SchemaOnly, name: string | undefined) => (name ? form.schema.properties?.[name] : undefined);

/** The option values of a top-level select or radio field (null when `name` is not one). */
export function routingOptions(form: SchemaOnly, name: string | undefined): string[] | null {
  const schema = topField(form, name);
  if (!schema || !ROUTING_TYPES.has(fieldTypeOf(schema) ?? '')) return null;
  return choiceOptions(schema).map((option) => option.value);
}

/** A route's `toField` options: their addresses (`toMap`), or the option values when there is no map. */
const mappedAddresses = (route: StaffRoute, form?: SchemaOnly): string[] => {
  if (route.toMap && Object.keys(route.toMap).length) return Object.values(route.toMap).flat();
  return route.toField && form ? (routingOptions(form, route.toField) ?? []) : [];
};

/** Every address a staff route may send to (fixed ones and those of its options), lower-cased. */
export function routeAddresses(route: StaffRoute, form?: SchemaOnly): string[] {
  const all = [...(route.to ?? []), ...mappedAddresses(route, form)];
  return [...new Set(all.map((address) => String(address).trim().toLowerCase()).filter(Boolean))];
}

/** What is wrong with the staff routes for this definition (`path` under `notifications`). */
export function routingProblems(settings: NotificationSettings | null | undefined, form: SchemaOnly): Array<{ path: string[]; message: string }> {
  const problems: Array<{ path: string[]; message: string }> = [];
  (settings?.staff ?? []).forEach((route, index) => {
    const at = ['staff', String(index)];
    for (const address of routeAddresses({ to: route.to, toMap: route.toMap })) if (!isEmail(address)) problems.push({ path: [...at, 'to'], message: `"${address}" is not an email address` });
    if (route.toField === undefined) {
      if (route.toMap && Object.keys(route.toMap).length) problems.push({ path: [...at, 'toMap'], message: 'Choose the field the addresses follow' });
      return;
    }
    const options = routingOptions(form, route.toField);
    if (!options) {
      problems.push({ path: [...at, 'toField'], message: 'Only a select or radio field can route notifications (a visitor must never type the address)' });
      return;
    }
    const map = route.toMap ?? {};
    // Without a map, the option values must be the addresses themselves.
    if (!Object.keys(map).length && (!options.length || !options.every(isEmail))) problems.push({ path: [...at, 'toMap'], message: 'Give the addresses of at least one option' });
    for (const key of Object.keys(map)) {
      if (!options.includes(key)) problems.push({ path: [...at, 'toMap', key], message: `"${key}" is not an option of this field` });
    }
  });
  return problems;
}

/**
 * Every staff address this submission goes to (routes whose condition
 * holds), deduplicated. `toField` routes only follow a select or radio of
 * `form` (its option's `toMap` addresses, or the option value itself when
 * it is an address and there is no map): never an address typed by the
 * visitor, whatever older settings say. The caller still keeps only admin
 * users who may read the form.
 */
export function staffRecipients(settings: NotificationSettings | null | undefined, answers: Record<string, unknown>, form?: SchemaOnly): string[] {
  const out = new Set<string>();
  for (const route of settings?.staff ?? []) {
    if (route.when && !evaluateCondition(route.when, answers)) continue;
    for (const address of route.to ?? []) if (isEmail(address.trim())) out.add(address.trim().toLowerCase());
    if (route.toField && form) {
      const options = routingOptions(form, route.toField);
      const value = answers[route.toField];
      if (!options || typeof value !== 'string' || !options.includes(value)) continue;
      const map = route.toMap ?? {};
      const addresses = Object.keys(map).length ? (Object.prototype.hasOwnProperty.call(map, value) ? map[value] : []) : [value];
      for (const address of addresses ?? []) if (isEmail(address.trim())) out.add(address.trim().toLowerCase());
    }
  }
  return [...out];
}

/** Types whose answers are checked values (numbers, dates, codes), not text the visitor wrote. */
const CLOSED_TYPES = new Set(['number', 'currency', 'slider', 'percentage', 'date', 'time', 'datetime', 'dateRange', 'duration', 'yesNo', 'rating', 'scale', 'consent', 'country', 'language']);
const CHOICE_TYPES = new Set(['select', 'radio', 'multiSelect', 'checkboxes', 'imageChoice', 'ranking']);

/**
 * The answers without anything the visitor typed: top-level answers of
 * closed types, choices only when they are options of the field (no
 * "Other…" text), numeric calculations. What a confirmation may repeat
 * by default.
 */
export function closedAnswers(form: SchemaOnly, answers: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, schema] of Object.entries(form.schema.properties ?? {})) {
    const value = answers[name];
    if (value === undefined) continue;
    const type = fieldTypeOf(schema) ?? '';
    if (CLOSED_TYPES.has(type)) out[name] = value;
    else if (type === 'calculated' && typeof value === 'number') out[name] = value;
    else if (CHOICE_TYPES.has(type)) {
      const options = new Set(choiceOptions(schema).map((option) => option.value));
      if (Array.isArray(value)) {
        const kept = value.filter((item) => typeof item === 'string' && options.has(item));
        if (kept.length) out[name] = kept;
      } else if (typeof value === 'string' && options.has(value)) out[name] = value;
    }
  }
  return out;
}

/**
 * Password and PIN answers (stored hashed) left out (`replacement`
 * undefined: webhooks) or replaced (`"set"`: the admin), in repeaters too.
 */
export function maskPasswords(form: SchemaOnly, answers: Record<string, unknown>, replacement?: string): Record<string, unknown> {
  const visit = (properties: Record<string, unknown> | undefined, value: Record<string, unknown>): Record<string, unknown> => {
    const out: Record<string, unknown> = { ...value };
    for (const [name, schema] of Object.entries(properties ?? {})) {
      if (!(name in out)) continue;
      const type = fieldTypeOf(schema as never);
      if (type === 'password') {
        if (replacement === undefined) delete out[name];
        else if (out[name] !== null && out[name] !== '') out[name] = replacement;
      } else if (type === 'repeater' && Array.isArray(out[name])) {
        const items = (schema as { items?: { properties?: Record<string, unknown> } }).items?.properties;
        out[name] = (out[name] as unknown[]).map((item) => (item && typeof item === 'object' && !Array.isArray(item) ? visit(items, item as Record<string, unknown>) : item));
      }
    }
    return out;
  };
  return visit(form.schema.properties as Record<string, unknown> | undefined, answers ?? {});
}

const oneLine = (value: string, max: number) => {
  const flat = value.replace(/[\p{Cc}\s]+/gu, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};
const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
/** The HTML part: the text escaped, as typed (nothing a visitor wrote becomes markup or a link). */
export const htmlOf = (text: string) => `<pre style="font-family: inherit; white-space: pre-wrap; margin: 0">${escapeHtml(text)}</pre>`;

function answerLines(form: ResolvedForm, answers: Record<string, unknown>): string[] {
  return summarizeAnswers(form, answers)
    .filter((row) => row.type !== 'password' && row.text !== '')
    .flatMap((row) => {
      const [first, ...rest] = row.text.split('\n');
      return [`${row.label}: ${first}`, ...rest.map((line) => `  ${line}`)];
    });
}

/** The team's email: a summary of the answers and the admin link. */
export function staffEmail(input: { formName: string; form: ResolvedForm; answers: Record<string, unknown>; submissionId: string; adminUrl?: string; sourcePage?: string | null }) {
  const lines = [
    `New submission of "${oneLine(input.formName, 120)}".`,
    '',
    ...answerLines(input.form, input.answers),
    '',
    ...(input.sourcePage ? [`Page: ${input.sourcePage}`] : []),
    `Language: ${input.form.locale}`,
    ...(input.adminUrl ? ['', `In the admin: ${input.adminUrl}`] : []),
  ];
  const text = lines.join('\n');
  return { subject: `[Form] ${oneLine(input.formName, 80)}`, text, html: htmlOf(text) };
}

const DEFAULT_SUBJECT: Translatable = { en: 'We received your answers', fr: 'Nous avons bien reçu vos réponses' };
const DEFAULT_BODY: Translatable = {
  en: 'Hello,\n\nThank you: we received your answers to "{{form}}".\n\nIf you did not fill in this form, you can ignore this email.',
  fr: 'Bonjour,\n\nMerci : nous avons bien reçu vos réponses au formulaire « {{form}} ».\n\nSi vous n’avez pas rempli ce formulaire, vous pouvez ignorer ce message.',
};

/**
 * The submitter's confirmation, in the language they filled the form in.
 * The text is the editor's, sent as plain text (and escaped HTML). Only
 * checked answers (choices, numbers, dates) are piped in and listed, unless
 * the editor opted in to `includeFreeText`: a visitor can make the site
 * send whatever they type to the address they type.
 */
export function confirmationEmail(settings: NotificationSettings['confirmation'], input: { form: ResolvedForm; title: string; answers: Record<string, unknown> }) {
  const answers = settings?.includeFreeText ? input.answers : closedAnswers(input.form, input.answers);
  const subject = oneLine(pipe(translate(settings?.subject ?? DEFAULT_SUBJECT, input.form.locale, input.form.defaultLocale) || translate(DEFAULT_SUBJECT, input.form.locale, 'en'), input.form, answers), 150);
  const template = translate(settings?.body ?? DEFAULT_BODY, input.form.locale, input.form.defaultLocale) || translate(DEFAULT_BODY, input.form.locale, 'en');
  const body = pipe(template.replace(/\{\{\s*form\s*\}\}/g, input.title.replace(/\{\{/g, '{ {')), input.form, answers);
  const lines = [body, ...(settings?.includeAnswers ? ['', ...answerLines(input.form, answers)] : [])];
  const text = lines.join('\n');
  return { subject, text, html: htmlOf(text) };
}

/** The first email field's answer (the submitter's address), lower-cased. */
export function submitterEmail(form: ResolvedForm, answers: Record<string, unknown>, field?: string | null): string | null {
  const rows = summarizeAnswers(form, answers);
  const row = field ? rows.find((candidate) => candidate.path === field) : rows.find((candidate) => candidate.type === 'email' && isEmail(candidate.value));
  return row && isEmail(row.value) ? row.value.toLowerCase() : null;
}

// ─── Webhooks ────────────────────────────────────────────────────────────────

export interface WebhookSetting {
  id: string;
  url: string;
  secret: string;
  enabled?: boolean;
}

/**
 * `X-CMS-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">`
 * with the webhook's secret. Receivers recompute it and refuse a `t` older
 * than a few minutes (replays).
 */
export function signWebhook(secret: string, body: string, timestamp = Math.floor(Date.now() / 1000)): string {
  const digest = crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  return `t=${timestamp},v1=${digest}`;
}

export function verifyWebhook(secret: string, body: string, header: string, toleranceSeconds = 300, now = Math.floor(Date.now() / 1000)): boolean {
  const parts = Object.fromEntries(header.split(',').map((part) => part.split('=', 2) as [string, string]));
  const timestamp = Number(parts.t);
  if (!Number.isInteger(timestamp) || Math.abs(now - timestamp) > toleranceSeconds || !parts.v1) return false;
  const expected = signWebhook(secret, body, timestamp).split('v1=')[1];
  const a = Buffer.from(expected);
  const b = Buffer.from(parts.v1);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Seconds before retry n (1-based): 30 s, 1 min, 2, 4, 8, … at most 1 h, with ±10 % jitter. */
export function webhookBackoff(attempt: number, random = Math.random): number {
  const base = Math.min(3600, 30 * 2 ** Math.max(0, attempt - 1));
  return Math.round(base * (0.9 + random() * 0.2));
}

// ─── Exports ─────────────────────────────────────────────────────────────────

/**
 * A spreadsheet-safe cell: a leading `=`, `+`, `-`, `@`, tab or carriage
 * return gets a `'` so Excel and LibreOffice do not run it as a formula.
 */
export function safeCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = value instanceof Date ? value.toISOString() : String(value);
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

export function csvCell(value: unknown): string {
  const text = safeCell(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const csvLine = (cells: unknown[]) => `${cells.map(csvCell).join(',')}\r\n`;

const xmlEscape = (value: string) =>
  value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** One worksheet row (inline strings; numbers as numbers). */
export function xlsxRow(index: number, cells: unknown[]): string {
  const columns = cells.map((cell, column) => {
    const ref = `${columnName(column)}${index}`;
    if (typeof cell === 'number' && Number.isFinite(cell)) return `<c r="${ref}"><v>${cell}</v></c>`;
    const text = safeCell(cell).slice(0, 32_767);
    return text === '' ? '' : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(text)}</t></is></c>`;
  });
  return `<row r="${index}">${columns.join('')}</row>`;
}

export function columnName(index: number): string {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

export const XLSX_PARTS = {
  '[Content_Types].xml':
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
  '_rels/.rels':
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
  'xl/workbook.xml':
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Submissions" sheetId="1" r:id="rId1"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels':
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
};

export const SHEET_START = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>';
export const SHEET_END = '</sheetData></worksheet>';

// ─── Statistics ──────────────────────────────────────────────────────────────

/** `count` per UTC day from `from` to `to` (inclusive), zeros included. */
export function perDay(rows: Array<{ day: string; count: number }>, from: Date, to: Date): Array<{ day: string; count: number }> {
  const byDay = new Map<string, number>();
  for (const row of rows) byDay.set(row.day, (byDay.get(row.day) ?? 0) + row.count);
  const out: Array<{ day: string; count: number }> = [];
  for (let at = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()); at <= to.getTime(); at += 86_400_000) {
    const day = new Date(at).toISOString().slice(0, 10);
    out.push({ day, count: byDay.get(day) ?? 0 });
  }
  return out;
}

/** Submissions over starts (0 to 1), null without starts. */
export const completionRate = (starts: number, submissions: number) => (starts > 0 ? Math.min(1, submissions / starts) : null);

// ─── Personal data export ────────────────────────────────────────────────────

/** How password answers are stored (services/submissions.ts): `scrypt$<salt>$<hash>`. */
const PASSWORD_HASH = /^scrypt\$[^$]+\$[^$]+$/;

function dropHashes(value: unknown): unknown {
  if (Array.isArray(value)) return value.filter((item) => !(typeof item === 'string' && PASSWORD_HASH.test(item))).map(dropHashes);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, inner]) => !(typeof inner === 'string' && PASSWORD_HASH.test(inner)))
        .map(([key, inner]) => [key, dropHashes(inner)]),
    );
  }
  return value;
}

/**
 * The answers for a person's data export: without the password fields of
 * the definition, nor any stored password hash elsewhere (repeaters, a form
 * version no longer at hand). A hash is not the person's data to take away,
 * and could be attacked offline.
 */
export function withoutPasswords(definition: Pick<FormDefinition, 'schema' | 'uischema'> | null | undefined, answers: Record<string, unknown> | null | undefined): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...(answers ?? {}) };
  if (definition) {
    for (const field of listFields(definition)) if (!field.parent && field.type === 'password') delete copy[field.path];
  }
  return dropHashes(copy) as Record<string, unknown>;
}

