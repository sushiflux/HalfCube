// The model of the dialog "Materialien verwalten": the rows of the two lists (appearances and physical materials) from the document and the shipped library,
// the filters and the search, the live reading of a typed name or density, and the actions on the document (add, copy, delete, change) as one undo step each
// through document/materials.ts. Pure functions, no React: the dialog and the tests use them alike. Own materials live in the document only (no tree node).
import { MAX_MATERIAL_DENSITY, MAX_MATERIAL_NAME_CHARS } from "../../engine/generated/protocol.ts";
import { branding } from "../../branding.ts";
import { askForDialog, type DialogAnswer, type DialogRequest } from "../../commands/dialog-request.ts";
import {
  addAppearance,
  addMaterial,
  appearanceUsage,
  appearancesOf,
  deleteAppearance,
  materialUsage,
  materialsOf,
  nameLength,
  updateAppearance,
  updateMaterial,
  type AppearancePatch,
  type EntryResult,
  type MaterialPatch,
} from "../../document/materials.ts";
import { storedSurface } from "../../document/surface.ts";
import { linkedRefusalMessage, type LinkedRefusal } from "../../document/link-lock.ts";
import type { DocumentStore } from "../../document/store.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { ballOf, glassInUse, lookOf, type BallLook } from "../../materials/appearance.ts";
import { documentCopyOfAppearance } from "../../materials/assign.ts";
import { deleteMaterialAndSurface } from "../../materials/surface-edit.ts";
import type { GlassKind } from "../../materials/glass.ts";
import { appearanceFromLibrary, libraryAppearance, libraryMaterial, materialFromLibrary, parseMaterialLibrary, sourceLine } from "../../materials/library.ts";
import { ownAppearance } from "../../materials/own-look.ts";
import type { MaterialLibrary } from "../../materials/types.ts";
import { checkNumber } from "../../ui/colour-picker/colour-model.ts";
import type { Language } from "../../i18n/registry.ts";
import { libraryName } from "../../i18n/core.ts";

export type MaterialsTab = "appearance" | "physical";
export const MATERIALS_TABS: readonly MaterialsTab[] = ["appearance", "physical"];

export type MaterialsFilter = "all" | "document" | "library" | "own";
export const MATERIALS_FILTERS: readonly MaterialsFilter[] = ["all", "document", "library", "own"];

/** Where a row comes from: an entry of the document, or one of the shipped library (read-only until it is copied into the document). */
export type EntryOrigin = "document" | "library";

/** How an entry came to be: shipped in the library, copied from it into the document, or made by the user. */
export type SourceKind = "library" | "copy" | "own";

interface RowBase {
  /** "doc:<id>" for an entry of the document, "lib:<key>" for one of the library: unique over both lists of a tab. */
  key: string;
  origin: EntryOrigin;
  /** The id in the document; null for a library row. */
  id: string | null;
  /** The key in the library (a library row, or a copy made from it); null for an own entry. */
  libraryKey: string | null;
  name: string;
  sourceKind: SourceKind;
  /** How many bodies use it (always 0 for a library row). */
  usage: number;
  /** Where the library took the value from, as one line; null when the entry has no library source. */
  sourceLine: string | null;
}

export interface AppearanceRow extends RowBase {
  kind: "appearance";
  baseColor: string;
  metalness: number;
  roughness: number;
  /** A see-through body of the document shows it as this clear matter (materials/appearance.ts, glassInUse); absent: none does. */
  through?: GlassKind;
}

/** What the ball of a row is drawn with, with the values the row has now (also in the middle of a change). */
export const ballOfRow = (row: Pick<AppearanceRow, "baseColor" | "metalness" | "roughness" | "libraryKey" | "through">): BallLook =>
  ballOf(lookOf({ baseColor: row.baseColor, metalness: row.metalness, roughness: row.roughness, ...(row.libraryKey === null ? {} : { libraryId: row.libraryKey }) }), row.through);

export interface MaterialRow extends RowBase {
  kind: "material";
  /** g/cm^3. */
  density: number;
}

export type EntryRow = AppearanceRow | MaterialRow;

export const docKey = (id: string): string => `doc:${id}`;
export const libKey = (key: string): string => `lib:${key}`;

const sourceOf = (source: "library" | "custom"): SourceKind => (source === "library" ? "copy" : "own");

// ---------------------------------------------------------------------------------------------------------------------------------- the library

const EMPTY_LIBRARY: MaterialLibrary = { version: 1, materials: [], appearances: [] };

/** The shipped library as the dialog reads it: the checked library, or an empty one and the problems that made the file unusable. */
export interface BundledLibrary {
  library: MaterialLibrary;
  problems: string[];
}

/** Reads what a glob over the library file found (nothing, or the parsed JSON): a missing file is an empty library, a file with problems is refused with all of them. */
export function libraryFromGlob(found: Readonly<Record<string, unknown>>): BundledLibrary {
  const raw = Object.values(found)[0];
  if (raw === undefined) return { library: EMPTY_LIBRARY, problems: [] };
  const parsed = parseMaterialLibrary(raw);
  return parsed.ok ? { library: parsed.library, problems: [] } : { library: EMPTY_LIBRARY, problems: parsed.problems };
}

// The file is found by a glob so the dialog works while the library is not shipped yet (it then lists no library entries).
const found = import.meta.glob<unknown>("../../materials/library.json", { eager: true, import: "default" });
let bundled: BundledLibrary | null = null;

/** The library the program ships (read and checked once). */
export function bundledLibrary(): BundledLibrary {
  bundled ??= libraryFromGlob(found);
  return bundled;
}

// ---------------------------------------------------------------------------------------------------------------------------------- the rows

/** The appearances of the document, in document order, then those of the library. */
export function appearanceRows(doc: HalfCubeDocument, library: MaterialLibrary, lang: Language): AppearanceRow[] {
  const glass = glassInUse(doc);
  const own = appearancesOf(doc).map(
    (a): AppearanceRow => ({
      ...(glass.has(a.id) ? { through: glass.get(a.id)! } : {}),
      kind: "appearance",
      key: docKey(a.id),
      origin: "document",
      id: a.id,
      libraryKey: a.libraryId ?? null,
      name: a.name,
      sourceKind: sourceOf(a.source),
      usage: appearanceUsage(doc, a.id),
      sourceLine: a.libraryId !== undefined ? sourceOfLibrary(libraryAppearance(library, a.libraryId)?.source) : null,
      baseColor: a.baseColor,
      metalness: a.metalness,
      roughness: a.roughness,
    }),
  );
  const shipped = library.appearances.map(
    (a): AppearanceRow => ({
      kind: "appearance",
      key: libKey(a.key),
      origin: "library",
      id: null,
      libraryKey: a.key,
      name: libraryName("appearances", a, lang),
      sourceKind: "library",
      usage: 0,
      sourceLine: sourceLine(a.source),
      baseColor: a.baseColor,
      metalness: a.metalness,
      roughness: a.roughness,
    }),
  );
  return [...own, ...shipped];
}

/** The physical materials of the document, in document order, then those of the library. */
export function materialRows(doc: HalfCubeDocument, library: MaterialLibrary, lang: Language): MaterialRow[] {
  const own = materialsOf(doc).map(
    (m): MaterialRow => ({
      kind: "material",
      key: docKey(m.id),
      origin: "document",
      id: m.id,
      libraryKey: m.libraryId ?? null,
      name: m.name,
      sourceKind: sourceOf(m.source),
      usage: materialUsage(doc, m.id),
      sourceLine: m.libraryId !== undefined ? sourceOfLibrary(libraryMaterial(library, m.libraryId)?.source) : null,
      density: m.density,
    }),
  );
  const shipped = library.materials.map(
    (m): MaterialRow => ({
      kind: "material",
      key: libKey(m.key),
      origin: "library",
      id: null,
      libraryKey: m.key,
      name: libraryName("materials", m, lang),
      sourceKind: "library",
      usage: 0,
      sourceLine: sourceLine(m.source),
      density: m.density,
    }),
  );
  return [...own, ...shipped];
}

function sourceOfLibrary(source: Parameters<typeof sourceLine>[0] | undefined): string | null {
  return source === undefined ? null : sourceLine(source);
}

/** Whether a row is shown by the filter: Alle shows both groups, Im Dokument and Bibliothek one each, Eigene the entries of the document the user made. */
export function matchesFilter(row: EntryRow, filter: MaterialsFilter): boolean {
  switch (filter) {
    case "all":
      return true;
    case "document":
      return row.origin === "document";
    case "library":
      return row.origin === "library";
    case "own":
      return row.origin === "document" && row.sourceKind === "own";
  }
}

/** The rows the list shows: those of the filter whose name contains the search text (case does not matter). */
export function visibleRows<R extends EntryRow>(rows: readonly R[], filter: MaterialsFilter, query: string): R[] {
  const q = query.trim().toLowerCase();
  return rows.filter((row) => matchesFilter(row, filter) && (q === "" || row.name.toLowerCase().includes(q)));
}

export interface RowGroups<R extends EntryRow> {
  document: R[];
  library: R[];
}

/** The shown rows split into the two groups of the list, each in its own order. */
export function groupRows<R extends EntryRow>(rows: readonly R[]): RowGroups<R> {
  return { document: rows.filter((r) => r.origin === "document"), library: rows.filter((r) => r.origin === "library") };
}

/** The row with this key, or null. */
export function findRow<R extends EntryRow>(rows: readonly R[], key: string | null): R | null {
  return key === null ? null : (rows.find((r) => r.key === key) ?? null);
}

/** The keys in the order the list shows them (the group of the document first), for the arrow keys. */
export function listOrder(groups: RowGroups<EntryRow>): string[] {
  return [...groups.document, ...groups.library].map((r) => r.key);
}

/** Where an arrow, Home or End key takes the choice in a list: the key of the new row, or the same one at an end. Nothing chosen: Down and Home go to the first row, Up and End to the last. */
export function moveChoice(order: readonly string[], current: string | null, key: string): string | null {
  if (order.length === 0) return null;
  const at = current === null ? -1 : order.indexOf(current);
  switch (key) {
    case "ArrowDown":
      return order[Math.min(order.length - 1, at + 1)] ?? null;
    case "ArrowUp":
      return order[at < 0 ? order.length - 1 : Math.max(0, at - 1)] ?? null;
    case "Home":
      return order[0] ?? null;
    case "End":
      return order[order.length - 1] ?? null;
    default:
      return null;
  }
}

/** The row to choose after the row with `key` left the list: the one that now stands in its place, else the one before it; null when nothing is left. */
export function choiceAfterRemoval(orderBefore: readonly string[], key: string): string | null {
  const at = orderBefore.indexOf(key);
  if (at < 0) return null;
  return orderBefore[at + 1] ?? orderBefore[at - 1] ?? null;
}

// ---------------------------------------------------------------------------------------------------------------------------------- names

/** The first of "Base", "Base (2)", "Base (3)" ... that no name in `taken` has (case does not matter). */
export function freeName(taken: Iterable<string>, base: string): string {
  const used = new Set([...taken].map((n) => n.trim().toLowerCase()));
  if (!used.has(base.trim().toLowerCase())) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base} (${n})`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}

/** The name of a copy of an entry: "Base (Kopie)", "Base (Kopie 2)" ... (`word` is the word for a copy in the interface language). */
export function copyName(taken: Iterable<string>, base: string, word: string): string {
  const used = new Set([...taken].map((n) => n.trim().toLowerCase()));
  const first = `${base} (${word})`;
  if (!used.has(first.toLowerCase())) return first;
  for (let n = 2; ; n++) {
    const candidate = `${base} (${word} ${n})`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}

/** The name of a new entry: "Neues Erscheinungsbild", "Neues Erscheinungsbild 2" ... */
export function numberedName(taken: Iterable<string>, base: string): string {
  const used = new Set([...taken].map((n) => n.trim().toLowerCase()));
  if (!used.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) if (!used.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
}

export type NameProblem = { problem: "empty" } | { problem: "taken"; name: string } | { problem: "tooLong"; max: number };

/** What is wrong with a typed name for the entry `selfKey` (null: it is fine): empty, or the name of another entry of the document of the same list. */
export function checkName(rows: readonly EntryRow[], selfKey: string | null, text: string): NameProblem | null {
  const name = text.trim();
  if (name === "") return { problem: "empty" };
  if (nameLength(name) > MAX_MATERIAL_NAME_CHARS) return { problem: "tooLong", max: MAX_MATERIAL_NAME_CHARS };
  const clash = rows.some((r) => r.origin === "document" && r.key !== selfKey && r.name.trim().toLowerCase() === name.toLowerCase());
  return clash ? { problem: "taken", name } : null;
}

// ---------------------------------------------------------------------------------------------------------------------------------- numbers

export type DensityCheck = { state: "empty" } | { state: "ok"; value: number } | { state: "notNumber" } | { state: "tooSmall" } | { state: "tooBig"; value: number };

/** Reads a typed density in g/cm^3 (decimal comma or point): above 0 and at most MAX_MATERIAL_DENSITY, the rule the document keeps. */
export function checkDensity(text: string): DensityCheck {
  const r = checkNumber(text, -Infinity, Infinity);
  if (r.state === "empty" || r.state === "notNumber") return r;
  if (r.state === "range" || r.state === "ok") {
    if (r.value <= 0) return { state: "tooSmall" };
    if (r.value > MAX_MATERIAL_DENSITY) return { state: "tooBig", value: r.value };
    return { state: "ok", value: r.value };
  }
  return { state: "notNumber" };
}

/** A density as the field shows it: at most three decimals, none that are zero, the decimal comma in German. */
export function formatDensity(value: number, decimalComma: boolean): string {
  const text = String(Number(value.toFixed(3)));
  return decimalComma ? text.replace(".", ",") : text;
}

/** A share from 0 to 1 as the percentage the fields show ("0.9" -> "90"). */
export const toPercent = (share: number): number => Math.round(share * 100);

/** The share of a percentage typed or dragged (0 to 100 -> 0 to 1, rounded to two decimals so 90 % is exactly 0.9). */
export const fromPercent = (percent: number): number => Math.round(percent) / 100;

export { MAX_MATERIAL_DENSITY };

// ---------------------------------------------------------------------------------------------------------------------------------- actions on the document

/** The result of an action: the key of the row it made or changed, or why it did not work (an English technical text for the failure notice). */
export type ActionResult = { ok: true; key: string } | { ok: false; reason: string; linked?: LinkedRefusal };

const failure = (r: Extract<EntryResult, { ok: false }>): ActionResult => ({
  ok: false,
  ...(r.reason === "linked" ? { linked: r.refusal } : {}),
  reason: r.reason === "linked" ? linkedRefusalMessage(r.refusal) : r.reason === "invalid" ? `The value of "${r.field}" is not valid.` : r.reason === "too_many" ? `The document holds ${r.max} entries of this kind already; that is the most.` : r.reason === "limit" ? `The pictures of the appearances break the limit ${r.limit.what} (${r.limit.actual}, allowed are ${r.limit.allowed}).` : r.reason === "unknown_appearance" ? `The appearance "${r.id}" is not in the document.` : `The entry "${r.id}" is not in the document.`,
});

const done = (r: EntryResult): ActionResult => (r.ok ? { ok: true, key: docKey(r.id) } : failure(r));

/** The words an action needs from the interface language. */
export interface ActionWords {
  /** The name of a new appearance ("Neues Erscheinungsbild"). */
  newAppearance: string;
  /** The name of a new physical material ("Neues Material"). */
  newMaterial: string;
  /** The word for a copy in a name ("Kopie"). */
  copy: string;
}

/** The values a new appearance starts with: a neutral grey, matt, half rough. */
export const NEW_APPEARANCE = { baseColor: "#8a9099", metalness: 0, roughness: 0.5 } as const;
/** The density a new material starts with (water, 1 g/cm^3): a value to change, never a claim about a real material. */
export const NEW_DENSITY = 1;

/** Adds an empty entry of the tab to the document as one undo step. */
export function addEntry(store: DocumentStore, tab: MaterialsTab, words: ActionWords): ActionResult {
  const doc = store.getSnapshot();
  if (tab === "appearance") {
    return done(addAppearance(store, { name: numberedName(appearancesOf(doc).map((a) => a.name), words.newAppearance), ...NEW_APPEARANCE, source: "custom" }));
  }
  return done(addMaterial(store, { name: numberedName(materialsOf(doc).map((m) => m.name), words.newMaterial), density: NEW_DENSITY, source: "custom" }));
}

/**
 * Copies a row into the document as one undo step (the copy of a library entry is changeable and keeps its link to the library; the copy of an entry of the
 * document is an own entry). The copy of a library material brings the library appearance it names (an appearance copied from the same library entry before is
 * reused), so the material and its look arrive together.
 */
export function copyEntry(store: DocumentStore, row: EntryRow, library: MaterialLibrary, lang: Language, words: ActionWords): ActionResult {
  try {
    return store.group((): ActionResult => {
      const doc = store.getSnapshot();
      if (row.kind === "appearance") {
        const taken = appearancesOf(doc).map((a) => a.name);
        if (row.origin === "library") {
          const entry = libraryAppearance(library, row.libraryKey ?? "");
          if (!entry) return { ok: false, reason: `The library has no appearance "${row.libraryKey ?? ""}".` };
          const input = appearanceFromLibrary(entry, lang);
          return done(addAppearance(store, { ...input, name: freeName(taken, input.name) }));
        }
        return done(addAppearance(store, { name: copyName(taken, row.name, words.copy), baseColor: row.baseColor, metalness: row.metalness, roughness: row.roughness, source: "custom", ...storedSurface(appearancesOf(doc).find((a) => docKey(a.id) === row.key) ?? {}) }));
      }
      const taken = materialsOf(doc).map((m) => m.name);
      if (row.origin === "library") {
        const entry = libraryMaterial(library, row.libraryKey ?? "");
        if (!entry) return { ok: false, reason: `The library has no material "${row.libraryKey ?? ""}".` };
        let appearance: string | undefined;
        if (entry.appearance !== undefined) {
          const look = libraryAppearance(library, entry.appearance);
          if (look) {
            // The same test as when a material is applied from the library: a copy whose values were changed since is another look, not this entry.
            appearance = documentCopyOfAppearance(doc, look);
            if (appearance === undefined) {
              const input = appearanceFromLibrary(look, lang);
              const made = addAppearance(store, { ...input, name: freeName(appearancesOf(doc).map((a) => a.name), input.name) });
              if (!made.ok) return failure(made);
              appearance = made.id;
            }
          }
        }
        const input = materialFromLibrary(entry, lang, appearance);
        return done(addMaterial(store, { ...input, name: freeName(taken, input.name) }));
      }
      const source = materialsOf(doc).find((m) => m.id === row.id);
      // The look of a material that belongs to a part from a file is copied with it.
      const look = source?.appearance === undefined ? null : ownAppearance(store, source.appearance);
      return done(addMaterial(store, { name: copyName(taken, row.name, words.copy), density: row.density, source: "custom", ...(look === null ? {} : { appearance: look }) }));
    });
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : String(e) };
  }
}

/** What deleting an entry takes with it: the bodies that use it and, for an appearance, the materials that name it as their look. */
export interface DeleteImpact {
  bodies: number;
  materials: number;
}

export function deleteImpact(doc: HalfCubeDocument, row: EntryRow): DeleteImpact {
  if (row.id === null) return { bodies: 0, materials: 0 };
  if (row.kind === "material") return { bodies: materialUsage(doc, row.id), materials: 0 };
  return { bodies: appearanceUsage(doc, row.id), materials: materialsOf(doc).filter((m) => m.appearance === row.id).length };
}

/** Deletes an entry of the document and takes it off every body (and every material that named it) in the same undo step. A library row cannot be deleted. */
export function deleteEntry(store: DocumentStore, row: EntryRow): ActionResult {
  if (row.id === null) return { ok: false, reason: "An entry of the library cannot be deleted." };
  const r = row.kind === "appearance" ? deleteAppearance(store, row.id) : deleteMaterialAndSurface(store, row.id);
  if (r.ok) return { ok: true, key: row.key };
  return r.reason === "linked" ? { ok: false, reason: linkedRefusalMessage(r.refusal), linked: r.refusal } : { ok: false, reason: `The entry "${r.id}" is not in the document.` };
}

/** Changes the fields of an appearance of the document (one undo step; a change that changes nothing is no step). */
export function changeAppearance(store: DocumentStore, id: string, patch: AppearancePatch): ActionResult {
  return done(updateAppearance(store, id, patch));
}

/** Changes the fields of a physical material of the document. An appearance that belongs to a part from a file is copied first, in the same undo step. */
export function changeMaterial(store: DocumentStore, id: string, patch: MaterialPatch): ActionResult {
  const { appearance } = patch;
  if (typeof appearance !== "string") return done(updateMaterial(store, id, patch));
  return store.group(() => done(updateMaterial(store, id, { ...patch, appearance: ownAppearance(store, appearance) ?? appearance })));
}

// ---------------------------------------------------------------------------------------------------------------------------------- opening the dialog

/** The main window listens for this and opens the dialog (the toolbar entry sends it). */
export const OPEN_MATERIALS_EVENT = `${branding.slug}:open-materials`;

/** What travels with the event: the window sets handled when it opened the dialog, or refused when it cannot (and says why). */
export type OpenMaterialsRequest = DialogRequest;

/** Asks the main window to open the dialog. ok: false says why none opened (no window listens, or a dialog or a function holds the preview). */
export function requestMaterialsDialog(): DialogAnswer {
  return askForDialog<OpenMaterialsRequest>(OPEN_MATERIALS_EVENT, { handled: false });
}
