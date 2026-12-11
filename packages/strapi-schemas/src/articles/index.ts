/**
 * Related articles (`GET /api/articles/:slug/related`,
 * apps/strapi/src/api/article). Strapi documents the route with these schemas
 * (so `$api` types it) and parses the query with `relatedArticlesQuerySchema`;
 * the client renders the answer with its article cards.
 *
 * An editor curates up to `maxCurated` articles on an article
 * (`relatedArticles`); the route fills the rest automatically.
 */
import { z } from 'zod';

export const RELATED_ARTICLES = {
  /** Articles an editor may pick by hand on one article. */
  maxCurated: 3,
  /** `limit` when the query has none. */
  defaultLimit: 3,
  /** The largest `limit` the route accepts. */
  maxLimit: 6,
} as const;

/** The admin's hint under the field. */
export const RELATED_ARTICLES_HINT = `Up to ${RELATED_ARTICLES.maxCurated}; the rest is filled automatically.`;

const limitSchema = z
  .number()
  .int({ error: 'limit must be a whole number' })
  .min(1, { error: 'limit must be at least 1' })
  .max(RELATED_ARTICLES.maxLimit, { error: `limit must be at most ${RELATED_ARTICLES.maxLimit}` });

const localeSchema = z.string().min(1).max(35);

/** The route's query parameters, as documented (`route.request.query`). */
export const relatedArticlesQueryParams = {
  /** The article's language; Strapi's default locale when absent. */
  locale: localeSchema.optional(),
  /** How many articles (1–6, default 3). */
  limit: limitSchema.optional(),
};

/** The query string as Strapi receives it (strings): `limit` coerced, defaulted. */
export const relatedArticlesQuerySchema = z.object({
  locale: localeSchema.optional(),
  limit: z
    .string()
    .regex(/^\d+$/, { error: 'limit must be a whole number' })
    .transform(Number)
    .pipe(limitSchema)
    .optional()
    .transform((limit) => limit ?? RELATED_ARTICLES.defaultLimit),
});
export type RelatedArticlesQuery = z.output<typeof relatedArticlesQuerySchema>;

/** The article's slug in its language (path parameter). */
export const articleSlugSchema = z.string().min(1).max(255);

// ─── Response: article cards ──────────────────────────────────────────────────

const coverImageSchema = z.object({
  id: z.number(),
  documentId: z.string(),
  url: z.string(),
  alternativeText: z.string().nullable(),
  width: z.number().nullable(),
  height: z.number().nullable(),
  // What the site's <Image> also reads (README "Images"): the type and version
  // of the AVIF/WebP variants, Strapi's smaller copies, the editor's focal point.
  mime: z.string().nullable(),
  updatedAt: z.string().nullable(),
  formats: z.record(z.string(), z.object({ url: z.string(), width: z.number(), height: z.number() })).nullable(),
  focalPoint: z.object({ x: z.number(), y: z.number() }).nullable(),
});

const cardCategorySchema = z.object({
  id: z.number(),
  documentId: z.string(),
  name: z.string(),
  slug: z.string().nullable(),
});

/** The byline: name, page slug and avatar. */
const cardAuthorSchema = z.object({
  id: z.number(),
  documentId: z.string(),
  name: z.string(),
  slug: z.string().nullable(),
  avatar: coverImageSchema.nullable(),
});

const cardTagSchema = z.object({
  id: z.number(),
  documentId: z.string(),
  name: z.string(),
  slug: z.string().nullable(),
});

/** An article as the cards show it: the list's fields, cover, category, authors and tags. */
export const articleCardSchema = z.object({
  id: z.number(),
  documentId: z.string(),
  title: z.string(),
  slug: z.string().nullable(),
  excerpt: z.string().nullable(),
  readingTime: z.number().int().nullable(),
  publishedAt: z.string().nullable(),
  locale: z.string().nullable(),
  coverImage: coverImageSchema.nullable(),
  category: cardCategorySchema.nullable(),
  authors: z.array(cardAuthorSchema),
  tags: z.array(cardTagSchema),
});
export type ArticleCard = z.infer<typeof articleCardSchema>;

export const relatedArticlesResponseSchema = z.object({ data: z.array(articleCardSchema) });
export type RelatedArticlesResponse = z.infer<typeof relatedArticlesResponseSchema>;
