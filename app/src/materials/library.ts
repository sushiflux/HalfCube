// Reading and checking the material library (library.json). Strict: a file with an unknown field, a value outside its range, a missing source, a name
// in only one language or an appearance that does not exist is refused with every problem named by its path, so a wrong entry never reaches a
// document silently. Pure functions, tested in Node; the library file itself is data, not code.
import { MAX_MATERIAL_DENSITY } from "../engine/generated/protocol.ts";
import type { AppearanceInput, MaterialInput } from "../document/materials.ts";
import type { LibraryAppearance, LibraryMaterial, LibrarySource, MaterialLibrary } from "./types.ts";
import type { Language } from "../i18n/registry.ts";
import { libraryName } from "../i18n/core.ts";

/** The format version of library.json this program reads. */
export const LIBRARY_VERSION = 1;

export type LibraryParse = { ok: true; library: MaterialLibrary } | { ok: false; problems: string[] };

const KEY = /^[a-z0-9]+$/;
const COLOUR = /^#[0-9a-fA-F]{6}$/;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const isUnit = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;

/** True for a day written YYYY-MM-DD that exists on the calendar. */
function isDay(v: unknown): boolean {
  const m = typeof v === "string" ? DAY.exec(v) : null;
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/** The members of `value` that are not in `known` are problems; `value` must be an object (answered false otherwise, with the problem). */
function checkObject(value: unknown, known: readonly string[], path: string, out: string[]): value is Record<string, unknown> {
  if (!isObject(value)) {
    out.push(`${path} must be an object.`);
    return false;
  }
  for (const k of Object.keys(value)) if (!known.includes(k)) out.push(`${path}.${k} is not a field of this object.`);
  return true;
}

function checkSource(value: unknown, path: string, out: string[]): void {
  if (!checkObject(value, ["title", "url", "accessed", "note"], path, out)) return;
  if (!isText(value.title)) out.push(`${path}.title must be a text that is not empty.`);
  if (typeof value.url !== "string" || !/^https:\/\/[^\s/]+\S*$/.test(value.url)) out.push(`${path}.url must be an https address.`);
  if (!isDay(value.accessed)) out.push(`${path}.accessed must be a day written YYYY-MM-DD.`);
  if (value.note !== undefined && typeof value.note !== "string") out.push(`${path}.note must be a text.`);
}

function checkName(value: unknown, path: string, out: string[]): void {
  if (!checkObject(value, ["de", "en"], path, out)) return;
  for (const lang of ["de", "en"] as const) if (!isText(value[lang])) out.push(`${path}.${lang} must be a text that is not empty.`);
}

function checkKey(value: unknown, seen: Set<string>, path: string, out: string[]): void {
  if (typeof value !== "string" || !KEY.test(value)) {
    out.push(`${path}.key must be lowercase letters and digits.`);
    return;
  }
  if (seen.has(value)) out.push(`${path}.key "${value}" is used twice.`);
  seen.add(value);
}

/** Checks the parsed content of library.json (any value). */
export function parseMaterialLibrary(raw: unknown): LibraryParse {
  const out: string[] = [];
  if (!checkObject(raw, ["version", "materials", "appearances"], "library", out)) return { ok: false, problems: out };
  if (raw.version !== LIBRARY_VERSION) out.push(`library.version must be ${LIBRARY_VERSION}, got ${JSON.stringify(raw.version) ?? "nothing"}.`);
  const appearanceKeys = new Set<string>();
  if (!Array.isArray(raw.appearances)) out.push("library.appearances must be a list.");
  else {
    raw.appearances.forEach((a: unknown, i) => {
      const path = `library.appearances[${i}]`;
      if (!checkObject(a, ["key", "name", "baseColor", "metalness", "roughness", "source"], path, out)) return;
      checkKey(a.key, appearanceKeys, path, out);
      checkName(a.name, `${path}.name`, out);
      if (typeof a.baseColor !== "string" || !COLOUR.test(a.baseColor)) out.push(`${path}.baseColor must be a colour written #rrggbb.`);
      if (!isUnit(a.metalness)) out.push(`${path}.metalness must be a number from 0 to 1.`);
      if (!isUnit(a.roughness)) out.push(`${path}.roughness must be a number from 0 to 1.`);
      checkSource(a.source, `${path}.source`, out);
    });
  }
  const materialKeys = new Set<string>();
  if (!Array.isArray(raw.materials)) out.push("library.materials must be a list.");
  else {
    raw.materials.forEach((m: unknown, i) => {
      const path = `library.materials[${i}]`;
      if (!checkObject(m, ["key", "name", "density", "appearance", "source"], path, out)) return;
      checkKey(m.key, materialKeys, path, out);
      checkName(m.name, `${path}.name`, out);
      if (typeof m.density !== "number" || !Number.isFinite(m.density) || m.density <= 0 || m.density > MAX_MATERIAL_DENSITY)
        out.push(`${path}.density must be a number above 0 and at most ${MAX_MATERIAL_DENSITY} (g/cm^3).`);
      if (m.appearance !== undefined && (typeof m.appearance !== "string" || !appearanceKeys.has(m.appearance)))
        out.push(`${path}.appearance names ${JSON.stringify(m.appearance)}, which is no appearance of the library.`);
      checkSource(m.source, `${path}.source`, out);
    });
  }
  return out.length === 0 ? { ok: true, library: raw as unknown as MaterialLibrary } : { ok: false, problems: out };
}

/** Checks the text of library.json; a text that is no JSON is one problem. */
export function parseMaterialLibraryText(text: string): LibraryParse {
  try {
    return parseMaterialLibrary(JSON.parse(text) as unknown);
  } catch (e) {
    return { ok: false, problems: [`library is no JSON: ${e instanceof Error ? e.message : String(e)}`] };
  }
}

export const libraryMaterial = (library: MaterialLibrary, key: string): LibraryMaterial | undefined => library.materials.find((m) => m.key === key);
export const libraryAppearance = (library: MaterialLibrary, key: string): LibraryAppearance | undefined => library.appearances.find((a) => a.key === key);

/** The text of a library source as one line for a list or tooltip ("Title (day)"; the note after a dash). */
export function sourceLine(source: LibrarySource): string {
  const base = `${source.title} (${source.accessed})`;
  return source.note ? `${base} - ${source.note}` : base;
}

/** What to add to a document for a library material: the values are copied, the link back is kept in libraryId. `appearance` is the document id of the copied appearance, when there is one. */
export function materialFromLibrary(entry: LibraryMaterial, lang: Language, appearance?: string): MaterialInput {
  return { name: libraryName("materials", entry, lang), density: entry.density, source: "library", libraryId: entry.key, ...(appearance === undefined ? {} : { appearance }) };
}

/** What to add to a document for a library appearance. */
export function appearanceFromLibrary(entry: LibraryAppearance, lang: Language): AppearanceInput {
  return { name: libraryName("appearances", entry, lang), baseColor: entry.baseColor, metalness: entry.metalness, roughness: entry.roughness, source: "library", libraryId: entry.key };
}
