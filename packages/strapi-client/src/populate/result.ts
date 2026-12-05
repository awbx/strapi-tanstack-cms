/**
 * Result type of a query: scalar fields (narrowed by `fields`) plus exactly
 * the populated relations, media, components and dynamic zones.
 */
import type { OffsetPagination } from "./query";
import type { Fields, MaxDepth, Next, RelationKey, Relations, Simplify } from "./schema";

/** `true` means "populate with defaults": no fields pick, nothing deeper. */
type Normalize<E> = E extends true ? {} : E;

type PickFields<S, U, F> = F extends readonly (infer K)[]
  ? Pick<Fields<S, U>, (K | "id" | "documentId") & keyof Fields<S, U>>
  : Fields<S, U>;

type PopulatedKeys<S, U, P> = P extends "*"
  ? RelationKey<S, U>
  : P extends string
    ? P & RelationKey<S, U>
    : P extends readonly (infer K)[]
      ? K & RelationKey<S, U>
      : P extends object
        ? keyof P & RelationKey<S, U>
        : never;

type EntryOf<P, K> = P extends readonly unknown[] ? {} : P extends object ? Normalize<P[K & keyof P]> : {};

type Populated<S, U, P, D extends unknown[]> = {
  [K in PopulatedKeys<S, U, P>]: Wrap<S, Relations<S, U>[K], EntryOf<P, K>, D>;
};

type DynamicZoneMember<S, C, E, D extends unknown[]> = C extends string ? Resolve<S, C, E, D, { __component: C }> : never;

type Wrap<S, R, E, D extends unknown[]> = R extends { type: "dynamiczone"; target: infer T }
  ? Array<
      E extends { on: infer On }
        ? { [C in keyof On & T]: DynamicZoneMember<S, C, Normalize<On[C]>, Next<D>> }[keyof On & T]
        : DynamicZoneMember<S, T, E, Next<D>>
    >
  : R extends { target: infer T; many: true }
    ? Array<Resolve<S, T, E, Next<D>>>
    : R extends { target: infer T; required: true }
      ? Resolve<S, T, E, Next<D>>
      : R extends { target: infer T }
        ? Resolve<S, T, E, Next<D>> | null
        : never;

/**
 * One entry of `U` as returned for query `Q` (`{ fields?, populate? }`).
 * Relations, media, components and dynamic zones are absent unless populated.
 */
export type Resolve<S, U, Q = {}, D extends unknown[] = [], Extra = {}> = D["length"] extends MaxDepth
  ? Simplify<Extra & PickFields<S, U, Q extends { fields: infer F } ? F : undefined>>
  : Simplify<
      Extra &
        PickFields<S, U, Q extends { fields: infer F } ? F : undefined> &
        Populated<S, U, Q extends { populate: infer P } ? P : undefined, D>
    >;

export type PagePaginationMeta = { page: number; pageSize: number; pageCount: number; total: number };
export type OffsetPaginationMeta = { start: number; limit: number; total: number };

/** Offset pagination (`start`/`limit`) changes the `meta.pagination` shape. */
export type PaginationMeta<Q> = Q extends { pagination: infer P }
  ? P extends OffsetPagination & ({ start: number } | { limit: number })
    ? OffsetPaginationMeta
    : PagePaginationMeta
  : PagePaginationMeta;

export type ListResponse<T, Q = {}> = { data: T[]; meta: { pagination: PaginationMeta<Q> } };
export type DocumentResponse<T> = { data: T; meta: Record<string, unknown> };
