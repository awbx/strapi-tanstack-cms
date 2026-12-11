/**
 * Forms: the settings and the definition editors change, publishing
 * (immutable versions), duplication, deletion and what the site is served.
 *
 * Publishing a definition that differs from the last version creates version
 * n + 1 (`form-version`, never changed afterwards); submissions record the
 * version they were validated against. Publishing an unchanged definition
 * only reopens the form.
 */
import { createHash } from 'node:crypto';

import { errors } from '@strapi/utils';
import { z } from 'zod';

import { pickLocale, resolveForm, translate, validateDefinition, type FormDefinition, type ResolvedForm, type Translatable } from '@cms/forms';
import { FORM_SLUG } from '@cms/strapi-schemas/forms';

import { ACTIONS, DELIVERY_UID, FORM_UID, SCHEDULE_UID, START_UID, SUBMISSION_UID, VERSION_UID } from '../../shared/constants';
import { webhookUrlProblem } from '../net';
import { availability, canSeeForm, randomToken, routeAddresses, routingProblems, SUPER_ADMIN, type FormRow, type NotificationSettings } from '../rules';
import { adminLabel, contactSettings, getService, purgeSite, refuse, settings, type Strapi } from '../utils';

const translatable = z.union([z.string().max(10_000), z.record(z.string().regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/), z.string().max(10_000))]);
const condition = z.record(z.string(), z.unknown());

/** What the admin may set on a form (every key optional on update). */
export const formInputSchema = z.strictObject({
  name: z.string().trim().min(1).max(200),
  slug: z.string().max(100).regex(FORM_SLUG, { error: 'Lower-case letters, digits and dashes' }),
  title: translatable.nullable(),
  description: translatable.nullable(),
  access: z.enum(['public', 'signed-in', 'unlisted']),
  opensAt: z.iso.datetime({ offset: true }).nullable(),
  closesAt: z.iso.datetime({ offset: true }).nullable(),
  maxSubmissions: z.number().int().min(1).max(10_000_000).nullable(),
  closedMessage: translatable.nullable(),
  success: z
    .strictObject({
      type: z.enum(['message', 'redirect', 'another']),
      message: translatable.optional(),
      url: z.string().max(2000).optional(),
      anotherLabel: translatable.optional(),
    })
    .nullable(),
  notifications: z
    .strictObject({
      staff: z
        .array(
          z.strictObject({
            /** Admin users who may read the form's submissions (checked on save and on send). */
            to: z.array(z.email()).max(20).optional(),
            /** A select or radio field; `toMap` gives the addresses of its options. */
            toField: z.string().max(200).optional(),
            /** Dropped (was: send to a typed address); accepted so older settings still save. */
            toFieldTrusted: z.boolean().optional(),
            toMap: z
              .record(z.string().max(200), z.array(z.email()).max(20))
              .refine((map) => Object.keys(map).length <= 200, { error: 'At most 200 options' })
              .optional(),
            when: condition.optional(),
          }),
        )
        .max(20)
        .optional(),
      confirmation: z
        .strictObject({
          enabled: z.boolean().optional(),
          emailField: z.string().max(200).optional(),
          subject: translatable.optional(),
          body: translatable.optional(),
          includeAnswers: z.boolean().optional(),
          /** Pipe and list free-text answers too (spam relay risk: SPEC.md §12). */
          includeFreeText: z.boolean().optional(),
        })
        .optional(),
    })
    .nullable(),
  webhooks: z
    .array(
      z.strictObject({
        id: z.string().max(100).optional(),
        url: z.string().max(2000),
        /** Omitted: a new secret (new webhook) or the current one (existing id). */
        secret: z.string().min(16).max(200).optional(),
        enabled: z.boolean().optional(),
      }),
    )
    .max(10)
    .nullable(),
  duplicates: z.enum(['none', 'user', 'email']),
  duplicateField: z.string().max(200).nullable(),
  allowedRoles: z.array(z.number().int().positive()).max(100).nullable(),
  retentionDays: z.number().int().min(0).max(36_500).nullable(),
  definition: z.record(z.string(), z.unknown()),
  /** `closed` closes a published form; `published` reopens one (never publishes a new version: POST .../publish). */
  formStatus: z.enum(['published', 'closed']),
  /** true: a new unlisted link (the old one stops working). */
  regenerateToken: z.literal(true),
  /**
   * The `updatedAt` the editor last read (the builder's autosave): when the
   * form changed since, nothing is saved and the answer is 409 `CONFLICT`
   * with the current `updatedAt` and `updatedBy`.
   */
  expectedUpdatedAt: z.string().max(40),
});
export type FormInput = z.infer<typeof formInputSchema>;

const fieldErrors = (issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>) =>
  issues.map((issue) => ({ path: issue.path.map(String), message: issue.message, name: 'ValidationError' }));

/** 400 with the definition's problems (JSON pointers) when it is not valid. */
function checkDefinition(definition: unknown): FormDefinition {
  const report = validateDefinition(definition);
  if (!report.ok) {
    throw new errors.ValidationError('The form definition has errors', {
      code: 'DEFINITION',
      errors: report.errors.map((issue) => ({ path: ['definition', ...issue.pointer.split('/').slice(1)], message: issue.message, name: 'ValidationError' })),
      warnings: report.warnings,
    });
  }
  return definition as FormDefinition;
}

/** JSON with object keys sorted: two definitions with the same content compare equal. */
export const stable = (value: unknown): string => JSON.stringify(value, (_key, inner) =>
  inner && typeof inner === 'object' && !Array.isArray(inner) ? Object.fromEntries(Object.keys(inner).sort().map((key) => [key, inner[key]])) : inner,
);

/** sha256 of a definition's stable JSON (a schedule's snapshot hash). */
export const definitionHash = (definition: unknown): string => createHash('sha256').update(stable(definition)).digest('hex');

export default ({ strapi }: { strapi: Strapi }) => {
  const forms = () => strapi.db.query(FORM_UID);
  const versions = () => strapi.db.query(VERSION_UID);
  /** Published definitions by `<form id>:<version>` (versions never change). */
  const cache = new Map<string, FormDefinition>();

  /** Webhooks as given, with ids and secrets kept or created. */
  function webhooksOf(input: FormInput['webhooks'], current: FormRow['webhooks']) {
    if (!input) return [];
    return input.map((hook, index) => {
      const problem = webhookUrlProblem(hook.url, settings().webhooks);
      if (problem) throw new errors.ValidationError(`Webhook URL ${problem}`, { errors: [{ path: ['webhooks', String(index), 'url'], message: `The URL ${problem}`, name: 'ValidationError' }] });
      const existing = hook.id ? current?.find((candidate) => candidate.id === hook.id) : undefined;
      return { id: existing?.id ?? randomToken(9), url: hook.url, secret: hook.secret ?? existing?.secret ?? randomToken(32), enabled: hook.enabled ?? true };
    });
  }

  function parseInput(body: unknown, partial: boolean): Partial<FormInput> {
    const schema = partial ? formInputSchema.partial() : formInputSchema.partial().required({ name: true, slug: true, definition: true });
    const parsed = schema.safeParse(body ?? {});
    if (!parsed.success) throw new errors.ValidationError('Please check the form settings', { errors: fieldErrors(parsed.error.issues) });
    const input = parsed.data as Partial<FormInput>;
    if (input.opensAt && input.closesAt && new Date(input.closesAt) <= new Date(input.opensAt)) {
      throw new errors.ValidationError('The form must close after it opens', { errors: [{ path: ['closesAt'], message: 'Must be after the opening date', name: 'ValidationError' }] });
    }
    if (input.definition) checkDefinition(input.definition);
    // `toFieldTrusted` (send to a typed address) is no longer honoured: dropped from what is saved.
    for (const route of input.notifications?.staff ?? []) delete (route as { toFieldTrusted?: boolean }).toFieldTrusted;
    return input;
  }

  /**
   * Where submissions may go: staff routes follow a choice (never a typed
   * address) and name admin users who may read this form; confirmations
   * need Turnstile unless the deployer lifted it. 400 with the problems.
   */
  async function checkDestinations(input: Partial<FormInput>, form: Pick<FormRow, 'allowedRoles' | 'definition'> | null) {
    const notifications = input.notifications as unknown as NotificationSettings | null | undefined;
    if (!notifications) return;
    const definition = (input.definition ?? form?.definition) as FormDefinition | undefined;
    const resolved = definition ? resolveForm(definition) : undefined;
    const problems = resolved ? routingProblems(notifications, resolved) : [];
    const access = { allowedRoles: input.allowedRoles !== undefined ? input.allowedRoles : (form?.allowedRoles ?? null) };
    const readers = new Set((await service.readers(access)).map((user) => user.email.toLowerCase()));
    (notifications.staff ?? []).forEach((route, index) => {
      for (const address of routeAddresses(route, resolved)) {
        if (!readers.has(address)) problems.push({ path: ['staff', String(index), 'to'], message: `${address} is not an admin user who may read this form's submissions` });
      }
    });
    if (problems.length) {
      throw new errors.ValidationError('Please check the notifications', {
        errors: problems.map((problem) => ({ path: ['notifications', ...problem.path], message: problem.message, name: 'ValidationError' })),
      });
    }
    if (notifications.confirmation?.enabled && settings().confirmations.requireCaptcha && !contactSettings().turnstileSecret) {
      throw new errors.ValidationError('Confirmation emails need Turnstile (TURNSTILE_SECRET_KEY)', {
        code: 'CAPTCHA_REQUIRED',
        errors: [{ path: ['notifications', 'confirmation', 'enabled'], message: 'Set up Turnstile first: without it, anyone could make the site email any address', name: 'ValidationError' }],
      });
    }
  }

  async function slugTaken(slug: string, exceptId?: number) {
    const found = await forms().findOne({ where: { slug, ...(exceptId ? { id: { $ne: exceptId } } : {}) }, select: ['id'] });
    return Boolean(found);
  }

  const service = {
    checkDefinition,

    async get(id: unknown): Promise<FormRow | null> {
      const numeric = Number(id);
      if (!Number.isInteger(numeric) || numeric <= 0) return null;
      return forms().findOne({ where: { id: numeric } });
    },

    async findBySlug(slug: string): Promise<FormRow | null> {
      return forms().findOne({ where: { slug } });
    },

    async list(): Promise<FormRow[]> {
      return forms().findMany({ orderBy: { updatedAt: 'desc' }, limit: 1000 });
    },

    /**
     * Active admin users who may read this form's submissions: super admins,
     * and roles with `submissions.read` that the form's `allowedRoles` let
     * in. The only people notifications go to and submissions are assigned to.
     */
    async readers(form: Pick<FormRow, 'allowedRoles'>): Promise<Array<{ id: number; firstname?: string; lastname?: string; email: string }>> {
      const permissions = await strapi.db.query('admin::permission').findMany({ where: { action: ACTIONS.read }, populate: { role: { select: ['id'] } } });
      const reading = new Set(permissions.map((permission: { role?: { id: number } | null }) => permission.role?.id).filter(Boolean));
      const users = await strapi.db.query('admin::user').findMany({
        where: { isActive: true, blocked: false },
        select: ['id', 'firstname', 'lastname', 'email'],
        populate: { roles: { select: ['id', 'code'] } },
        limit: 5000,
      });
      return users.filter((user: { email?: string; roles?: Array<{ id: number; code: string }> }) => {
        const roles = user.roles ?? [];
        if (!user.email) return false;
        if (roles.some((role) => role.code === SUPER_ADMIN)) return true;
        return roles.some((role) => reading.has(role.id)) && canSeeForm(user as never, form);
      });
    },

    async create(body: unknown, actor?: { firstname?: string; lastname?: string; email?: string }) {
      const input = parseInput(body, false);
      await checkDestinations(input, null);
      if (await slugTaken(input.slug!)) throw new errors.ValidationError('This slug is already used', { errors: [{ path: ['slug'], message: 'Already used by another form', name: 'ValidationError' }] });
      const { regenerateToken: _regenerate, formStatus: _status, expectedUpdatedAt: _expected, webhooks, ...rest } = input;
      const created = await forms().create({
        data: {
          title: null,
          description: null,
          access: 'public',
          duplicates: 'none',
          ...rest,
          webhooks: webhooksOf(webhooks ?? null, []),
          accessToken: randomToken(),
          formStatus: 'draft',
          version: 0,
          submissionCount: 0,
          hasChanges: true,
        },
      });
      strapi.log.info(`[forms] form ${created.id} (${created.slug}) created by ${adminLabel(actor)}`);
      return created as FormRow;
    },

    async update(form: FormRow, body: unknown) {
      const input = parseInput(body, true);
      if (input.slug && input.slug !== form.slug && (await slugTaken(input.slug, form.id))) {
        throw new errors.ValidationError('This slug is already used', { errors: [{ path: ['slug'], message: 'Already used by another form', name: 'ValidationError' }] });
      }
      const { regenerateToken, formStatus: status, webhooks, definition, expectedUpdatedAt, ...rest } = input;
      if (expectedUpdatedAt && form.updatedAt && new Date(expectedUpdatedAt).getTime() !== new Date(form.updatedAt).getTime()) {
        throw refuse(409, 'CONFLICT', 'This form was changed by someone else since you opened it', { updatedAt: new Date(form.updatedAt).toISOString() });
      }
      await checkDestinations(input, form);
      const data: Record<string, unknown> = { ...rest };
      if (webhooks !== undefined) data.webhooks = webhooksOf(webhooks, form.webhooks);
      if (regenerateToken) data.accessToken = randomToken();
      if (definition) {
        data.definition = definition;
        const latest = form.version ? await versions().findOne({ where: { form: { id: form.id }, version: form.version }, select: ['definition'] }) : null;
        data.hasChanges = !latest || stable(latest.definition) !== stable(definition);
      }
      if (status) {
        if (status === 'published' && !form.version) throw new errors.ValidationError('Publish the form first', { code: 'NOT_PUBLISHED' });
        if (form.formStatus === 'draft' && status === 'closed') throw new errors.ValidationError('Only a published form can be closed');
        data.formStatus = status;
      }
      const updated = (await forms().update({ where: { id: form.id }, data })) as FormRow;
      // The site shows the published form: settings it renders changed (texts, dates, status).
      if (form.formStatus !== 'draft' || updated.formStatus !== 'draft') purgeSite('update');
      return updated;
    },

    /**
     * Publishes the current definition: a new version when it changed.
     * `options.definition`: publish that one instead (a scheduled publish's
     * snapshot); the draft then keeps `hasChanges` if it moved on since.
     * `options.publishedBy`: the version's author label (default: the actor).
     */
    async publish(form: FormRow, actor?: { firstname?: string; lastname?: string; email?: string } | null, options: { definition?: unknown; publishedBy?: string } = {}) {
      const definition = checkDefinition(options.definition ?? form.definition);
      const latest = form.version ? await versions().findOne({ where: { form: { id: form.id }, version: form.version } }) : null;
      let version = form.version;
      if (!latest || stable(latest.definition) !== stable(definition)) {
        version = (form.version ?? 0) + 1;
        await versions().create({ data: { form: form.id, version, definition, publishedBy: (options.publishedBy ?? adminLabel(actor)).slice(0, 255) } });
      }
      const hasChanges = options.definition !== undefined && stable(form.definition) !== stable(definition);
      const updated = (await forms().update({
        where: { id: form.id },
        data: { formStatus: 'published', version, hasChanges, lastPublishedAt: new Date() },
      })) as FormRow;
      purgeSite('publish');
      strapi.log.info(`[forms] form ${form.id} published (version ${version})`);
      return { form: updated, version, created: version !== form.version };
    },

    async versions(form: FormRow) {
      return versions().findMany({ where: { form: { id: form.id } }, select: ['id', 'version', 'publishedBy', 'createdAt'], orderBy: { version: 'desc' } });
    },

    async version(form: FormRow, version: number): Promise<FormDefinition | null> {
      const row = await versions().findOne({ where: { form: { id: form.id }, version } });
      return (row?.definition as FormDefinition) ?? null;
    },

    /** The published definition (cached per id and version: versions never change). */
    async published(form: Pick<FormRow, 'id' | 'version'>): Promise<FormDefinition | null> {
      if (!form.version) return null;
      const key = `${form.id}:${form.version}`;
      const hit = cache.get(key);
      if (hit) return hit;
      const definition = await service.version(form as FormRow, form.version);
      if (definition) {
        cache.set(key, definition);
        if (cache.size > 200) cache.delete(cache.keys().next().value as string);
      }
      return definition;
    },

    /** A draft copy; `withDestinations` false (the user may not read submissions): without notifications and webhooks. */
    async duplicate(form: FormRow, withDestinations = true) {
      let slug = `${form.slug}-copy`.slice(0, 95);
      for (let n = 2; await slugTaken(slug); n++) slug = `${form.slug.slice(0, 90)}-copy-${n}`;
      const { id: _id, documentId: _documentId, createdAt: _c, updatedAt: _u, ...rest } = form as FormRow & Record<string, unknown>;
      return (await forms().create({
        data: {
          ...rest,
          name: `${form.name} (copy)`.slice(0, 200),
          slug,
          formStatus: 'draft',
          version: 0,
          submissionCount: 0,
          hasChanges: true,
          lastPublishedAt: null,
          accessToken: randomToken(),
          notifications: withDestinations ? form.notifications : null,
          webhooks: withDestinations ? (form.webhooks ?? []).map((hook) => ({ ...hook, id: randomToken(9), secret: randomToken(32) })) : [],
        },
      })) as FormRow;
    },

    /** Deletes the form with its versions, submissions, files (and their bytes), deliveries, counters and schedules. */
    async delete(form: FormRow) {
      await strapi.db.query(SCHEDULE_UID).deleteMany({ where: { form: { id: form.id } } });
      await getService('files').deleteWhere({ form: { id: form.id } });
      await strapi.db.query(DELIVERY_UID).deleteMany({ where: { form: { id: form.id } } });
      await strapi.db.query(SUBMISSION_UID).deleteMany({ where: { form: { id: form.id } } });
      await versions().deleteMany({ where: { form: { id: form.id } } });
      await strapi.db.query(START_UID).deleteMany({ where: { formId: form.id } });
      await forms().delete({ where: { id: form.id } });
      cache.forEach((_value, key) => key.startsWith(`${form.id}:`) && cache.delete(key));
      if (form.formStatus !== 'draft') purgeSite('delete');
    },

    /**
     * What the site is served, if the visitor may see it: published (or
     * closed: the closed message), the access mode checked. Never the
     * token, the webhooks or the notification settings.
     */
    async publicForm(form: FormRow, locale: string | undefined) {
      const definition = await service.published(form);
      if (!definition) return null;
      const resolved: ResolvedForm = resolveForm(definition, locale);
      const config = settings();
      const contact = strapi.config.get('contact') as { minFillMs: number; turnstileSecret?: string };
      const text = (value: Translatable | null | undefined, fallback: Translatable = '') => translate(value ?? fallback, resolved.locale, resolved.defaultLocale);
      const success = getService('submissions').successFor(form, resolved);
      return {
        documentId: form.documentId,
        slug: form.slug,
        version: form.version,
        locale: resolved.locale,
        locales: resolved.locales,
        title: text(form.title) || form.name,
        description: text(form.description),
        access: form.access,
        noindex: form.access !== 'public',
        availability: availability(form),
        opensAt: form.opensAt ? new Date(form.opensAt).toISOString() : null,
        closesAt: form.closesAt ? new Date(form.closesAt).toISOString() : null,
        closedMessage: text(form.closedMessage, { en: 'This form is closed.', fr: 'Ce formulaire est fermé.' }),
        form: resolved,
        success,
        spam: { honeypotField: 'website' as const, minFillMs: contact.minFillMs, turnstile: Boolean(contact.turnstileSecret) },
        files: { maxFileBytes: config.maxFileBytes, maxSubmissionBytes: config.maxSubmissionBytes },
      };
    },

    /** Published public forms with the locales of their version (the site's sitemap). */
    async publicList() {
      const rows: FormRow[] = await forms().findMany({
        where: { formStatus: 'published', access: 'public', version: { $gt: 0 } },
        orderBy: { slug: 'asc' },
        limit: 1000,
      });
      const out: Array<{ documentId: string; slug: string; locales: string[]; updatedAt: string | null }> = [];
      for (const form of rows) {
        const definition = await service.published(form);
        if (!definition) continue;
        const changed = form.lastPublishedAt ?? (form as { updatedAt?: string | Date | null }).updatedAt;
        out.push({ documentId: form.documentId, slug: form.slug, locales: [...definition.locales], updatedAt: changed ? new Date(changed).toISOString() : null });
      }
      return out;
    },

    /** The locale a definition resolves `requested` to. */
    localeOf: (definition: FormDefinition, requested?: string) => pickLocale(definition, requested),

    /**
     * Admin view of a form: the unlisted link's token for managers
     * (`manage`); webhook URLs and secrets only for who may change them
     * (`integrations`: manage and read), others see `{ id, host, enabled }`.
     */
    toAdmin(form: FormRow, access: { manage: boolean; integrations: boolean }) {
      const host = (url: string) => {
        try {
          return new URL(url).host;
        } catch {
          return '';
        }
      };
      return {
        ...form,
        availability: availability(form),
        webhooks: (form.webhooks ?? []).map((hook) => (access.integrations ? hook : { id: hook.id, host: host(hook.url), enabled: hook.enabled !== false })),
        accessToken: access.manage ? form.accessToken : undefined,
      };
    },

    /** "staff: a@x, b@y; webhooks: hooks.example.com": where submissions go, for the audit log. */
    describeDestinations(form: Pick<FormRow, 'notifications' | 'webhooks'>) {
      const staff = [...new Set((form.notifications?.staff ?? []).flatMap((route) => routeAddresses(route)))];
      const hooks = (form.webhooks ?? []).filter((hook) => hook.enabled !== false).map((hook) => {
        try {
          return new URL(hook.url).host;
        } catch {
          return '?';
        }
      });
      const confirmation = form.notifications?.confirmation?.enabled ? `; confirmation${form.notifications.confirmation.includeFreeText ? ' (with free text)' : ''}` : '';
      return `staff: ${staff.join(', ') || 'none'}; webhooks: ${hooks.join(', ') || 'none'}${confirmation}`;
    },
  };

  return service;
};
