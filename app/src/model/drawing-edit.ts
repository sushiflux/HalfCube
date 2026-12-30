// What a user does with the technical drawings of a document: make one, rename it, delete it, change its sheet. Every function commits at most one undo step, leaves the
// document alone when it refuses or when nothing would be different, and stores nothing calculated: only references to the model and what the user chose, and `was`.
// Measuring needs the engine and is done by the caller (drawing/service.ts); what is here is pure apart from the commit.
import {
  MAX_DRAWING_ANCHORS,
  MAX_DRAWING_BALLOONS,
  MAX_DRAWING_BROKEN_OUTS,
  MAX_DRAWING_CALLOUTS,
  MAX_DRAWING_CENTRES,
  MAX_DRAWING_DIMENSIONS,
  MAX_DRAWING_NOTES,
  MAX_DRAWING_HOLE_ROWS,
  MAX_DRAWING_HOLE_TABLES,
  MAX_DRAWING_PARTS,
  MAX_DRAWING_PICTURES,
  MAX_DRAWING_REFERENCES,
  MAX_DRAWING_REVISION_MARKS,
  MAX_DRAWING_REVISIONS,
  MAX_DRAWING_SHAPES,
  MAX_DRAWING_SHEET_VIEWS,
  MAX_DRAWING_SHEETS,
  MAX_DRAWING_SKETCHES,
  MAX_DRAWING_SYMBOLS,
  MAX_DRAWING_TEXT_CHARS,
} from "../engine/generated/protocol.ts";
import { withCurrentFormat } from "../document/create.ts";
import { drawingById, drawingProblems, drawingReferenceCount, drawingsOf, drawingTextIssue, isDerivedKind, MAX_DRAWING_NAME_LENGTH, MAX_DRAWINGS, referenceCount, withDrawingList } from "../document/drawings.ts";
import { HIDDEN_CHARACTERS } from "../document/links.ts";
import { selectionSetNameIssue } from "../document/selection-sets.ts";
import type { DocumentStore } from "../document/store.ts";
import { withoutRevisionMarks } from "../drawing/revision-marks.ts";
import type { SheetTemplate } from "../drawing/types.ts";
import { materialOfBody } from "../materials/physical.ts";
import type { Drawing, DrawingDimension, DrawingSheet, DrawingTarget, DrawingTitle, DrawingView, HalfCubeDocument, SurfacePicture } from "../document/types.ts";

/**
 * Why an edit was refused; nothing was changed then.
 * - not_found: the document, the drawing, its sheet or its target has no such thing;
 * - name: nothing but spaces, too long, or with a character that is not seen;
 * - text: a text of the sheet is too long or has such a character;
 * - too_many: as many of these as there may be;
 * - nothing_to_draw: the drawing would show no body;
 * - no_dimensions_here: the view takes no dimensions (viewspace.ts carriesDimensions);
 * - last_sheet: a drawing keeps at least one sheet;
 * - list_exists: a drawing has one parts list;
 * - not_on_list: the sheet of the parts list takes no views, dimensions or notes with a line;
 * - not_from_here: no section or detail can be taken from this view, or this view cannot be shortened;
 * - bad_line: the cutting line does not cross the part, or bends in a way that is no section;
 * - nothing_to_shorten: the view has no stretch that can be left out;
 * - no_letter: every letter is given;
 * - invalid: the change would break a rule of the document (the sentences of the document check).
 */
export type DrawingRefusal =
  | { reason: "not_found"; kind: "drawing" | "sheet" | "view" | "dimension" | "component" | "body" | "part" | "balloon" | "callout" | "centre" | "shape" | "picture" | "symbol" | "holeTable" | "revisionMark" | "sheetSketch"; id: string }
  | { reason: "name"; error: "empty" | "too_long" | "hidden"; limit: number }
  | { reason: "text"; error: "too_long" | "hidden"; field: string; limit: number }
  | { reason: "too_many"; what: "drawings" | "sheets" | "views" | "dimensions" | "notes" | "balloons" | "callouts" | "centres" | "shapes" | "pictures" | "symbols" | "holeTables" | "holes" | "revisionMarks" | "sketches" | "brokenOuts" | "revisions" | "parts" | "references"; limit: number }
  | { reason: "nothing_to_draw" }
  | { reason: "no_dimensions_here"; view: string }
  | { reason: "not_from_here"; view: string }
  | { reason: "last_sheet" | "list_exists" | "not_on_list" | "bad_line" | "nothing_to_shorten" | "no_letter" }
  | { reason: "invalid"; problems: readonly string[] };

export type DrawingDone = { ok: true; drawing: Drawing; changed: boolean } | { ok: false; refusal: DrawingRefusal };

const refused = (refusal: DrawingRefusal): { ok: false; refusal: DrawingRefusal } => ({ ok: false, refusal });

export const isRefusal = <T extends object>(value: T | DrawingRefusal): value is DrawingRefusal => "reason" in value;

/** A sheet of a drawing by its id; without one the first. */
export const findSheet = (drawing: Drawing, id?: string): DrawingSheet | DrawingRefusal =>
  (id === undefined ? drawing.sheets[0] : drawing.sheets.find((s) => s.id === id)) ?? { reason: "not_found", kind: "sheet", id: id ?? "" };

/** The sheet a view or another thing with an id lies on. */
const sheetWith = (kind: Exclude<Extract<DrawingRefusal, { reason: "not_found" }>["kind"], "drawing" | "sheet" | "component" | "body" | "part">, has: (sheet: DrawingSheet, id: string) => boolean) => (drawing: Drawing, id: string): DrawingSheet | DrawingRefusal =>
  drawing.sheets.find((s) => has(s, id)) ?? { reason: "not_found", kind, id };

export const sheetOfView = sheetWith("view", (s, id) => s.views.some((v) => v.id === id));
export const sheetOfDimension = sheetWith("dimension", (s, id) => s.dimensions.some((d) => d.id === id));
export const sheetOfBalloon = sheetWith("balloon", (s, id) => s.balloons?.some((b) => b.id === id) === true);
export const sheetOfCallout = sheetWith("callout", (s, id) => s.callouts?.some((c) => c.id === id) === true);
export const sheetOfSymbol = sheetWith("symbol", (s, id) => s.symbols?.some((x) => x.id === id) === true);
export const sheetOfCentre = sheetWith("centre", (s, id) => s.centres?.some((c) => c.id === id) === true);
export const sheetOfShape = sheetWith("shape", (s, id) => s.shapes?.some((x) => x.id === id) === true);
export const sheetOfHoleTable = sheetWith("holeTable", (s, id) => s.holeTables?.some((t) => t.id === id) === true);
export const sheetOfRevisionMark = sheetWith("revisionMark", (s, id) => s.revisionMarks?.some((m) => m.id === id) === true);
export const sheetOfSketch = sheetWith("sheetSketch", (s, id) => s.sketches?.some((x) => x.id === id) === true);
export const sheetOfPicture = sheetWith("picture", (s, id) => s.pictures?.some((p) => p.id === id) === true);

/** The drawing with this sheet in the place of the one with the same id. */
export const withSheet = (drawing: Drawing, sheet: DrawingSheet): Drawing => ({ ...drawing, sheets: drawing.sheets.map((s) => (s.id === sheet.id ? sheet : s)) });

export const findView = (sheet: DrawingSheet, id: string): DrawingView | DrawingRefusal => sheet.views.find((v) => v.id === id) ?? { reason: "not_found", kind: "view", id };

export const findDimension = (sheet: DrawingSheet, id: string): DrawingDimension | DrawingRefusal => sheet.dimensions.find((d) => d.id === id) ?? { reason: "not_found", kind: "dimension", id };

/** The sheet without the field "automatic" at a dimension the user changed: making the automatic ones again must leave it alone. */
export function ownDimension(dimension: DrawingDimension): DrawingDimension {
  const { automatic: _automatic, ...own } = dimension;
  return own;
}

export const replaceDimension = (sheet: DrawingSheet, next: DrawingDimension): DrawingSheet => ({ ...sheet, dimensions: sheet.dimensions.map((d) => (d.id === next.id ? next : d)) });

export const replaceView = (sheet: DrawingSheet, next: DrawingView): DrawingSheet => ({ ...sheet, views: sheet.views.map((v) => (v.id === next.id ? next : v)) });

/**
 * A sheet without a view: its dimensions, numbers, notes, centre lines, symbols, tables of holes, signs at changed places and sketches on it go with it, and so do the sections, details
 * and auxiliary views taken from it. The views that stood beside it stand where its own reference view was, or by themselves.
 */
export function withoutView(sheet: DrawingSheet, id: string): DrawingSheet {
  const gone = sheet.views.find((v) => v.id === id);
  const away = new Set([id]);
  // A section or an auxiliary view is taken from another view, and a detail from one of them: no way is longer.
  for (let n = 0; n < 2; n++) for (const v of sheet.views) if (isDerivedKind(v.kind) && v.from !== undefined && away.has(v.from)) away.add(v.id);
  const views = sheet.views
    .filter((v) => !away.has(v.id))
    .map((v): DrawingView => {
      if (v.from !== id) return v;
      const { from: _from, ...rest } = v;
      return gone?.from !== undefined && gone.from !== v.id ? { ...rest, from: gone.from } : rest;
    });
  const { balloons, callouts, centres, symbols, holeTables, sketches, ...rest } = withoutRevisionMarks(sheet, (m) => m.view !== undefined && away.has(m.view));
  const stays = <T extends { readonly view: string }>(list: readonly T[] | undefined): T[] => (list ?? []).filter((x) => !away.has(x.view));
  const numbers = stays(balloons), notes = stays(callouts), axes = stays(centres), signs = stays(symbols), tables = stays(holeTables);
  const drawn = (sketches ?? []).filter((x) => x.view === undefined || !away.has(x.view));
  return {
    ...rest,
    views,
    dimensions: stays(sheet.dimensions),
    ...(numbers.length ? { balloons: numbers } : {}),
    ...(notes.length ? { callouts: notes } : {}),
    ...(axes.length ? { centres: axes } : {}),
    ...(signs.length ? { symbols: signs } : {}),
    ...(tables.length ? { holeTables: tables } : {}),
    ...(drawn.length ? { sketches: drawn } : {}),
  };
}

/** Why a name cannot be given, or null. */
export function drawingNameRefusal(name: string): DrawingRefusal | null {
  if (HIDDEN_CHARACTERS.test(name)) return { reason: "name", error: "hidden", limit: MAX_DRAWING_NAME_LENGTH };
  const issue = selectionSetNameIssue(name);
  return issue === null ? null : { reason: "name", error: issue === "empty" ? "empty" : "too_long", limit: MAX_DRAWING_NAME_LENGTH };
}

export function textRefusal(text: string, field: string): DrawingRefusal | null {
  const issue = drawingTextIssue(text);
  return issue === null ? null : { reason: "text", error: issue, field, limit: MAX_DRAWING_TEXT_CHARS };
}

/** A name no drawing has yet: the base as it is, then with a number from 2 on. */
export function freeDrawingName(doc: Pick<HalfCubeDocument, "drawings">, base: string): string {
  const taken = new Set(drawingsOf(doc).map((d) => d.name));
  // Room for the number that may follow.
  const stem = Array.from(base.trim()).slice(0, MAX_DRAWING_NAME_LENGTH - 4).join("").trim() || "1";
  if (!taken.has(stem)) return stem;
  for (let n = 2; ; n++) if (!taken.has(`${stem} ${n}`)) return `${stem} ${n}`;
}

function limitRefusal(drawing: Drawing): DrawingRefusal | null {
  const over = (what: Extract<DrawingRefusal, { reason: "too_many" }>["what"], count: number, limit: number): DrawingRefusal | null => (count > limit ? { reason: "too_many", what, limit } : null);
  let bad = over("sheets", drawing.sheets.length, MAX_DRAWING_SHEETS) ?? over("parts", drawing.parts?.length ?? 0, MAX_DRAWING_PARTS) ?? over("revisions", drawing.revisions?.length ?? 0, MAX_DRAWING_REVISIONS);
  for (const sheet of drawing.sheets) {
    bad ??=
      over("views", sheet.views.length, MAX_DRAWING_SHEET_VIEWS) ??
      over("dimensions", sheet.dimensions.length, MAX_DRAWING_DIMENSIONS) ??
      over("notes", sheet.notes.length, MAX_DRAWING_NOTES) ??
      over("balloons", sheet.balloons?.length ?? 0, MAX_DRAWING_BALLOONS) ??
      over("callouts", sheet.callouts?.length ?? 0, MAX_DRAWING_CALLOUTS) ??
      over("centres", sheet.centres?.length ?? 0, MAX_DRAWING_CENTRES) ??
      over("shapes", sheet.shapes?.length ?? 0, MAX_DRAWING_SHAPES) ??
      over("pictures", sheet.pictures?.length ?? 0, MAX_DRAWING_PICTURES) ??
      over("symbols", sheet.symbols?.length ?? 0, MAX_DRAWING_SYMBOLS) ??
      over("holeTables", sheet.holeTables?.length ?? 0, MAX_DRAWING_HOLE_TABLES) ??
      over("holes", Math.max(0, ...(sheet.holeTables ?? []).map((t) => t.holes.length)), MAX_DRAWING_HOLE_ROWS) ??
      over("revisionMarks", sheet.revisionMarks?.length ?? 0, MAX_DRAWING_REVISION_MARKS) ??
      over("sketches", sheet.sketches?.length ?? 0, MAX_DRAWING_SKETCHES) ??
      over("brokenOuts", Math.max(0, ...sheet.views.map((v) => v.brokenOut?.length ?? 0)), MAX_DRAWING_BROKEN_OUTS) ??
      over("references", referenceCount(sheet), MAX_DRAWING_ANCHORS);
  }
  return bad ?? over("references", drawingReferenceCount(drawing), MAX_DRAWING_REFERENCES);
}

/** The document with this list of drawings, or the sentences of what would be wrong with it. */
function planned(doc: HalfCubeDocument, list: readonly Drawing[]): HalfCubeDocument | DrawingRefusal {
  const next = withCurrentFormat(withDrawingList(doc, list));
  const problems = drawingProblems(next);
  return problems.length > 0 ? { reason: "invalid", problems } : next;
}

/** A new drawing at the end of the list: one undo step for the whole finished sheet. */
export function addDrawing(store: DocumentStore, drawing: Drawing): DrawingDone {
  const doc = store.getSnapshot();
  if (drawingsOf(doc).length >= MAX_DRAWINGS) return refused({ reason: "too_many", what: "drawings", limit: MAX_DRAWINGS });
  const bad = drawingNameRefusal(drawing.name) ?? limitRefusal(drawing);
  if (bad) return refused(bad);
  const next = planned(doc, [...drawingsOf(doc), drawing]);
  if (isRefusal(next)) return refused(next);
  store.commit(next);
  return { ok: true, drawing, changed: true };
}

export function deleteDrawing(store: DocumentStore, id: string): DrawingDone {
  const doc = store.getSnapshot();
  const drawing = drawingById(doc, id);
  if (!drawing) return refused({ reason: "not_found", kind: "drawing", id });
  const next = planned(doc, drawingsOf(doc).filter((d) => d.id !== id));
  if (isRefusal(next)) return refused(next);
  store.commit(next);
  return { ok: true, drawing, changed: true };
}

/** Changes one drawing by `change`, which may refuse. Commits when something is different and the result is a valid document. */
export function editDrawing(store: DocumentStore, id: string, change: (drawing: Drawing) => Drawing | DrawingRefusal): DrawingDone {
  const doc = store.getSnapshot();
  const drawing = drawingById(doc, id);
  if (!drawing) return refused({ reason: "not_found", kind: "drawing", id });
  const changed = change(drawing);
  if (isRefusal(changed)) return refused(changed);
  if (JSON.stringify(changed) === JSON.stringify(drawing)) return { ok: true, drawing, changed: false };
  const bad = limitRefusal(changed);
  if (bad) return refused(bad);
  const next = planned(doc, drawingsOf(doc).map((d) => (d.id === id ? changed : d)));
  if (isRefusal(next)) return refused(next);
  store.commit(next);
  return { ok: true, drawing: changed, changed: true };
}

/** What the user's settings give a new drawing. The logo is the bytes of a PNG or JPEG file within the limits of a logo. */
export interface DrawingDefaults {
  name: string;
  tolerance: string;
  /** Today, as the language of the program writes it. */
  date: string;
  logo?: Uint8Array;
  /** What new sheets begin with, where the user keeps a template. */
  template?: SheetTemplate;
  /** One is kept and cannot be used, which the user has to be told. */
  templateDamaged?: true;
}

/** A text as a field of the title block takes it: no hidden characters, not longer than a text may be. */
function fieldText(text: string): string {
  const seen = Array.from(text).filter((c) => !HIDDEN_CHARACTERS.test(c));
  return seen.slice(0, MAX_DRAWING_TEXT_CHARS).join("").trim();
}

/**
 * What the title block says of the part while the user has not written his own: the name of what is drawn and the materials of its bodies, else their surfaces.
 * Never stored, so that it follows the part.
 */
export function partTexts(doc: HalfCubeDocument, target: DrawingTarget, bodyIds: readonly string[], otherwise: string): { title: string; material: string } {
  const ids = new Set(bodyIds);
  const all = doc.components.flatMap((c) => c.bodies);
  const bodies = all.filter((b) => ids.has(b.id));
  const part = target.kind === "body" ? all.find((b) => b.id === target.body)?.name : doc.components.find((c) => c.id === target.component)?.name;
  const materials = bodies.flatMap((b) => materialOfBody(doc, b)?.name ?? []);
  const surfaces = bodies.flatMap((b) => doc.appearances?.find((a) => a.id === b.appearance)?.name ?? []);
  return { title: fieldText(part ?? otherwise), material: fieldText([...new Set(materials.length ? materials : surfaces)].join(", ")) };
}

/** What the settings give the title block of a drawing that is made now: date, name, tolerance and logo, which stay as they are until the user changes them. */
export function newTitle(defaults: DrawingDefaults, logo?: SurfacePicture): DrawingTitle {
  return {
    date: fieldText(defaults.date),
    ...(defaults.name ? { name: fieldText(defaults.name) } : {}),
    ...(defaults.tolerance ? { tolerance: fieldText(defaults.tolerance) } : {}),
    ...(logo ? { logo } : {}),
  };
}
