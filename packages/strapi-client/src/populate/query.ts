/**
 * Strapi 5 REST query grammar, typed against a schema map `S` and a UID `U`.
 * https://docs.strapi.io/cms/api/rest/parameters
 */
import type { FieldKey, FilterKinds, Fields, IsLast, Next, RelationKey, Relations } from "./schema";

// ─── populate ─────────────────────────────────────────────────────────────────

/**
 * `populate` value: `'*'`, one key, a key list, or an object
 * (`{ category: true }`, `{ category: { populate: { icon: true } } }`,
 * `{ contentSections: { on: { 'sections.hero': { … } } } }`).
 */
export type PopulateInput<S, U, D extends unknown[] = []> =
  | "*"
  | RelationKey<S, U>
  | readonly RelationKey<S, U>[]
  | PopulateObject<S, U, D>;

export type PopulateObject<S, U, D extends unknown[] = []> = {
  [K in RelationKey<S, U>]?: PopulateEntry<S, Relations<S, U>[K], D>;
};

/** At the last level only `true` is accepted: nothing populates deeper. */
export type PopulateEntry<S, R, D extends unknown[]> =
  IsLast<D> extends true
    ? true
    : R extends { type: "dynamiczone"; target: infer T }
      ? true | { populate: "*" } | { on: { [C in T & string]?: true | ComponentQuery<S, C, Next<D>> } }
      : R extends { type: "component"; target: infer T }
        ? true | ComponentQuery<S, T, Next<D>>
        : R extends { target: infer T }
          ? true | NestedQuery<S, T, Next<D>>
          : never;

/** Components take `populate` and `fields`. */
export type ComponentQuery<S, U, D extends unknown[]> = {
  populate?: PopulateInput<S, U, D>;
  fields?: readonly FieldKey<S, U>[];
};

/** Relations and media also take `filters` and `sort`. */
export type NestedQuery<S, U, D extends unknown[]> = ComponentQuery<S, U, D> & {
  filters?: Filters<S, U, D>;
  sort?: Sort<S, U>;
};

// ─── filters ──────────────────────────────────────────────────────────────────

type EqualityOps<V> = {
  $eq?: V | null;
  $ne?: V | null;
  $in?: readonly V[];
  $notIn?: readonly V[];
  $null?: boolean;
  $notNull?: boolean;
};

type StringOps = {
  $eqi?: string;
  $nei?: string;
  $contains?: string;
  $notContains?: string;
  $containsi?: string;
  $notContainsi?: string;
  $startsWith?: string;
  $startsWithi?: string;
  $endsWith?: string;
  $endsWithi?: string;
};

type RangeOps<V> = {
  $lt?: V;
  $lte?: V;
  $gt?: V;
  $gte?: V;
  $between?: readonly [V, V];
};

/** Operators by field kind; a bare value means `$eq`. */
export type FieldFilter<V, Kind> =
  | V
  | (Kind extends "string"
      ? EqualityOps<V> & StringOps & RangeOps<V>
      : Kind extends "number" | "date"
        ? EqualityOps<V> & RangeOps<V>
        : EqualityOps<V>);

/** Relations, media and components can be filtered through; dynamic zones cannot. */
type FilterableRelationKey<S, U> = {
  [K in RelationKey<S, U>]: Relations<S, U>[K] extends { type: "dynamiczone" } ? never : K;
}[RelationKey<S, U>];

export type Filters<S, U, D extends unknown[] = []> = {
  [K in keyof FilterKinds<S, U>]?: FieldFilter<NonNullable<Fields<S, U>[K & keyof Fields<S, U>]>, FilterKinds<S, U>[K]>;
} & {
  [K in FilterableRelationKey<S, U>]?: IsLast<D> extends true
    ? never
    : Relations<S, U>[K] extends { target: infer T }
      ? Filters<S, T, Next<D>>
      : never;
} & {
  $and?: readonly Filters<S, U, D>[];
  $or?: readonly Filters<S, U, D>[];
  $not?: Filters<S, U, D>;
};

// ─── sort ─────────────────────────────────────────────────────────────────────

type SortField<S, U> = keyof FilterKinds<S, U> & string;
export type SortKey<S, U> = SortField<S, U> | `${SortField<S, U>}:asc` | `${SortField<S, U>}:desc`;
export type Sort<S, U> = SortKey<S, U> | readonly SortKey<S, U>[];

// ─── query ────────────────────────────────────────────────────────────────────

export type PagePagination = { page?: number; pageSize?: number; withCount?: boolean };
export type OffsetPagination = { start?: number; limit?: number; withCount?: boolean };

/** Query of a content type GET route (`params.query`). */
export type StrapiQuery<S, U> = {
  populate?: PopulateInput<S, U>;
  fields?: readonly FieldKey<S, U>[];
  filters?: Filters<S, U>;
  sort?: Sort<S, U>;
  pagination?: PagePagination | OffsetPagination;
  locale?: string;
  status?: "draft" | "published";
  _q?: string;
};
