// Where a surface from the net came from. The document keeps it in Appearance.libraryId, so a project names the source of its pictures wherever it is opened; the
// address and the licence follow from it. Its source is "custom": it is the user's to keep, and is never cleaned up like the copy of a shipped surface, because
// the service may be gone one day.
import type { Appearance } from "../document/types.ts";
import { MAX_TEXTURE_TILE_MM, MIN_TEXTURE_TILE_MM } from "../document/surface.ts";
import type { NetFound } from "./types.ts";

export const NET_SURFACE_PREFIX = "polyhaven/";

/** The id, and behind it how wide the surface is in reality, in mm. */
const NOTE = /^polyhaven\/([A-Za-z0-9_-]{1,64})(?:\?width=(\d{1,5}(?:\.\d{1,3})?))?$/;

/** What stands in Appearance.libraryId for a find: "polyhaven/oak_veneer_01?width=1830". The width is what a reset of the pattern goes back to. */
export const originOfFind = ({ id, width }: Pick<NetFound, "id" | "width">): string => `${NET_SURFACE_PREFIX}${id}?width=${Math.round(width * 1000) / 1000}`;
export const isNetOrigin = (text: string): boolean => NOTE.test(text);

export interface NetOrigin {
  id: string;
  /** How wide one repeat is in reality, in mm; null when the note does not say it, or says a width no surface can have. */
  width: number | null;
  service: "Poly Haven";
  url: string;
  licence: "CC0 1.0";
}

/** Where the appearance came from; null when it is not from the net. */
export function netOriginOf(a: Pick<Appearance, "libraryId">): NetOrigin | null {
  const [, id, noted] = NOTE.exec(a.libraryId ?? "") ?? [];
  if (id === undefined) return null;
  const width = Number(noted ?? 0);
  return { id, width: width >= MIN_TEXTURE_TILE_MM && width <= MAX_TEXTURE_TILE_MM ? width : null, service: "Poly Haven", url: `https://polyhaven.com/a/${id}`, licence: "CC0 1.0" };
}
