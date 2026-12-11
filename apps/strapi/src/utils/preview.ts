/**
 * Strapi's Preview (Content Manager -> "Open preview"): the admin's preview
 * pane frames the client, which renders the document from its own routes.
 * See config/admin.ts and the client's /api/preview entry.
 */
import { errors } from '@strapi/utils';
import { previewEntryUrl, type PreviewStatus } from '@cms/shared/preview';

/** The client route of each previewable content type, from its slug. */
const PREVIEW_PATHS: Record<string, (slug: string) => string> = {
  // Pages: '' is the home page.
  'api::page.page': (slug) => (slug ? `/${encodeURIComponent(slug)}` : '/'),
  'api::article.article': (slug) => `/articles/${encodeURIComponent(slug)}`,
  'api::event.event': (slug) => `/events/${encodeURIComponent(slug)}`,
};

/** Client path of a document, or null when the type has no page (no button). */
export function previewPath(uid: string, slug: unknown): string | null {
  const toPath = PREVIEW_PATHS[uid];
  if (!toPath || typeof slug !== 'string') return null;
  // Only pages have an empty slug (the home page); an article without one has no URL yet.
  if (!slug && uid !== 'api::page.page') return null;
  return toPath(slug);
}

/**
 * The path in the document's language: the client prefixes every locale but
 * the default one (`/fr/about`, `/fr` for the French home page).
 */
export function localizedPath(path: string, locale: string | undefined, defaultLocale: string | undefined): string {
  if (!locale || !defaultLocale || locale === defaultLocale) return path;
  return `/${encodeURIComponent(locale)}${path === '/' ? '' : path}`;
}

export interface PreviewParams {
  documentId?: string;
  locale?: string;
  status?: PreviewStatus;
}

type FindSlug = (uid: string, params: PreviewParams) => Promise<{ slug?: unknown } | null | undefined>;
type DefaultLocale = () => Promise<string | undefined>;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const findWithStrapi: FindSlug = (uid, { documentId, locale, status }) =>
  (globalThis as any).strapi.documents(uid).findOne({ documentId, locale, status, fields: ['slug'] });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const defaultLocaleWithStrapi: DefaultLocale = async () => (globalThis as any).strapi.plugin('i18n')?.service('locales').getDefaultLocale();

/**
 * `preview.config.handler`: the client's signed entry URL for the document
 * the editor is looking at (in its language), or null for other types.
 */
export function createPreviewHandler({
  clientUrl,
  secret,
  find = findWithStrapi,
  defaultLocale = defaultLocaleWithStrapi,
}: {
  clientUrl: string;
  secret: string;
  find?: FindSlug;
  defaultLocale?: DefaultLocale;
}) {
  return async (uid: string, params: PreviewParams): Promise<string | null> => {
    if (!PREVIEW_PATHS[uid] || !params.documentId) return null;
    const document = await find(uid, params);
    const slugPath = previewPath(uid, document?.slug);
    if (!slugPath) return null;
    const path = localizedPath(slugPath, params.locale, await defaultLocale());
    return previewEntryUrl(clientUrl, secret, { path, status: params.status ?? 'draft', locale: params.locale });
  };
}

/**
 * The admin's `preview` config. Off unless both CLIENT_URL and
 * PREVIEW_SECRET are set. `allowedOrigins` also goes into the admin's CSP
 * `frame-src` (Strapi's content-manager adds it to strapi::security).
 */
export function previewConfig({ clientUrl, secret }: { clientUrl?: string; secret?: string }) {
  let origin: string | undefined;
  try {
    origin = clientUrl ? new URL(clientUrl).origin : undefined;
  } catch {
    origin = undefined;
  }
  if (!origin || !secret) return { enabled: false };
  return {
    enabled: true,
    config: {
      allowedOrigins: [origin],
      handler: createPreviewHandler({ clientUrl: origin, secret }),
    },
  };
}

const READ_ACTIONS = new Set(['findOne', 'findMany', 'findFirst', 'count']);
/* Content API tokens (Settings > API Tokens); the strategy was `api-token` before 5.x renamed it. */
const TOKEN_STRATEGIES = new Set(['content-api-token', 'api-token']);

/**
 * Strapi 5's Content API (REST `?status=draft`, GraphQL `status: DRAFT`)
 * hands drafts to anyone allowed to `find` the type, the Public role
 * included. Only API tokens (the client's preview fetches) may read them; the
 * admin and server code without a request are not Content API requests and
 * are left alone.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function guardDrafts(strapi: any) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  strapi.documents.use(async (context: any, next: () => Promise<unknown>) => {
    // Allow-list, not deny-list: Strapi normalizes `DRAFT`, `status[0]=draft`
    // and similar further down, so anything but "absent" or exactly
    // "published" is treated as asking for drafts.
    const status = context.params?.status;
    if (status === undefined || status === 'published' || !READ_ACTIONS.has(context.action)) return next();
    const ctx = strapi.requestContext.get();
    if (ctx?.state?.route?.info?.type !== 'content-api') return next();
    if (TOKEN_STRATEGIES.has(ctx.state.auth?.strategy?.name)) return next();
    throw new errors.ForbiddenError('Drafts are only readable with an API token');
  });
}
