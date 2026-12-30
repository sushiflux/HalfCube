// A surface made from pictures the user chose: the values a surface needs beside its pictures are read from them.
import type { AppearanceInput } from "../document/materials.ts";
import { MAX_TEXTURE_TILE_MM, MIN_TEXTURE_TILE_MM, TEXTURE_ROLES, type TextureRole } from "../document/surface.ts";
import type { SurfacePicture } from "../document/types.ts";
import type { PictureTaken, SurfacePictures } from "./surface-pictures.ts";
import { averageOf } from "./surface-pixels.ts";

/** How large one repeat of a picture is at first, in mm, how high its relief, and how rough a surface without a roughness picture. */
export const DEFAULT_TILE_MM = 100;
export const DEFAULT_RELIEF_MM = 0.5;
export const DEFAULT_ROUGHNESS = 0.6;

export type PicturesByRole = { [K in TextureRole]?: SurfacePicture };

/**
 * The appearance that shows the pictures (at least one), upright and in the shape they have. Its plain colour and roughness are their averages: what is left when
 * the strength is taken back, and what a place without pictures shows (the tree, an export). `metalness`: one value for all of it, no picture
 * says it. `origin`: where the pictures came from (net-surfaces/origin.ts).
 */
export async function ownSurface(pictures: PicturesByRole, decoded: Pick<SurfacePictures, "all">, { name, size = DEFAULT_TILE_MM, relief = DEFAULT_RELIEF_MM, metalness = 0, origin }: { name: string; size?: number; relief?: number; metalness?: number; origin?: string }): Promise<AppearanceInput> {
  const first = TEXTURE_ROLES.flatMap((role) => pictures[role] ?? [])[0];
  if (!first) throw new Error("A surface needs a picture.");
  const pixels = await decoded.all([pictures.color, pictures.roughness].flatMap((p) => (p ? [p.checksum] : [])));
  const average = (p: SurfacePicture | undefined): ReturnType<typeof averageOf> | undefined => {
    const found = p && pixels.get(p.checksum);
    return found && averageOf(found);
  };
  const inLimits = (mm: number): number => Math.min(MAX_TEXTURE_TILE_MM, Math.max(MIN_TEXTURE_TILE_MM, mm));
  return {
    name,
    baseColor: average(pictures.color)?.color ?? "#b8bec6",
    metalness: Math.round(metalness * 1000) / 1000,
    roughness: Math.round((average(pictures.roughness)?.value ?? DEFAULT_ROUGHNESS) * 1000) / 1000,
    source: "custom",
    ...(origin === undefined ? {} : { libraryId: origin }),
    texture: { ...pictures, tileWidth: size, tileHeight: inLimits((size * first.height) / first.width), rotation: 0, ...(pictures.height ? { relief } : {}) },
  };
}

/** A file the user chose, taken over as the colour of a new surface. `release`: call it when the document names the picture, or will not. */
export async function takeOwnSurface(pictures: Pick<SurfacePictures, "take" | "all">, file: Uint8Array, name: string): Promise<{ ok: true; surface: AppearanceInput; release: () => void } | Extract<PictureTaken, { ok: false }>> {
  const taken = await pictures.take(file);
  if (!taken.ok) return taken;
  try {
    return { ok: true, surface: await ownSurface({ color: taken.picture }, pictures, { name }), release: taken.release };
  } catch (error) {
    taken.release();
    throw error;
  }
}
