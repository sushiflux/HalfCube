// The automatic backup of a document whose mesh file is not there any more. A project file without a file its steps name is refused as damaged, so the backup
// gets a file that stands for the missing one: a short text that names the checksum of the original, and the step in the backup names the checksum of that
// text. The container is a sound project file. Reading it turns the step back (withoutPlaceholders), so the restored document is exactly the one that was
// open: the step says that its file is missing, and the file can be found or chosen again. An explicit save never does this; it names the steps and refuses.
// A picture of a surface has a picture for its stand-in: one grey pixel, with the checksum in a comment. Reading it takes the picture out of the surface, which keeps
// its plain values, and names the surface, so that the user is told: with a picture that is nowhere he could not save the project.
// The logo and the other pictures of a drawing are treated like a picture of a surface.
// So has the picture of the surroundings: a small one that is always the same. Reading it takes the picture away, and the mood gives the light again.
import { picturesOfTexture, surfacePicturesOf, TEXTURE_ROLES, withoutSurfacePictures } from "../document/surface.ts";
import { surroundingsOf, withoutSurroundings } from "../document/surroundings.ts";
import { drawingsOf, drawingPicturesOf, withDrawingPictures } from "../document/drawings.ts";
import type { HalfCubeDocument, SurfacePicture, SurfaceTexture } from "../document/types.ts";
import { keepsFile } from "../model/meshes.ts";
import { writeSurroundings } from "../surroundings/rgbe.ts";
import { crc32, sha256Hex } from "./plain-pack.ts";

const PREFIX = "This mesh file was not available when the backup was written. SHA-256 of the original: ";
const LENGTH = PREFIX.length + 64;

const PICTURE_PREFIX = "This picture was not available when the backup was written. SHA-256 of the original: ";
/** Where the comment begins: behind the signature, the header (25 bytes), and the length, the name and the keyword of the comment. */
const PICTURE_TEXT_AT = 8 + 25 + 8 + "Comment\0".length;

/** A PNG file of one grey pixel that names the checksum of the picture it stands for. */
function standInPicture(original: string): Uint8Array<ArrayBuffer> {
  const text = new TextEncoder();
  const chunk = (name: string, data: Uint8Array | number[]): number[] => {
    const body = [...text.encode(name), ...data], crc = new DataView(new ArrayBuffer(8));
    crc.setUint32(0, data.length);
    crc.setUint32(4, crc32(new Uint8Array(body)));
    const [a, b, c, d, ...sum] = new Uint8Array(crc.buffer);
    return [a!, b!, c!, d!, ...body, ...sum];
  };
  return new Uint8Array([
    ...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    ...chunk("IHDR", [0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0]),
    ...chunk("tEXt", text.encode(`Comment\0${PICTURE_PREFIX}${original}`)),
    // One row of one pixel, stored without compression.
    ...chunk("IDAT", [0x78, 0x01, 0x01, 0x02, 0x00, 0xfd, 0xff, 0x00, 0x80, 0x00, 0x82, 0x00, 0x81]),
    ...chunk("IEND", []),
  ]);
}

function isStandInPicture(bytes: Uint8Array): boolean {
  const named = new TextDecoder().decode(bytes.subarray(PICTURE_TEXT_AT + PICTURE_PREFIX.length, PICTURE_TEXT_AT + PICTURE_PREFIX.length + 64));
  if (!/^[0-9a-f]{64}$/.test(named)) return false;
  const made = standInPicture(named);
  return made.length === bytes.length && made.every((b, i) => b === bytes[i]);
}

/** A pattern no picture has that was loaded: almost dark, with a count in red. */
const STAND_IN_SIZE = { width: 32, height: 16 } as const;
let standInLight: Uint8Array<ArrayBuffer> | null = null;
function standInSurroundings(): Uint8Array<ArrayBuffer> {
  const { width, height } = STAND_IN_SIZE;
  standInLight ??= writeSurroundings(width, height, Uint8Array.from({ length: width * height * 4 }, (_, i) => [(i >> 2) & 255, 200, 100, 2][i & 3]!));
  return standInLight;
}
const isStandInSurroundings = (bytes: Uint8Array): boolean => {
  const made = standInSurroundings();
  return made.length === bytes.length && made.every((b, i) => b === bytes[i]);
};

type MeshFile = { readonly checksum: string; readonly bytes: Uint8Array };

/** The document with every step and every surface that names a missing file pointing to what stands for it, and those files by their checksum. */
export async function withPlaceholders(doc: HalfCubeDocument, missing: ReadonlySet<string>): Promise<{ doc: HalfCubeDocument; files: ReadonlyMap<string, Uint8Array> }> {
  const files = new Map<string, Uint8Array>();
  const standIn = new Map<string, string>();
  for (const original of new Set(doc.timeline.flatMap((f) => (keepsFile(f) && missing.has(f.checksum) ? [f.checksum] : [])))) {
    const bytes = new TextEncoder().encode(PREFIX + original);
    const checksum = await sha256Hex(bytes);
    files.set(checksum, bytes);
    standIn.set(original, checksum);
  }
  const pictures = new Map<string, SurfacePicture>();
  for (const { checksum: original } of [...surfacePicturesOf(doc), ...drawingPicturesOf(doc)].filter((p) => missing.has(p.checksum))) {
    if (pictures.has(original)) continue;
    const bytes = standInPicture(original), checksum = await sha256Hex(bytes);
    files.set(checksum, bytes);
    pictures.set(original, { checksum, type: "png", width: 1, height: 1, bytes: bytes.byteLength });
  }
  const complete = withDrawingPictures(repictured(renamed(doc, standIn), pictures), (p) => pictures.get(p.checksum) ?? p);
  const light = surroundingsOf(doc);
  if (!light || !missing.has(light.checksum)) return { doc: complete, files };
  const bytes = standInSurroundings(), checksum = await sha256Hex(bytes);
  files.set(checksum, bytes);
  return { doc: { ...complete, render: { ...complete.render!, surroundings: { name: light.name, checksum, ...STAND_IN_SIZE, bytes: bytes.byteLength } } }, files };
}

/**
 * The document and the files of a container that was read: steps that point to a stand-in name their original file again, surfaces are without the pictures that were
 * lost, and the stand-ins are gone. `lostSurfaces`: the names of those surfaces and of the drawings that lost a logo or another picture, each once, and that of the picture of the surroundings when it was lost.
 */
export function withoutPlaceholders<M extends MeshFile>(doc: HalfCubeDocument, meshes: readonly M[]): { doc: HalfCubeDocument; meshes: readonly M[]; lostSurfaces: readonly string[] } {
  const original = new Map<string, string>();
  const lost = new Set(meshes.filter((m) => isStandInPicture(m.bytes) || isStandInSurroundings(m.bytes)).map((m) => m.checksum));
  const light = surroundingsOf(doc), lightLost = light !== undefined && lost.has(light.checksum);
  for (const { checksum, bytes } of meshes) {
    if (bytes.byteLength !== LENGTH) continue;
    const text = new TextDecoder().decode(bytes);
    const named = text.slice(PREFIX.length);
    if (text.startsWith(PREFIX) && /^[0-9a-f]{64}$/.test(named)) original.set(checksum, named);
  }
  if (original.size === 0 && lost.size === 0) return { doc, meshes, lostSurfaces: [] };
  const lostSurfaces = [
    ...new Set([
      ...(doc.appearances ?? []).filter((a) => picturesOfTexture(a.texture).some((p) => lost.has(p.checksum))),
      ...drawingsOf(doc).filter((d) => drawingPicturesOf({ drawings: [d] }).some((p) => lost.has(p.checksum))),
    ].map((x) => x.name)),
  ];
  if (lightLost) lostSurfaces.push(light.name);
  const left = withDrawingPictures(withoutSurfacePictures(renamed(doc, original), lost), (p) => (lost.has(p.checksum) ? undefined : p));
  return { doc: lightLost ? withoutSurroundings(left) : left, meshes: meshes.filter((m) => !original.has(m.checksum) && !lost.has(m.checksum)), lostSurfaces };
}

function repictured(doc: HalfCubeDocument, pictures: ReadonlyMap<string, SurfacePicture>): HalfCubeDocument {
  if (pictures.size === 0 || !doc.appearances) return doc;
  const other = (texture: SurfaceTexture): SurfaceTexture => {
    const next = { ...texture };
    for (const role of TEXTURE_ROLES) if (next[role]) next[role] = pictures.get(next[role].checksum) ?? next[role];
    return next;
  };
  return { ...doc, appearances: doc.appearances.map((a) => (a.texture ? { ...a, texture: other(a.texture) } : a)) };
}

function renamed(doc: HalfCubeDocument, names: ReadonlyMap<string, string>): HalfCubeDocument {
  return { ...doc, timeline: doc.timeline.map((f) => (keepsFile(f) && names.has(f.checksum) ? { ...f, checksum: names.get(f.checksum)! } : f)) };
}
