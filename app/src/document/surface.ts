// Pictures, clear coat and glow of an appearance (Appearance.texture, clearcoat, glow): their rules, their one stored form and what they need of the
// document. The document holds only facts about a picture (checksum, type, size); the files lie beside it (model/meshes.ts) and go into the project
// file. The engine checks the same rules (checkSurface in engine/src/model/document.cpp, surface_pictures.cpp). Pure functions, tested in Node.
import {
  MAX_GLOW_STRENGTH,
  MAX_SURFACE_PICTURE_BYTES,
  MAX_SURFACE_PICTURE_SIDE,
  MAX_SURFACE_PICTURES,
  MAX_SURFACE_PICTURES_BYTES,
  MAX_SURFACE_PIXELS,
  MAX_TEXTURE_RELIEF_MM,
  MAX_TEXTURE_TILE_MM,
  type LimitDetail,
} from "../engine/generated/protocol.ts";
import { DOCUMENT_FORMAT_SURFACES, type Appearance, type HalfCubeDocument, type SurfaceGlow, type SurfacePicture, type SurfaceTexture } from "./types.ts";

export { MAX_GLOW_STRENGTH, MAX_TEXTURE_RELIEF_MM, MAX_TEXTURE_TILE_MM };
/** The smallest tile in mm. */
export const MIN_TEXTURE_TILE_MM = 0.1;

export type Surface = Pick<Appearance, "texture" | "clearcoat" | "glow">;

/** What a picture of a texture is used for, in the order the files are listed. */
export const TEXTURE_ROLES = ["color", "roughness", "height"] as const;
export type TextureRole = (typeof TEXTURE_ROLES)[number];

export const isRichSurface = (a: Surface): boolean => a.texture !== undefined || a.clearcoat !== undefined || a.glow !== undefined;
export const hasRichSurfaces = (doc: Pick<HalfCubeDocument, "appearances">): boolean => (doc.appearances ?? []).some(isRichSurface);

/** The appearance with its colour, metalness and roughness only. */
export function plainAppearance(a: Appearance): Appearance {
  if (!isRichSurface(a)) return a;
  const { texture: _texture, clearcoat: _clearcoat, glow: _glow, ...rest } = a;
  return rest;
}

export const picturesOfTexture = (t: SurfaceTexture | undefined): SurfacePicture[] => TEXTURE_ROLES.flatMap((role) => t?.[role] ?? []);

/** Every picture the appearances of the document name, each checksum once. */
export function surfacePicturesOf(doc: Pick<HalfCubeDocument, "appearances">): SurfacePicture[] {
  const out = new Map<string, SurfacePicture>();
  for (const a of doc.appearances ?? []) for (const p of picturesOfTexture(a.texture)) if (!out.has(p.checksum)) out.set(p.checksum, p);
  return [...out.values()];
}

const samePicture = (a: SurfacePicture | undefined, b: SurfacePicture | undefined): boolean =>
  a === b || (a !== undefined && b !== undefined && a.checksum === b.checksum && a.type === b.type && a.width === b.width && a.height === b.height && a.bytes === b.bytes);

const sameTexture = (a: SurfaceTexture | undefined, b: SurfaceTexture | undefined): boolean =>
  a === b ||
  (a !== undefined &&
    b !== undefined &&
    TEXTURE_ROLES.every((role) => samePicture(a[role], b[role])) &&
    a.tileWidth === b.tileWidth && a.tileHeight === b.tileHeight && a.rotation === b.rotation && a.relief === b.relief && (a.strength ?? 1) === (b.strength ?? 1) && (a.seamless ?? false) === (b.seamless ?? false));

/** True when both have the same pictures, clear coat and glow (a colour in other letter case is the same). */
export const sameSurface = (a: Surface, b: Surface): boolean =>
  sameTexture(a.texture, b.texture) && a.clearcoat === b.clearcoat && a.glow?.strength === b.glow?.strength && a.glow?.color.toLowerCase() === b.glow?.color.toLowerCase() && a.glow?.off === b.glow?.off;

/** The fields in their one stored form, each in a fixed order: what has no effect (a coat or a glow of 0) or is as without it (a strength of 1) is left out. */
export function storedSurface({ texture: t, clearcoat, glow }: Surface): Surface {
  const picture = ({ checksum, type, width, height, bytes }: SurfacePicture): SurfacePicture => ({ checksum, type, width, height, bytes });
  return {
    ...(t === undefined
      ? {}
      : {
          texture: {
            ...(t.color ? { color: picture(t.color) } : {}),
            ...(t.roughness ? { roughness: picture(t.roughness) } : {}),
            ...(t.height ? { height: picture(t.height) } : {}),
            tileWidth: t.tileWidth,
            tileHeight: t.tileHeight,
            rotation: t.rotation,
            ...(t.relief === undefined ? {} : { relief: t.relief }),
            ...(t.strength === undefined || t.strength === 1 ? {} : { strength: t.strength }),
            ...(t.seamless ? { seamless: true } : {}),
          },
        }),
    ...(clearcoat === undefined || clearcoat === 0 ? {} : { clearcoat }),
    ...(glow === undefined || glow.strength === 0 ? {} : { glow: { color: glow.color, strength: glow.strength, ...(glow.off ? { off: true as const } : {}) } satisfies SurfaceGlow }),
  };
}

const within = (v: unknown, from: number, to: number): boolean => typeof v === "number" && Number.isFinite(v) && v >= from && v <= to;

/** The surface as it is drawn: a light that is switched off, by itself or by its group (`factor` 0), is no light. `factor`: what its group makes of its strength. */
export function litSurface(a: Surface, factor = 1): Surface {
  const { glow, ...rest } = storedSurface(a);
  return glow === undefined || glow.off || factor === 0 ? rest : { ...rest, glow: factor === 1 ? glow : { ...glow, strength: glow.strength * factor } };
}

/** The first field that is not as it has to be, with its path below the appearance; null: all are. The limits of all pictures together: surfaceLimit. */
export function surfaceFault({ texture: t, clearcoat, glow }: Surface): { field: "texture" | "clearcoat" | "glow"; path: string; text: string } | null {
  if (clearcoat !== undefined && !within(clearcoat, 0, 1)) return { field: "clearcoat", path: "clearcoat", text: "must be from 0 to 1" };
  if (glow && !/^#[0-9a-fA-F]{6}$/.test(glow.color)) return { field: "glow", path: "glow.color", text: "must be written #rrggbb" };
  if (glow && !within(glow.strength, 0, MAX_GLOW_STRENGTH)) return { field: "glow", path: "glow.strength", text: `must be from 0 to ${MAX_GLOW_STRENGTH}` };
  if (!t) return null;
  const bad = (path: string, text: string) => ({ field: "texture" as const, path: `texture.${path}`, text });
  if (picturesOfTexture(t).length === 0) return { field: "texture", path: "texture", text: "has no picture" };
  for (const key of ["tileWidth", "tileHeight"] as const) if (!within(t[key], MIN_TEXTURE_TILE_MM, MAX_TEXTURE_TILE_MM)) return bad(key, `must be from ${MIN_TEXTURE_TILE_MM} to ${MAX_TEXTURE_TILE_MM} mm`);
  if (!within(t.rotation, -360, 360)) return bad("rotation", "must be from -360 to 360 degrees");
  if ((t.relief === undefined) !== (t.height === undefined)) return bad("relief", "belongs to a height picture, and a height picture needs it");
  if (t.relief !== undefined && !within(t.relief, 0, MAX_TEXTURE_RELIEF_MM)) return bad("relief", `must be from 0 to ${MAX_TEXTURE_RELIEF_MM} mm`);
  if (t.strength !== undefined && !within(t.strength, 0, 1)) return bad("strength", "must be from 0 to 1");
  if (t.seamless !== undefined && typeof t.seamless !== "boolean") return bad("seamless", "must be true or false");
  for (const role of TEXTURE_ROLES) {
    const p = t[role];
    if (p && (!/^[0-9a-f]{64}$/.test(p.checksum) || (p.type !== "png" && p.type !== "jpeg") || ![p.width, p.height, p.bytes].every((n) => Number.isInteger(n) && n >= 1))) return bad(role, "does not describe a picture");
  }
  return null;
}

/** The first limit the pictures break, each counted once; null: none. */
export function surfaceLimit(pictures: Iterable<SurfacePicture>): LimitDetail | null {
  const seen = new Set<string>();
  let bytes = 0, pixels = 0;
  for (const p of pictures) {
    if (seen.has(p.checksum)) continue;
    seen.add(p.checksum);
    const checks: [LimitDetail["what"], number, number][] = [
      ["surfacePictureSide", Math.max(p.width, p.height), MAX_SURFACE_PICTURE_SIDE],
      ["surfacePictureBytes", p.bytes, MAX_SURFACE_PICTURE_BYTES],
      ["surfacePictures", seen.size, MAX_SURFACE_PICTURES],
      ["surfacePicturesBytes", (bytes += p.bytes), MAX_SURFACE_PICTURES_BYTES],
      ["surfacePixels", (pixels += p.width * p.height), MAX_SURFACE_PIXELS],
    ];
    for (const [what, actual, allowed] of checks) if (actual > allowed) return { what, actual, allowed };
  }
  return null;
}

/** What is wrong with the pictures, coats and glows of the document (empty: nothing). */
export function surfaceProblems(doc: Pick<HalfCubeDocument, "format" | "appearances">): string[] {
  const out: string[] = [];
  const known = new Map<string, SurfacePicture>();
  (doc.appearances ?? []).forEach((a, i) => {
    if (!isRichSurface(a)) return;
    const path = `document.appearances[${i}]`;
    if (doc.format < DOCUMENT_FORMAT_SURFACES) out.push(`${path} (${a.id}) has pictures, a clear coat or a glow, which belong to the format version ${DOCUMENT_FORMAT_SURFACES}, but the document has the version ${doc.format}.`);
    const fault = surfaceFault(a);
    if (fault) out.push(`${path}.${fault.path} (${a.id}) ${fault.text}.`);
    for (const p of picturesOfTexture(a.texture)) {
      const first = known.get(p.checksum) ?? p;
      if (!samePicture(first, p)) out.push(`${path}.texture (${a.id}) describes the picture ${p.checksum} differently than another place of the document.`);
      known.set(p.checksum, first);
    }
  });
  const limit = surfaceLimit(known.values());
  if (limit) out.push(`document.appearances: the pictures break the limit ${limit.what} (${limit.actual}, allowed are ${limit.allowed}).`);
  return out;
}

/** The document without these pictures; a texture without any picture left is gone too. The same document when it names none of them. */
export function withoutSurfacePictures(doc: HalfCubeDocument, checksums: ReadonlySet<string>): HalfCubeDocument {
  if (!surfacePicturesOf(doc).some((p) => checksums.has(p.checksum))) return doc;
  const appearances = doc.appearances!.map((a) => {
    if (!picturesOfTexture(a.texture).some((p) => checksums.has(p.checksum))) return a;
    const left: SurfaceTexture = { ...a.texture! };
    for (const role of TEXTURE_ROLES) if (left[role] && checksums.has(left[role].checksum)) delete left[role];
    if (!left.height) delete left.relief;
    const { texture: _texture, ...rest } = a;
    return picturesOfTexture(left).length === 0 ? rest : { ...rest, texture: left };
  });
  return { ...doc, appearances };
}
