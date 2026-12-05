/**
 * Shape of the schema map the type layer is generic over. The generated
 * `ContentTypes` (src/generated/content-types.ts) is one; nothing here is
 * specific to this project, so the layer can be published on its own.
 */

export type FilterKind = "string" | "number" | "date" | "boolean" | "enum";

export interface RelationDef {
  type: "relation" | "media" | "component" | "dynamiczone";
  /** Target UID; for a dynamic zone, the union of its component UIDs. */
  target: string;
  many: boolean;
  required: boolean;
}

export interface SchemaDef {
  kind: string;
  /** Scalar attributes: what Strapi returns without `populate`. */
  fields: object;
  /** Filter operator family per scalar field. */
  filters: { [field: string]: FilterKind };
  /** Populatable attributes: absent from responses unless populated. */
  relations: { [field: string]: RelationDef };
}

/** Recursion depth for populate, filters and the result type. */
export type MaxDepth = 5;

export type Next<D extends unknown[]> = [...D, 0];
/** True when the next level would exceed `MaxDepth`. */
export type IsLast<D extends unknown[]> = Next<D>["length"] extends MaxDepth ? true : false;

export type Def<S, U> = U extends keyof S ? S[U] : never;
export type Fields<S, U> = Def<S, U> extends { fields: infer F } ? F : never;
export type FilterKinds<S, U> = Def<S, U> extends { filters: infer F } ? F : never;
export type Relations<S, U> = Def<S, U> extends { relations: infer R } ? R : never;

export type FieldKey<S, U> = keyof Fields<S, U> & string;
export type RelationKey<S, U> = keyof Relations<S, U> & string;

export type Simplify<T> = { [K in keyof T]: T[K] } & {};
