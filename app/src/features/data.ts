// The feature overview "Was kann HalfCube?": what the current build can really do for a user. The single source is
// docs/funktionen/funktionen.json (read by this module and published in the repository); nothing is copied. parseFeatures checks the
// shape when the module loads, and a unit test feeds it the real file, so a broken entry fails CI instead of the program.
import featuresFile from "../../../docs/funktionen/funktionen.json" with { type: "json" };
import keyNamesFile from "./key-names.json" with { type: "json" };
import { contentLanguage, type ContentLanguage, type Language } from "../i18n/registry.ts";

/** A text of the overview. It exists in German and English; every other language shows the English one. */
export interface Localised {
  de: string;
  en: string;
}

export interface FeatureItem {
  title: Localised;
  note?: Localised;
  /** Keyboard keys, language-neutral as written in the file: "L", "Ctrl+Z, Ctrl+Y", "1–0". One key cap per comma-separated combination. */
  key?: string;
  /** Sub-entries, one level deep at most. */
  items?: FeatureItem[];
}

/** The six product areas of the changelog, in their fixed order (owner, 2026-11-26). */
export const featureAreaIds = ["sketch", "body", "view", "ui", "install", "general"] as const;
export type FeatureAreaId = (typeof featureAreaIds)[number];

export interface FeatureArea {
  id: FeatureAreaId;
  title: Localised;
  /** One short line for the card on the welcome screen. */
  summary: Localised;
  items: FeatureItem[];
}

export interface FeatureCatalogue {
  version: number;
  areas: FeatureArea[];
}

export function isFeatureAreaId(value: unknown): value is FeatureAreaId {
  return typeof value === "string" && (featureAreaIds as readonly string[]).includes(value);
}

/** The text in the given language. */
export function pick(text: Localised, language: Language): string {
  return text[contentLanguage(language)];
}

// ---------- keys ----------

const modifiers = ["Ctrl", "Shift", "Alt"] as const;
const namedKeys = ["Del", "Esc", "Enter", "Tab", "Backspace", "Space", "Home", "End"] as const;

/** One key token: a letter, digit or sign, F1 to F12, a named key, or a range like "1–0". */
function isKeyToken(token: string): boolean {
  return (
    (namedKeys as readonly string[]).includes(token) ||
    /^F([1-9]|1[0-2])$/.test(token) ||
    /^[A-Z0-9]$/.test(token) ||
    /^[A-Z0-9]–[A-Z0-9]$/.test(token) ||
    /^[[\]+\-,.;/=]$/.test(token)
  );
}

/** A combination such as "Ctrl+Shift+S": zero or more modifiers, then exactly one key. */
export function isKeyCombo(combo: string): boolean {
  const tokens = combo.split("+");
  // A lone "+" key is written "+" and splits into two empty tokens.
  if (combo === "+") return true;
  const last = tokens[tokens.length - 1] ?? "";
  const mods = tokens.slice(0, -1);
  return isKeyToken(last) && mods.every((m) => (modifiers as readonly string[]).includes(m)) && new Set(mods).size === mods.length;
}

/** The combinations of a `key` value ("Ctrl+Z, Ctrl+Y" gives two). Throws on an invalid one. */
export function keyCombos(key: string): string[] {
  const combos = key.split(", ");
  for (const combo of combos) {
    if (!isKeyCombo(combo)) throw new Error(`Invalid key "${combo}" (language-neutral names such as Ctrl, Shift, Del; combinations joined by ", ").`);
  }
  return combos;
}

/** What the key caps say instead of the names in the file; a key that is not listed keeps its name. */
const keyNames: Readonly<Record<ContentLanguage, Readonly<Record<string, string>>>> = keyNamesFile;

/** The text of one key cap in the language, e.g. "Ctrl+Z" gives "Strg+Z" in German. */
export function keyLabel(combo: string, language: Language): string {
  if (combo === "+") return combo;
  const names = keyNames[contentLanguage(language)];
  return combo
    .split("+")
    .map((token) => names[token] ?? token)
    .join("+");
}

/** The key caps of a `key` value in the language, one label per combination. */
export function keyCaps(key: string, language: Language): string[] {
  return keyCombos(key).map((combo) => keyLabel(combo, language));
}

// ---------- validation ----------

const itemFields = new Set(["title", "note", "key", "items"]);
const areaFields = new Set(["id", "title", "summary", "items"]);

function fail(path: string, message: string): never {
  throw new Error(`funktionen.json ${path}: ${message}`);
}

function object(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail(path, "must be an object.");
  return value as Record<string, unknown>;
}

function localised(value: unknown, path: string): Localised {
  const o = object(value, path);
  for (const name of Object.keys(o)) if (name !== "de" && name !== "en") fail(path, `unknown language "${name}" (only de and en).`);
  const out: Partial<Localised> = {};
  for (const language of ["de", "en"] as const) {
    const text = o[language];
    if (typeof text !== "string" || text.trim() === "") fail(`${path}.${language}`, "must be a non-empty string.");
    if (text !== text.trim()) fail(`${path}.${language}`, "must not start or end with a space.");
    out[language] = text;
  }
  return out as Localised;
}

function parseItem(value: unknown, path: string, depth: number): FeatureItem {
  const o = object(value, path);
  for (const name of Object.keys(o)) if (!itemFields.has(name)) fail(path, `unknown field "${name}".`);
  const item: FeatureItem = { title: localised(o.title, `${path}.title`) };
  if (o.note !== undefined) item.note = localised(o.note, `${path}.note`);
  if (o.key !== undefined) {
    if (typeof o.key !== "string") fail(`${path}.key`, "must be a string.");
    try {
      keyCombos(o.key);
    } catch (error) {
      fail(`${path}.key`, error instanceof Error ? error.message : String(error));
    }
    item.key = o.key;
  }
  if (o.items !== undefined) {
    if (depth >= 1) fail(`${path}.items`, "entries nest one level deep at most.");
    if (!Array.isArray(o.items) || o.items.length === 0) fail(`${path}.items`, "must be a non-empty list (leave it out when there are no sub-entries).");
    item.items = o.items.map((child, i) => parseItem(child, `${path}.items[${i}]`, depth + 1));
  }
  return item;
}

/** Validates the content of funktionen.json and returns it typed; throws with the path of the first problem. */
export function parseFeatures(raw: unknown): FeatureCatalogue {
  const o = object(raw, "(root)");
  if (typeof o.version !== "number" || !Number.isInteger(o.version) || o.version < 1) fail("version", "must be a positive integer.");
  if (!Array.isArray(o.areas)) fail("areas", "must be a list.");
  if (o.areas.length !== featureAreaIds.length) fail("areas", `must hold exactly the ${featureAreaIds.length} areas ${featureAreaIds.join(", ")}.`);
  const areas = o.areas.map((value, index): FeatureArea => {
    const path = `areas[${index}]`;
    const a = object(value, path);
    for (const name of Object.keys(a)) if (!areaFields.has(name)) fail(path, `unknown field "${name}".`);
    const expected = featureAreaIds[index];
    if (a.id !== expected) fail(`${path}.id`, `must be "${expected}" (the fixed order of the changelog areas).`);
    if (!Array.isArray(a.items) || a.items.length === 0) fail(`${path}.items`, "must be a non-empty list.");
    return {
      id: expected as FeatureAreaId,
      title: localised(a.title, `${path}.title`),
      summary: localised(a.summary, `${path}.summary`),
      items: a.items.map((item, i) => parseItem(item, `${path}.items[${i}]`, 0)),
    };
  });
  return { version: o.version, areas };
}

export const features: FeatureCatalogue = parseFeatures(featuresFile);

/** The area with this id, or undefined. */
export function areaById(catalogue: FeatureCatalogue, id: string | null | undefined): FeatureArea | undefined {
  return catalogue.areas.find((area) => area.id === id);
}

/** The number of entries of an area: its top-level entries (sub-entries belong to them). */
export function entryCount(area: FeatureArea): number {
  return area.items.length;
}

/** The number of entries in all areas. */
export function totalEntries(catalogue: FeatureCatalogue): number {
  return catalogue.areas.reduce((sum, area) => sum + entryCount(area), 0);
}
