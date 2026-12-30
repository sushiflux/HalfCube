// The surfaces the program ships (surfaces/): a list (surfaces.json), the pictures it names and a ball of each surface for a tile. A surface that is used is copied
// into the project with its pictures, so the project looks the same on every computer and with every version of the program.
//
// The pictures are files of the program, loaded when a surface is used, and go the same way as a picture the user chooses (surface-pictures.ts). The list is strict:
// a wrong entry stops the program at its first use instead of reaching a document; the test of the list makes sure there is none.
// Code that runs outside the bundler must not import this file: import.meta.glob exists only under Vite and Vitest.
import { isEntryName, type AppearanceInput } from "../document/materials.ts";
import { surfaceFault, surfaceLimit, TEXTURE_ROLES, type TextureRole } from "../document/surface.ts";
import type { SurfacePicture, SurfaceTexture } from "../document/types.ts";
import type { Language } from "../i18n/registry.ts";
import type { PictureTaken, SurfacePictures } from "./surface-pictures.ts";
import listFile from "./surfaces/surfaces.json" with { type: "json" };

/** A text in the languages it is there in; English always is. */
type Texts = Readonly<Partial<Record<Language, string>> & { de: string; en: string }>;

export interface ShippedSurface {
  /** Unique, lowercase letters and digits. */
  key: string;
  /** Key of the group it is listed under. */
  group: string;
  name: Texts;
  /** More words it is found by. */
  search: Texts;
  /** The average of the colour and the roughness picture where there is one: what is left at a strength of 0. */
  baseColor: string;
  metalness: number;
  roughness: number;
  clearcoat?: number;
  /** As in the document, with the names of files in place of the pictures. */
  texture: Omit<SurfaceTexture, TextureRole> & { [K in TextureRole]?: string };
  /** File of the ball for a tile, and how wide the ball in it is in mm. */
  ball: string;
  ballSize: number;
}

export interface ShippedSurfaceList {
  version: 1;
  groups: { key: string; name: Texts }[];
  surfaces: ShippedSurface[];
  pictures: (SurfacePicture & { file: string; source: { origin: string; title: string; author: string; url?: string; licence: string; accessed?: string; changes: string } })[];
}

/** The mark of a shipped surface in Appearance.libraryId, so that it is never taken for an entry of the material library. */
export const SHIPPED_SURFACE_PREFIX = "surface/";

const urls = import.meta.glob<string>("./surfaces/**/*.{jpg,png,webp}", { eager: true, query: "?url&no-inline", import: "default" });
const FOLDER = "./surfaces/";
/** The picture files of the folder. */
export const shippedSurfaceFiles = (): string[] => Object.keys(urls).map((path) => path.slice(FOLDER.length));
/** The address of a picture file (a ball for a tile, for example). */
export const shippedSurfaceUrl = (file: string): string | undefined => urls[`${FOLDER}${file}`];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const isUnit = (v: unknown): boolean => typeof v === "number" && v >= 0 && v <= 1;

/** What is wrong with a list, each with its path (empty: nothing). `files`: the picture files there are. */
export function shippedSurfaceProblems(raw: unknown, files: readonly string[]): string[] {
  const out: string[] = [];
  const fieldsOf = (v: unknown, fields: readonly string[], path: string): v is Record<string, unknown> => {
    if (!isObject(v)) {
      out.push(`${path} must be an object.`);
      return false;
    }
    for (const k of Object.keys(v)) if (!fields.includes(k)) out.push(`${path}.${k} is not a field of this object.`);
    return true;
  };
  const key = (v: unknown, seen: Set<string>, path: string): void => {
    if (typeof v !== "string" || !/^[a-z0-9]+$/.test(v)) out.push(`${path}.key must be lowercase letters and digits.`);
    else if (seen.has(v)) out.push(`${path}.key "${v}" is used twice.`);
    else seen.add(v);
  };
  const texts = (v: unknown, path: string, right: (text: string) => boolean): void => {
    if (!isObject(v) || !isText(v.de) || !isText(v.en) || !Object.values(v).every((t) => isText(t) && right(t))) out.push(`${path} must have the texts de and en, and no empty or overlong one.`);
  };
  if (!fieldsOf(raw, ["version", "groups", "surfaces", "pictures"], "list")) return out;
  const { version, groups, surfaces, pictures } = raw;
  if (version !== 1 || !Array.isArray(groups) || !Array.isArray(surfaces) || !Array.isArray(pictures)) return [...out, "the list must have the version 1 and the lists groups, surfaces and pictures."];

  const facts = new Map<string, SurfacePicture>();
  pictures.forEach((p: unknown, i) => {
    const path = `pictures[${i}]`;
    if (!fieldsOf(p, ["file", "checksum", "type", "width", "height", "bytes", "source"], path)) return;
    if (!files.includes(p.file as string)) out.push(`${path}.file names no file of the folder: ${JSON.stringify(p.file)}.`);
    else if (facts.has(p.file as string)) out.push(`${path}.file is listed twice: ${p.file as string}.`);
    facts.set(p.file as string, { checksum: p.checksum, type: p.type, width: p.width, height: p.height, bytes: p.bytes } as SurfacePicture);
    const s = p.source;
    if (!fieldsOf(s, ["origin", "title", "author", "url", "licence", "accessed", "changes"], `${path}.source`)) return;
    const read = typeof s.url === "string" && /^https:\/\/\S+$/.test(s.url) && typeof s.accessed === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s.accessed);
    if (![s.origin, s.title, s.author, s.licence, s.changes].every(isText) || (!read && (s.url !== undefined || s.accessed !== undefined)))
      out.push(`${path}.source must name origin, title, author, licence and changes, and for a picture from elsewhere an https address and the day it was read.`);
  });

  const groupKeys = new Set<string>(), keys = new Set<string>(), used = new Set<string>();
  groups.forEach((g: unknown, i) => {
    if (!fieldsOf(g, ["key", "name"], `groups[${i}]`)) return;
    key(g.key, groupKeys, `groups[${i}]`);
    texts(g.name, `groups[${i}].name`, () => true);
  });
  surfaces.forEach((s: unknown, i) => {
    const path = `surfaces[${i}]${isObject(s) && isText(s.key) ? ` (${s.key})` : ""}`;
    if (!fieldsOf(s, ["key", "group", "name", "search", "baseColor", "metalness", "roughness", "clearcoat", "texture", "ball", "ballSize"], path)) return;
    key(s.key, keys, path);
    if (!groupKeys.has(s.group as string)) out.push(`${path}.group names no group of the list.`);
    texts(s.name, `${path}.name`, isEntryName);
    texts(s.search, `${path}.search`, () => true);
    if (typeof s.baseColor !== "string" || !/^#[0-9a-fA-F]{6}$/.test(s.baseColor)) out.push(`${path}.baseColor must be a colour written #rrggbb.`);
    if (!isUnit(s.metalness) || !isUnit(s.roughness)) out.push(`${path}.metalness and roughness must be from 0 to 1.`);
    if (!files.includes(s.ball as string)) out.push(`${path}.ball names no file of the folder: ${JSON.stringify(s.ball)}.`);
    if (typeof s.ballSize !== "number" || !(s.ballSize > 0)) out.push(`${path}.ballSize must be above 0.`);
    const texture = s.texture;
    if (!fieldsOf(texture, ["color", "roughness", "height", "tileWidth", "tileHeight", "rotation", "relief", "strength", "seamless"], `${path}.texture`)) return;
    const real: Record<string, unknown> = { ...texture };
    for (const role of TEXTURE_ROLES) {
      if (texture[role] === undefined) continue;
      const file = texture[role] as string;
      used.add(file);
      real[role] = facts.get(file);
      if (real[role] === undefined) out.push(`${path}.texture.${role} names no picture of the list: ${JSON.stringify(file)}.`);
    }
    const surface = { texture: real as unknown as SurfaceTexture, ...(s.clearcoat === undefined ? {} : { clearcoat: s.clearcoat as number }) };
    const fault = surfaceFault(surface), limit = surfaceLimit(TEXTURE_ROLES.flatMap((role) => (surface.texture[role] ? [surface.texture[role]] : [])));
    if (fault) out.push(`${path}.${fault.path} ${fault.text}.`);
    if (limit) out.push(`${path} breaks the limit ${limit.what}.`);
  });
  for (const file of facts.keys()) if (!used.has(file)) out.push(`pictures: no surface uses ${file}.`);
  return out;
}

let checked: ShippedSurfaceList | null = null;

/** The shipped surfaces in the order of the list. Throws with every problem of the list when it is not valid. */
export function shippedSurfaces(): ShippedSurfaceList {
  if (checked) return checked;
  const problems = shippedSurfaceProblems(listFile, shippedSurfaceFiles());
  if (problems.length > 0) throw new Error(`The list of surfaces (surfaces.json) is not valid:\n${problems.join("\n")}`);
  return (checked = listFile as unknown as ShippedSurfaceList);
}

export const shippedSurface = (key: string): ShippedSurface | undefined => shippedSurfaces().surfaces.find((s) => s.key === key);
/** The text in the language; the English one where the language has none. */
export const shippedText = (texts: Texts, language: Language): string => texts[language] ?? texts.en;

async function loadFile(file: string): Promise<Uint8Array> {
  const url = shippedSurfaceUrl(file), answer = url === undefined ? null : await fetch(url);
  if (!answer?.ok) throw new Error(`The picture ${file} of the program cannot be read (${answer?.status ?? "no such file"}).`);
  return new Uint8Array(await answer.arrayBuffer());
}

/**
 * A shipped surface as an appearance for the document, its pictures taken over. `release`: call it when the document names them, or will not. Refused as a picture of
 * the user would be; rejects when a file of the program cannot be read.
 */
export async function takeShippedSurface(
  s: ShippedSurface,
  pictures: Pick<SurfacePictures, "take">,
  language: Language,
  load: (file: string) => Promise<Uint8Array> = loadFile,
): Promise<{ ok: true; surface: AppearanceInput; release: () => void } | Extract<PictureTaken, { ok: false }>> {
  const releases: (() => void)[] = [];
  const release = (): void => {
    for (const r of releases.splice(0)) r();
  };
  const { color: _color, roughness: _roughness, height: _height, ...lies } = s.texture;
  const texture: SurfaceTexture = { ...lies };
  try {
    for (const role of TEXTURE_ROLES) {
      const file = s.texture[role];
      if (file === undefined) continue;
      const answer = await pictures.take(await load(file));
      if (!answer.ok) {
        release();
        return answer;
      }
      releases.push(answer.release);
      texture[role] = answer.picture;
    }
  } catch (error) {
    release();
    throw error;
  }
  const { baseColor, metalness, roughness, clearcoat } = s;
  return {
    ok: true,
    release,
    surface: { name: shippedText(s.name, language), baseColor, metalness, roughness, source: "library", libraryId: `${SHIPPED_SURFACE_PREFIX}${s.key}`, texture, ...(clearcoat === undefined ? {} : { clearcoat }) },
  };
}
