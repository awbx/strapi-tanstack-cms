/** Rich text (Blocks) field value. */
export type BlocksContent = Array<{ type: string; children?: unknown[]; [key: string]: unknown }>;

/** One entry of an upload file's `formats` (thumbnail, small, medium, large). */
export interface StrapiMediaFormat {
  name: string;
  hash: string;
  ext: string;
  mime: string;
  path: string | null;
  width: number;
  height: number;
  size: number;
  sizeInBytes?: number;
  url: string;
}
