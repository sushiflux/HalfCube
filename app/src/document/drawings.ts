// The technical drawings of the document (HalfCubeDocument.drawings): sheets with views, dimensions, numbers of parts and notes, and the parts list. A drawing
// holds references to the model and what the user chose, never a line of the model and no number measured on it but what was last accepted (`was` of a dimension, count and size
// of a part, the place something held had last).
// Whether a dimension changed or lost what it is attached to is worked out from that and from the engine's answer whenever the sheet is shown, so it is right after an undo too.
//
// References inside a drawing (a dimension to its view, a view to the one it is placed beside, a number to its part) must fit, or the document is damaged. References to the model
// may point at something that is gone: the drawing keeps them and shows them as lost, and nothing else is ever put in their place.
// Pure functions. The engine checks the same rules (engine/src/model/drawings.cpp) and computes nothing from them.
import {
  MAX_COMPONENT_DEPTH,
  MAX_DRAWING_ANCHORS,
  MAX_DRAWING_BALLOONS,
  MAX_DRAWING_BROKEN_OUTS,
  MAX_DRAWING_CALLOUTS,
  MAX_DRAWING_CENTRES,
  MAX_DRAWING_CUT_LEGS,
  MAX_DRAWING_DIMENSIONS,
  MAX_DRAWING_HOLE_ROWS,
  MAX_DRAWING_HOLE_TABLES,
  MAX_DRAWING_LOGO_BYTES,
  MAX_DRAWING_LOGO_PIXELS,
  MAX_DRAWING_NOTES,
  MAX_DRAWING_OUTLINE_POINTS,
  MAX_DRAWING_PAPER_MM,
  MAX_DRAWING_PART_BODIES,
  MAX_DRAWING_PARTS,
  MAX_DRAWING_PICTURES,
  MAX_DRAWING_REFERENCES,
  MAX_DRAWING_REVISION_MARKS,
  MAX_DRAWING_REVISIONS,
  MAX_DRAWING_SHAPES,
  MAX_DRAWING_SHEET_VIEWS,
  MAX_DRAWING_SHEETS,
  MAX_DRAWING_SKETCHES,
  MAX_DRAWING_STRETCHES,
  MAX_DRAWING_SYMBOLS,
  MAX_DRAWING_TEXT_CHARS,
  MAX_DRAWINGS,
} from "../engine/generated/protocol.ts";
import { sheetSketchProblems } from "./drawing-sketch.ts";
import { HIDDEN_CHARACTERS } from "./links.ts";
import { outlineIssue } from "./outline.ts";
import { MAX_SELECTION_SET_NAME_LENGTH, selectionSetNameIssue } from "./selection-sets.ts";
import {
  DOCUMENT_FORMAT_SURFACES,
  type DocumentSettings,
  type Drawing,
  type DrawingAnchor,
  type DrawingBend,
  type DrawingBodyRef,
  type DrawingBrokenOut,
  type DrawingCut,
  type DrawingDimension,
  type DrawingHold,
  type DrawingHoleNumbers,
  type DrawingHoleTable,
  type DrawingPart,
  type DrawingPoint,
  type DrawingRevision,
  type DrawingSheet,
  type DrawingShorten,
  type DrawingSymbol,
  type DrawingTarget,
  type DrawingView,
  type HalfCubeDocument,
  type SurfacePicture,
} from "./types.ts";

export { MAX_DRAWINGS };
/** The longest name of a drawing, counted like that of a selection set. */
export const MAX_DRAWING_NAME_LENGTH = MAX_SELECTION_SET_NAME_LENGTH;

export type ProjectionMethod = NonNullable<DocumentSettings["projection"]>;
export const PROJECTION_METHODS: readonly ProjectionMethod[] = ["first", "third"];
/** How views are placed beside each other when the document does not say (it stores the field only when it is another one). */
export const DEFAULT_PROJECTION: ProjectionMethod = "first";
export const projectionOf = (settings: Pick<DocumentSettings, "projection">): ProjectionMethod => settings.projection ?? DEFAULT_PROJECTION;

type WithDrawings = Pick<HalfCubeDocument, "drawings">;

export const drawingsOf = (doc: WithDrawings): readonly Drawing[] => doc.drawings ?? [];
export const drawingById = (doc: WithDrawings, id: string): Drawing | undefined => drawingsOf(doc).find((d) => d.id === id);

/** The document with this list, without the field when it is empty. The format version is not touched (create.ts, withCurrentFormat). */
export function withDrawingList(doc: HalfCubeDocument, drawings: readonly Drawing[]): HalfCubeDocument {
  const { drawings: _before, ...rest } = doc;
  return drawings.length === 0 ? rest : { ...rest, drawings: [...drawings] };
}

/** A sheet with nothing on it: A3 lying, with a scale and a title block that fill themselves in. */
export const emptySheet = (id: string): DrawingSheet => ({ id, paper: "A3", landscape: true, views: [], dimensions: [], title: {}, notes: [] });

/** Every anchor of a dimension: what it measures from and to, then the others it speaks for. */
export const anchorsOfDimension = (d: DrawingDimension): DrawingAnchor[] => [d.a, ...(d.b ? [d.b] : []), ...(d.more ?? [])];

/** What a sheet shows: its own target, or that of its drawing. */
export const targetOfSheet = (drawing: Pick<Drawing, "target">, sheet: Pick<DrawingSheet, "target">): DrawingTarget => sheet.target ?? drawing.target;

/** What the pieces of a cutting line, the axis it ends at, its bend and the part behind it, the circle of a detail and the outlines of broken-out places hang on, in this order. */
export const holdsOfView = (v: DrawingView): DrawingHold[] =>
  [...(v.cut?.legs ?? []), ...(v.cut?.half ? [v.cut.half] : []), ...(v.cut?.bend ? [v.cut.bend, { hold: v.cut.bend.toHold }] : []), ...(v.circle ? [v.circle] : []), ...(v.brokenOut ?? [])].flatMap((x) =>
    x.hold ? [x.hold] : [],
  );

/** Every anchor of a view: those of its holds, then what the depths of its broken-out places go to, then the face it looks at. */
export const anchorsOfView = (v: DrawingView): DrawingAnchor[] => [
  ...holdsOfView(v).map((h) => h.anchor),
  ...(v.brokenOut ?? []).flatMap((b) => (b.depthHold ? [b.depthHold] : [])),
  ...(v.facing ? [v.facing.face] : []),
];

/** Every anchor of a hole table: its origins, then its holes. */
export const anchorsOfHoleTable = (t: DrawingHoleTable): DrawingAnchor[] => [t.originX, ...(t.originY ? [t.originY] : []), ...t.holes.map((h) => h.at)];

/** Every anchor of a sheet, in the order they are stored: of its views, of its dimensions, of its centre lines, of its hole tables, then of its sketches. */
export const anchorsOfSheet = (s: DrawingSheet): DrawingAnchor[] => [
  ...s.views.flatMap(anchorsOfView),
  ...s.dimensions.flatMap(anchorsOfDimension),
  ...(s.centres ?? []).flatMap((c) => [c.a, ...(c.b ? [c.b] : []), ...(c.more ?? [])]),
  ...(s.holeTables ?? []).flatMap(anchorsOfHoleTable),
  ...(s.sketches ?? []).flatMap((x) => (x.refs ?? []).map((r) => r.anchor)),
];

/** Every anchor of a drawing, sheet after sheet. */
export const anchorsOfDrawing = (d: Drawing): DrawingAnchor[] => d.sheets.flatMap(anchorsOfSheet);

/** The bodies an anchor names; none for an extent of everything. */
export const bodyRefsOfAnchor = (a: DrawingAnchor): readonly DrawingBodyRef[] => (a.kind === "extent" ? (a.bodies ?? []) : [a.at]);

/** Every reference of a sheet to a body. Their ways count from what the sheet shows (targetOfSheet). */
export const bodyRefsOfSheet = (s: DrawingSheet): DrawingBodyRef[] => [
  ...s.views.flatMap((v) => [...[...v.shown, ...v.omitted, ...v.sight].map((l) => l.at), ...(v.explode?.noGuide ?? [])]),
  ...anchorsOfSheet(s).flatMap(bodyRefsOfAnchor),
  ...(s.balloons ?? []).map((b) => b.at),
  ...(s.callouts ?? []).map((c) => c.spot.at),
  ...(s.symbols ?? []).map((x) => x.spot.at),
];

/**
 * Every reference of a drawing to a body: those of its sheets, then the bodies that are never cut and those the parts list leaves out. The rows of the parts list name
 * bodies without a place and are not among them.
 */
export const bodyRefsOfDrawing = (d: Drawing): DrawingBodyRef[] => [...d.sheets.flatMap(bodyRefsOfSheet), ...(d.whole ?? []), ...(d.leftOut ?? [])];

/** How many references to the model a sheet has. An extent of everything names no body and is asked for all the same. */
export const referenceCount = (s: DrawingSheet): number => bodyRefsOfSheet(s).length + anchorsOfSheet(s).filter((a) => a.kind === "extent" && a.bodies === undefined).length;

/** Those of all sheets, of the bodies that are never cut and of those the parts list leaves out. */
export const drawingReferenceCount = (d: Drawing): number => d.sheets.reduce((n, s) => n + referenceCount(s), (d.whole?.length ?? 0) + (d.leftOut?.length ?? 0));

// ------------------------------------------------------------------------------------------------ kinds of views

export type ViewKind = DrawingView["kind"];
/** A view whose direction follows from its kind alone: the six sides and the pictorial one. */
export type PlainViewKind = Exclude<ViewKind, DerivedViewKind>;
/** A view that is taken from another one of its sheet, with a line, a circle or an arrow on it. */
export type DerivedViewKind = "section" | "detail" | "auxiliary";
export type PlainView = DrawingView & { readonly kind: PlainViewKind };

export const isDerivedKind = (kind: ViewKind): kind is DerivedViewKind => kind === "section" || kind === "detail" || kind === "auxiliary";
export const isPlainView = (view: DrawingView): view is PlainView => !isDerivedKind(view.kind);

export type PlainSheet = Omit<DrawingSheet, "views"> & { readonly views: PlainView[] };

/** The sheet without its sections, details and auxiliary views and the dimensions on them. */
export function plainSheet(sheet: DrawingSheet): PlainSheet {
  const views = sheet.views.filter(isPlainView);
  if (views.length === sheet.views.length) return { ...sheet, views };
  const left = new Set(views.map((v) => v.id));
  return { ...sheet, views, dimensions: sheet.dimensions.filter((d) => left.has(d.view)) };
}

/** Whether a section or an auxiliary view can be taken from a view of this kind, and whether places of it can be broken out: only at one of the six sides. */
export const takesSections = (kind: ViewKind): boolean => !isDerivedKind(kind) && kind !== "pictorial";

// ------------------------------------------------------------------------------------------------ pictures

/** The logos in the title blocks and the pictures on the sheets, each checksum once. Their files lie with the other files of the document (model/meshes.ts). */
export function drawingPicturesOf(doc: WithDrawings): SurfacePicture[] {
  const out = new Map<string, SurfacePicture>();
  for (const { sheets } of drawingsOf(doc))
    for (const { title, pictures } of sheets) for (const p of [...(title.logo ? [title.logo] : []), ...(pictures ?? []).map((x) => x.picture)]) if (!out.has(p.checksum)) out.set(p.checksum, p);
  return [...out.values()];
}

/** The document with other pictures in its drawings; undefined takes one away. The same document when nothing changes. */
export function withDrawingPictures(doc: HalfCubeDocument, change: (picture: SurfacePicture) => SurfacePicture | undefined): HalfCubeDocument {
  let changed = false;
  const drawings = drawingsOf(doc).map((d) => ({
    ...d,
    sheets: d.sheets.map((s) => {
      const { pictures, ...sheet } = s;
      const { logo, ...title } = s.title;
      const next = logo && change(logo);
      const left = (pictures ?? []).flatMap((p) => {
        const picture = change(p.picture);
        return picture === p.picture ? [p] : picture ? [{ ...p, picture }] : [];
      });
      if (next === logo && left.length === (pictures?.length ?? 0) && left.every((p, i) => p === pictures![i])) return s;
      changed = true;
      return { ...sheet, title: next ? { ...title, logo: next } : title, ...(left.length ? { pictures: left } : {}) };
    }),
  }));
  return changed ? withDrawingList(doc, drawings) : doc;
}

// ------------------------------------------------------------------------------------------------ rules

const isLong = (text: string): boolean => text.length > MAX_DRAWING_TEXT_CHARS && Array.from(text).length > MAX_DRAWING_TEXT_CHARS;

/** Why a text cannot stand on a sheet, or null. */
export const drawingTextIssue = (text: string): "too_long" | "hidden" | null => (isLong(text) ? "too_long" : HIDDEN_CHARACTERS.test(text) ? "hidden" : null);

function textProblems(text: string | undefined, path: string): string[] {
  const issue = text === undefined ? null : drawingTextIssue(text);
  if (issue === null) return [];
  return [issue === "too_long" ? `${path} has more than ${MAX_DRAWING_TEXT_CHARS} characters.` : `${path} has a line break or another character that is not seen.`];
}

const isOnPaper = (n: number): boolean => Math.abs(n) <= MAX_DRAWING_PAPER_MM;
const pointProblems = (p: DrawingPoint | undefined, path: string): string[] =>
  p === undefined || (isOnPaper(p.x) && isOnPaper(p.y)) ? [] : [`${path} lies more than ${MAX_DRAWING_PAPER_MM} mm away.`];

function pictureProblems(picture: SurfacePicture, path: string): string[] {
  const out: string[] = [];
  if (!/^[0-9a-f]{64}$/.test(picture.checksum)) out.push(`${path}.checksum is no checksum.`);
  if (picture.bytes > MAX_DRAWING_LOGO_BYTES) out.push(`${path} is ${picture.bytes} bytes long; a picture on a sheet has at most ${MAX_DRAWING_LOGO_BYTES}.`);
  if (Math.max(picture.width, picture.height) > MAX_DRAWING_LOGO_PIXELS)
    out.push(`${path} is ${picture.width} x ${picture.height} pixels large; a picture on a sheet is at most ${MAX_DRAWING_LOGO_PIXELS} pixels wide and high.`);
  return out;
}

/** A tolerance class of ISO 286: letters and a grade. Whether there are values for it is not asked here. */
const FIT_CODE = /^(?:[A-Z]{1,2}|[a-z]{1,2})[0-9]{1,2}$/;
const isHoleCode = (code: string): boolean => /^[A-Z]/.test(code);

/** The number of a dimension: how it is written, and how far the size may be off. */
function toleranceProblems(d: DrawingDimension, path: string): string[] {
  const out: string[] = [];
  if (d.full && d.kind !== "diameter") out.push(`${path}.full belongs to a diameter only.`);
  if (d.exact && (d.tolerance || d.bracket)) out.push(`${path}.exact does not go with a tolerance or brackets.`);
  const t = d.tolerance;
  if (!t) return out;
  if (d.bracket) out.push(`${path}.tolerance does not go with brackets.`);
  if (t.kind === "fit") {
    if (d.kind !== "distance" && d.kind !== "thickness" && d.kind !== "diameter") out.push(`${path}.tolerance.kind fit does not go with a ${d.kind}.`);
    if (!FIT_CODE.test(t.code)) out.push(`${path}.tolerance.code is no tolerance class such as H7 or g6.`);
    if (t.partner !== undefined && !FIT_CODE.test(t.partner)) out.push(`${path}.tolerance.partner is no tolerance class such as H7 or g6.`);
    else if (t.partner !== undefined && isHoleCode(t.partner) === isHoleCode(t.code)) out.push(`${path}.tolerance.partner goes with a hole when code is one of a shaft, and the other way round.`);
    return out;
  }
  if (t.kind === "even" ? !(t.value > 0) : !(t.upper >= t.lower)) out.push(t.kind === "even" ? `${path}.tolerance.value is not above 0.` : `${path}.tolerance.upper lies below lower.`);
  if (d.kind === "angle" && (t.kind === "even" ? [t.value] : [t.upper, t.lower]).some((n) => Math.abs(n) > 360)) out.push(`${path}.tolerance is more than 360 degrees.`);
  return out;
}

/** What a text said about a hole. The ranges of the numbers are those of the schema. */
function holeProblems(hole: DrawingHoleNumbers | undefined, path: string): string[] {
  if (!hole) return [];
  const out: string[] = [];
  if (hole.through && hole.depth !== undefined) out.push(`${path}.depth does not go with through.`);
  if ((hole.whole !== undefined) !== (hole.diameter !== undefined)) out.push(`${path}.diameter ${hole.whole ? "is missing; the whole text of a hole has one" : "belongs to the whole text of a hole only"}.`);
  if (!hole.whole && (hole.sink || hole.thread)) out.push(`${path}${hole.sink ? ".sink" : ".thread"} belongs to the whole text of a hole only.`);
  if (hole.sink && (hole.sink.depth === undefined) === (hole.sink.angle === undefined)) out.push(`${path}.sink has either a depth or an angle.`);
  if (hole.thread?.size.trim() === "") out.push(`${path}.thread.size is empty.`);
  return [...out, ...textProblems(hole.thread?.size, `${path}.thread.size`)];
}

function dimensionProblems(d: DrawingDimension, path: string): string[] {
  const out: string[] = [];
  const round = d.kind === "diameter" || d.kind === "radius", counts = round || d.kind === "chamfer";
  const between = d.kind === "distance" || d.kind === "thickness" || d.kind === "angle";
  if (between !== (d.b !== undefined)) out.push(`${path}.b ${between ? "is missing; a distance, a thickness and an angle have two ends" : "belongs to a distance, a thickness or an angle only"}.`);
  if (d.axis !== undefined && d.kind !== "distance") out.push(`${path}.axis belongs to a distance only.`);
  if (d.more !== undefined && (!counts || d.more.length === 0)) out.push(`${path}.more ${!counts ? "belongs to a diameter, a radius or a chamfer only" : "must not be empty"}.`);
  const placed = d.kind === "distance" ? d.place.kind === "row" || d.place.kind === "line" : d.place.kind === (d.kind === "angle" ? "arc" : "leader");
  if (d.wasHole && d.kind !== "diameter") out.push(`${path}.wasHole belongs to a diameter only.`);
  if (d.ordinate && (d.kind !== "distance" || d.axis === undefined || d.textAt !== undefined)) out.push(`${path}.ordinate goes with a distance along an axis only, and not with textAt.`);
  if (!placed) out.push(`${path}.place.kind ${d.place.kind} does not go with a ${d.kind}.`);
  if (d.place.kind === "arc" && !(d.place.radius > 0 && isOnPaper(d.place.radius))) out.push(`${path}.place.radius is ${d.place.radius}; it is above 0 and at most ${MAX_DRAWING_PAPER_MM} mm.`);
  if ((d.kind === "chamfer") !== (d.wasAngle !== undefined)) out.push(`${path}.wasAngle ${d.kind === "chamfer" ? "is missing; a chamfer has an angle" : "belongs to a chamfer only"}.`);
  if (d.kind === "chamfer" && [d.a, ...(d.more ?? [])].some((a) => a.kind !== "face" || a.side !== undefined)) out.push(`${path}: a chamfer is attached to its face.`);
  if (d.kind === "angle" && d.was > 360) out.push(`${path}.was is ${d.was}; an angle has at most 360 degrees.`);
  if (d.place.kind === "line" && !isOnPaper(d.place.offset)) out.push(`${path}.place.offset is more than ${MAX_DRAWING_PAPER_MM} mm.`);
  if (d.place.kind === "leader") out.push(...pointProblems(d.place.to, `${path}.place.to`));
  anchorsOfDimension(d).forEach((a, i) => {
    if (a.kind === "extent" && a.bodies?.length === 0) out.push(`${path}: the bodies of anchor ${i + 1} must not be empty.`);
    if (d.kind === "angle" && a.kind !== "edge" && a.kind !== "face") out.push(`${path}: an angle lies between edges and faces, not at a ${a.kind}.`);
    if (round && a.kind !== "edge" && a.kind !== "face") out.push(`${path}: a ${d.kind} is attached to a round edge or face, not to a ${a.kind}.`);
  });
  return [...out, ...holeProblems(d.wasHole, `${path}.wasHole`), ...toleranceProblems(d, path), ...textProblems(d.before, `${path}.before`), ...textProblems(d.after, `${path}.after`)];
}

/** A name as the user sees it: that of a drawing, of a sheet, of a row of the parts list. */
function nameProblems(name: string, path: string): string[] {
  if (HIDDEN_CHARACTERS.test(name)) return [`${path} has a line break or another character that is not seen.`];
  const issue = selectionSetNameIssue(name);
  if (issue === null) return [];
  return [issue === "empty" ? `${path} must not be empty.` : `${path} is ${name.length} characters long; a name has at most ${MAX_DRAWING_NAME_LENGTH}.`];
}

const holdProblems = (hold: DrawingHold | undefined, path: string): string[] => (hold?.anchor.kind === "extent" ? [`${path}.hold hangs on an extent, which has no point.`] : []);

/** The shortest way from a bend to the point behind it, in mm of the model. */
const LEAST_BEND_WAY = 0.001;
/** The sine of the smallest angle a line turns off by, and of the largest one, 1 and 179 degrees; a little less, so that these two are taken. */
const LEAST_BEND_SINE = Math.sin(Math.PI / 180) - 1e-9;

/** Why no second part of a cutting line begins at its bend: the point behind it lies on the bend itself, or the line runs nearly straight on or back; null: it does. */
export function bendIssue(cut: Pick<DrawingCut, "along" | "legs">, bend: Pick<DrawingBend, "at" | "to">): "near" | "straight" | null {
  const { along } = cut, across = cut.legs[0]!.at;
  const u = bend.to.u - (along.u * bend.at - along.v * across), v = bend.to.v - (along.v * bend.at + along.u * across);
  const way = Math.sqrt(u * u + v * v);
  if (!(way >= LEAST_BEND_WAY)) return "near";
  return Math.abs(along.u * v - along.v * u) / way >= LEAST_BEND_SINE ? null : "straight";
}

function bendProblems(cut: DrawingCut, bend: DrawingBend, path: string): string[] {
  const out = [...holdProblems(bend.hold, path), ...(bend.toHold?.anchor.kind === "extent" ? [`${path}.toHold hangs on an extent, which has no point.`] : [])];
  if (cut.legs.length > 1 || cut.half) out.push(`${path} goes with a line of one piece only, and not with half.`);
  if (cut.end !== undefined) out.push(`${path} does not go with end of the line; it has its own.`);
  if (cut.start !== undefined && cut.start >= bend.at) out.push(`${path} does not lie behind the start of the line.`);
  if (bend.end !== undefined && !(bend.end > 0)) out.push(`${path}.end is not above 0.`);
  const issue = bendIssue(cut, bend);
  if (issue) out.push(issue === "near" ? `${path}.to lies at the bend itself.` : `${path}.to: the line turns off by less than 1 or more than 179 degrees.`);
  return out;
}

function cutProblems(cut: DrawingCut, path: string): string[] {
  const out: string[] = [];
  if (!(Math.abs(Math.hypot(cut.along.u, cut.along.v) - 1) <= 1e-6)) out.push(`${path}.along has not the length 1.`);
  if (cut.legs.length < 1 || cut.legs.length > MAX_DRAWING_CUT_LEGS) return [...out, `${path}.legs holds ${cut.legs.length} pieces; a cutting line has from 1 to ${MAX_DRAWING_CUT_LEGS}.`];
  cut.legs.forEach((leg, i) => {
    const at = `${path}.legs[${i}]`;
    const last = i === cut.legs.length - 1;
    if (last !== (leg.to === undefined)) out.push(`${at}.to ${last ? "belongs to the pieces before the last one only" : "is missing; only the last piece has no end"}.`);
    const before = cut.legs[i - 1]?.to;
    if (leg.to !== undefined && before !== undefined && leg.to <= before) out.push(`${at}.to does not lie behind the piece before.`);
    out.push(...holdProblems(leg.hold, at));
  });
  const first = cut.legs[0]!.to, behind = cut.legs.at(-2)?.to;
  if (cut.start !== undefined && first !== undefined && cut.start >= first) out.push(`${path}.start does not lie before the end of the first piece.`);
  if (cut.end !== undefined && ((behind !== undefined && cut.end <= behind) || (cut.start !== undefined && cut.end <= cut.start))) out.push(`${path}.end does not lie behind the beginning of the last piece.`);
  if (cut.half && cut.legs.length > 1) out.push(`${path}.half goes with a line of one piece only.`);
  return [...out, ...holdProblems(cut.half?.hold, `${path}.half`), ...(cut.bend ? bendProblems(cut, cut.bend, `${path}.bend`) : [])];
}

function brokenOutProblems(list: readonly DrawingBrokenOut[], path: string): string[] {
  if (list.length < 1 || list.length > MAX_DRAWING_BROKEN_OUTS) return [`${path} holds ${list.length} places; a view is broken out at from 1 to ${MAX_DRAWING_BROKEN_OUTS}.`];
  return list.flatMap((b, i) => {
    const at = `${path}[${i}]`, n = b.outline.length;
    const issue = n < 3 || n > MAX_DRAWING_OUTLINE_POINTS ? "count" : outlineIssue(b.outline);
    return [
      ...(issue === "count" ? [`${at}.outline has ${n} corners; an outline has from 3 to ${MAX_DRAWING_OUTLINE_POINTS}.`] : []),
      ...(issue === "crosses" ? [`${at}.outline crosses or touches itself.`] : []),
      ...(issue === "flat" ? [`${at}.outline encloses nothing.`] : []),
      ...holdProblems(b.hold, at),
      ...(b.depthHold?.kind === "extent" ? [`${at}.depthHold hangs on an extent, which has no point.`] : []),
    ];
  });
}

/** The name of a kind of view in a sentence. */
const viewWords = (kind: ViewKind): string => (kind === "auxiliary" ? "an auxiliary view" : `a ${kind}`);

/** What only views of some kinds have, and what each of them must have. `views`: those of the sheet by id. */
function derivedProblems(v: DrawingView, path: string, views: ReadonlyMap<string, DrawingView>): string[] {
  const out: string[] = [];
  const derived = isDerivedKind(v.kind);
  const from = v.from === undefined ? undefined : views.get(v.from);
  const belongs = (field: "letter" | "cut" | "circle" | "scale" | "facing" | "explode" | "shaded", wanted: boolean, to: string, may = wanted): void => {
    const there = v[field] !== undefined;
    if (there ? !may : wanted) out.push(`${path}.${field} ${wanted ? `is missing; ${viewWords(v.kind)} has one` : `belongs to ${to} only`}.`);
  };
  belongs("letter", derived, "a section, a detail or an auxiliary view");
  belongs("cut", v.kind === "section", "a section");
  belongs("circle", v.kind === "detail", "a detail");
  belongs("scale", v.kind === "detail", "a detail, an auxiliary or a pictorial view", v.kind === "detail" || v.kind === "auxiliary" || v.kind === "pictorial");
  belongs("facing", v.kind === "auxiliary", "an auxiliary view");
  belongs("explode", false, "a pictorial view", v.kind === "pictorial");
  belongs("shaded", false, "a pictorial view", v.kind === "pictorial");
  if (v.letter !== undefined && !LETTER.test(v.letter)) out.push(`${path}.letter is not one or two letters from A to Z.`);
  if (derived && v.from === undefined) out.push(`${path}.from is missing; ${viewWords(v.kind)} is taken from another view.`);
  if (from && (v.kind === "section" || v.kind === "auxiliary") && !takesSections(from.kind)) out.push(`${path}.from names a ${from.kind} view; ${viewWords(v.kind)} is taken from one of the six sides.`);
  if (from && v.kind === "detail" && from.kind === "detail") out.push(`${path}.from names a detail; no detail is taken from another one.`);
  if (v.kind === "detail" && from?.cut?.bend) out.push(`${path}.from names a section with a bend; no detail is taken from it.`);
  if (from && !derived && isDerivedKind(from.kind)) out.push(`${path}.from names ${viewWords(from.kind)}; only the other views are placed beside each other.`);
  if (v.cut) out.push(...cutProblems(v.cut, `${path}.cut`));
  if (v.circle && !(v.circle.radius > 0)) out.push(`${path}.circle.radius is not above 0.`);
  if (v.circle) out.push(...holdProblems(v.circle.hold, `${path}.circle`));
  if (v.shorten && (v.kind === "pictorial" || v.kind === "detail")) out.push(`${path}.shorten does not go with a ${v.kind} view.`);
  if (v.shorten && v.cut?.bend) out.push(`${path}.shorten does not go with a section that has a bend.`);
  if (v.shorten && !(v.shorten.low > 0 && v.shorten.high > 0)) out.push(`${path}.shorten leaves nothing of an end.`);
  if (v.shorten?.keep) out.push(...keepProblems(v.shorten.keep, `${path}.shorten.keep`));
  if (v.brokenOut && (!takesSections(v.kind) || v.shorten)) out.push(`${path}.brokenOut goes with one of the six sides only, and not with one that is shortened.`);
  if (v.brokenOut) out.push(...brokenOutProblems(v.brokenOut, `${path}.brokenOut`));
  if (v.facing?.face.side !== undefined) out.push(`${path}.facing.face has a side; a view looks at the whole face.`);
  if (v.facing && !(Math.abs(Math.hypot(v.facing.last.x, v.facing.last.y, v.facing.last.z) - 1) <= 1e-6)) out.push(`${path}.facing.last has not the length 1.`);
  if (v.explode?.noGuide?.length === 0) out.push(`${path}.explode.noGuide must not be empty.`);
  return out;
}

/** The pieces that stay in the middle of a shortened view. */
function keepProblems(keep: NonNullable<DrawingShorten["keep"]>, path: string): string[] {
  if (keep.length < 1 || keep.length > MAX_DRAWING_STRETCHES) return [`${path} holds ${keep.length} pieces; from 1 to ${MAX_DRAWING_STRETCHES} stay in the middle.`];
  return keep.flatMap((k, i) => [
    ...(k.to > k.from ? [] : [`${path}[${i}].to does not lie behind from.`]),
    ...(i > 0 && !(k.from > keep[i - 1]!.to) ? [`${path}[${i}].from does not lie behind the piece before.`] : []),
  ]);
}

/** The names a list of named things uses twice. */
function twice<T>(names: readonly T[]): Set<T> {
  const seen = new Set<T>(), again = new Set<T>();
  for (const n of names) (seen.has(n) ? again : seen).add(n);
  return again;
}

/** The numbers of the parts and the notes with a line. `parts`: the ids of the rows of the parts list. */
function markProblems(s: DrawingSheet, path: string, views: ReadonlyMap<string, DrawingView>, parts: ReadonlySet<string>): string[] {
  const out: string[] = [];
  const share = (n: number): boolean => n >= 0 && n <= 1;
  if (s.balloons?.length === 0) out.push(`${path}.balloons must not be empty.`);
  if (s.callouts?.length === 0) out.push(`${path}.callouts must not be empty.`);
  (s.balloons ?? []).forEach((b, i) => {
    const at = `${path}.balloons[${i}]`;
    const view = views.get(b.view);
    if (!view) out.push(`${at}.view names "${b.view}", which is no view of this sheet.`);
    else if (isDerivedKind(view.kind)) out.push(`${at}.view names ${viewWords(view.kind)}, which has no numbers.`);
    if (!parts.has(b.part)) out.push(`${at}.part names "${b.part}", which is no part of the drawing.`);
    if (b.tip && !(share(b.tip.u) && share(b.tip.v))) out.push(`${at}.tip lies outside of the body.`);
    if (!isOnPaper(b.place.offset) || !isOnPaper(b.place.shift)) out.push(`${at}.place lies more than ${MAX_DRAWING_PAPER_MM} mm away.`);
  });
  (s.callouts ?? []).forEach((c, i) => {
    const at = `${path}.callouts[${i}]`;
    if (!views.has(c.view)) out.push(`${at}.view names "${c.view}", which is no view of this sheet.`);
    if (c.text.trim() === "") out.push(`${at}.text must not be empty.`);
    out.push(...textProblems(c.text, `${at}.text`), ...pointProblems(c.to, `${at}.to`));
  });
  return out;
}

/** Whether a text has nothing but spaces. */
const isBlank = (text: string): boolean => /^ *$/.test(text);
/** What a section, a detail or a datum is called. */
const LETTER = /^[A-Z]{1,2}$/;
const isSize = (n: number): boolean => n > 0 && isOnPaper(n);

function symbolProblems(x: DrawingSymbol, path: string): string[] {
  const out: string[] = [];
  if (x.was !== undefined && !(x.was > 0)) out.push(`${path}.was is not above 0.`);
  if (x.kind === "datum") {
    if (!LETTER.test(x.letter)) out.push(`${path}.letter is not one or two letters from A to Z.`);
    return out;
  }
  if (x.value !== undefined && !(x.value > 0)) out.push(`${path}.value is not above 0.`);
  if (x.kind === "frame") {
    if (x.datums && (x.datums.length < 1 || x.datums.length > 3 || !x.datums.every((l) => LETTER.test(l)))) out.push(`${path}.datums are not from 1 to 3 times one or two letters from A to Z.`);
    return out;
  }
  if ((x.parameter === undefined) !== (x.value === undefined)) out.push(`${path}.parameter and value go together.`);
  if ((x.parameter === undefined) === (x.text === undefined)) out.push(`${path} has either a parameter with its value or a text.`);
  if (x.text !== undefined && isBlank(x.text)) out.push(`${path}.text must not be empty.`);
  return [...out, ...textProblems(x.text, `${path}.text`)];
}

/** What an edge, a corner or a face is called, whichever side of it is meant: the same for two references to one thing. */
export function thingKey(a: DrawingAnchor): string {
  if (a.kind === "extent") return JSON.stringify(a);
  return JSON.stringify([a.kind, a.at.body, a.at.path ?? [], a.kind === "edge" ? a.edge : a.kind === "vertex" ? a.vertex : a.face]);
}

/** Whether a mark or a number can sit in the middle of it: at a round edge or face. Whether it is round is only known from the model. */
const isEdgeOrFace = (a: DrawingAnchor): boolean => a.kind === "edge" || a.kind === "face";

function holeTableProblems(tables: readonly DrawingHoleTable[], path: string): string[] {
  return [
    ...[...twice(tables.map((t) => t.view))].map((v) => `${path} has two tables for the view "${v}".`),
    ...tables.flatMap((t, i) => {
      const at = `${path}[${i}]`, n = t.holes.length;
      if (n < 1 || n > MAX_DRAWING_HOLE_ROWS) return [`${at}.holes holds ${n} holes; a table has from 1 to ${MAX_DRAWING_HOLE_ROWS}.`];
      return [
        ...(t.originX.kind === "extent" || t.originY?.kind === "extent" ? [`${at}: the origin is an extent, which has no point.`] : []),
        ...[...twice(t.holes.map((h) => h.number))].map((x) => `${at}.holes uses the number ${x} twice.`),
        ...t.holes.flatMap((h, k) => [...(isEdgeOrFace(h.at) ? [] : [`${at}.holes[${k}].at is no round edge or face.`]), ...holeProblems(h.wasHole, `${at}.holes[${k}].wasHole`)]),
        ...pointProblems(t.place, `${at}.place`),
      ];
    }),
  ];
}

/** What the user set and drew on a sheet by hand: centre lines, free shapes, pictures, symbols, tables of holes, signs of the table of changes and sketches. `revisions`: the ids of its rows. */
function handProblems(s: DrawingSheet, path: string, views: ReadonlyMap<string, DrawingView>, revisions: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const [name, list] of [["centres", s.centres], ["shapes", s.shapes], ["pictures", s.pictures], ["symbols", s.symbols], ["holeTables", s.holeTables], ["revisionMarks", s.revisionMarks], ["sketches", s.sketches]] as const) if (list?.length === 0) out.push(`${path}.${name} must not be empty.`);
  const onView = (view: string, at: string): void => {
    if (!views.has(view)) out.push(`${at}.view names "${view}", which is no view of this sheet.`);
  };
  (s.centres ?? []).forEach((c, i) => {
    const at = `${path}.centres[${i}]`;
    onView(c.view, at);
    if (!c.b && c.a.kind !== "edge" && c.a.kind !== "face") out.push(`${at}.a: a centre mark is attached to a round edge or face, not to another thing.`);
    if (c.more) {
      if (c.b) out.push(`${at}.more does not go with b.`);
      const n = c.more.length + 1;
      if (n < 3 || n > MAX_DRAWING_HOLE_ROWS) out.push(`${at} is a pitch circle through ${n} holes; it has from 3 to ${MAX_DRAWING_HOLE_ROWS}.`);
      else if (!c.more.every(isEdgeOrFace)) out.push(`${at}.more: a pitch circle goes through round edges or faces, not through another thing.`);
      else if (twice([c.a, ...c.more].map(thingKey)).size > 0) out.push(`${at}.more names a hole twice.`);
    }
    for (const a of [c.a, c.b]) if (a?.kind === "extent" && a.bodies?.length === 0) out.push(`${at}: the bodies of an extent must not be empty.`);
  });
  (s.shapes ?? []).forEach((x, i) => {
    const at = `${path}.shapes[${i}]`;
    if (x.kind === "circle") {
      out.push(...pointProblems(x.centre, `${at}.centre`));
      if (!isSize(x.radius)) out.push(`${at}.radius is ${x.radius}; it is above 0 and at most ${MAX_DRAWING_PAPER_MM} mm.`);
      return;
    }
    out.push(...pointProblems(x.a, `${at}.a`), ...pointProblems(x.b, `${at}.b`));
    const wide = x.a.x !== x.b.x, high = x.a.y !== x.b.y;
    if (x.kind === "line" ? !wide && !high : !wide || !high) out.push(`${at} has no size.`);
  });
  (s.pictures ?? []).forEach((p, i) => {
    const at = `${path}.pictures[${i}]`;
    out.push(...pictureProblems(p.picture, `${at}.picture`), ...pointProblems(p.at, `${at}.at`));
    if (!isSize(p.width)) out.push(`${at}.width is ${p.width}; it is above 0 and at most ${MAX_DRAWING_PAPER_MM} mm.`);
    if (p.made !== undefined && !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(p.made)) out.push(`${at}.made is no day such as 2026-12-31.`);
  });
  (s.symbols ?? []).forEach((x, i) => {
    const at = `${path}.symbols[${i}]`;
    onView(x.view, at);
    out.push(...pointProblems(x.to, `${at}.to`), ...symbolProblems(x, at));
  });
  (s.holeTables ?? []).forEach((t, i) => onView(t.view, `${path}.holeTables[${i}]`));
  out.push(...holeTableProblems(s.holeTables ?? [], `${path}.holeTables`));
  (s.revisionMarks ?? []).forEach((m, i) => {
    const at = `${path}.revisionMarks[${i}]`;
    if (!revisions.has(m.revision)) out.push(`${at}.revision names "${m.revision}", which is no row of the table of changes.`);
    if (m.view !== undefined) onView(m.view, at);
    out.push(...pointProblems(m.at, `${at}.at`));
  });
  (s.sketches ?? []).forEach((x, i) => {
    const at = `${path}.sketches[${i}]`;
    if (x.view !== undefined) onView(x.view, at);
    if (x.view !== undefined && views.get(x.view)?.kind === "pictorial") out.push(`${at}.view names a pictorial view; a sketch lies on one that is seen straight.`);
    out.push(...sheetSketchProblems(x, at));
  });
  return out;
}

function revisionProblems(rows: readonly DrawingRevision[], path: string): string[] {
  if (rows.length < 1 || rows.length > MAX_DRAWING_REVISIONS) return [`${path} holds ${rows.length} rows; a table of changes has from 1 to ${MAX_DRAWING_REVISIONS}.`];
  return rows.flatMap((r, i) => {
    const at = `${path}[${i}]`;
    return [
      ...(isBlank(r.mark) ? [`${at}.mark must not be empty.`] : []),
      ...textProblems(r.mark, `${at}.mark`),
      ...textProblems(r.text, `${at}.text`),
      ...textProblems(r.date, `${at}.date`),
      ...textProblems(r.name, `${at}.name`),
    ];
  });
}

function partProblems(parts: readonly DrawingPart[], path: string): string[] {
  if (parts.length < 1 || parts.length > MAX_DRAWING_PARTS) return [`${path} holds ${parts.length} rows; a parts list has from 1 to ${MAX_DRAWING_PARTS}.`];
  const bodies = parts.flatMap((p) => p.bodies);
  if (bodies.length > MAX_DRAWING_PART_BODIES) return [`${path} names ${bodies.length} bodies; a parts list names at most ${MAX_DRAWING_PART_BODIES}.`];
  return [
    ...[...twice(parts.map((p) => p.number))].map((n) => `${path} uses the number ${n} twice.`),
    ...[...twice(bodies)].map((b) => `${path} names the body "${b}" twice.`),
    ...parts.flatMap((p, i) => [...(p.bodies.length === 0 ? [`${path}[${i}].bodies must not be empty.`] : []), ...(p.name === undefined ? [] : nameProblems(p.name, `${path}[${i}].name`))]),
  ];
}

function sheetProblems(s: DrawingSheet, path: string, parts: ReadonlySet<string>, revisions: ReadonlySet<string>): string[] {
  const out: string[] = s.name === undefined ? [] : nameProblems(s.name, `${path}.name`);
  const named = out.length;
  if (s.views.length > MAX_DRAWING_SHEET_VIEWS) out.push(`${path}.views holds ${s.views.length} views; a sheet holds at most ${MAX_DRAWING_SHEET_VIEWS}.`);
  if (s.dimensions.length > MAX_DRAWING_DIMENSIONS) out.push(`${path}.dimensions holds ${s.dimensions.length} dimensions; a sheet holds at most ${MAX_DRAWING_DIMENSIONS}.`);
  if (s.notes.length > MAX_DRAWING_NOTES) out.push(`${path}.notes holds ${s.notes.length} lines; a sheet holds at most ${MAX_DRAWING_NOTES}.`);
  if ((s.balloons?.length ?? 0) > MAX_DRAWING_BALLOONS) out.push(`${path}.balloons holds ${s.balloons!.length} numbers; a sheet holds at most ${MAX_DRAWING_BALLOONS}.`);
  if ((s.callouts?.length ?? 0) > MAX_DRAWING_CALLOUTS) out.push(`${path}.callouts holds ${s.callouts!.length} notes; a sheet holds at most ${MAX_DRAWING_CALLOUTS}.`);
  if ((s.centres?.length ?? 0) > MAX_DRAWING_CENTRES) out.push(`${path}.centres holds ${s.centres!.length} centre lines; a sheet holds at most ${MAX_DRAWING_CENTRES}.`);
  if ((s.shapes?.length ?? 0) > MAX_DRAWING_SHAPES) out.push(`${path}.shapes holds ${s.shapes!.length} shapes; a sheet holds at most ${MAX_DRAWING_SHAPES}.`);
  if ((s.pictures?.length ?? 0) > MAX_DRAWING_PICTURES) out.push(`${path}.pictures holds ${s.pictures!.length} pictures; a sheet holds at most ${MAX_DRAWING_PICTURES}.`);
  if ((s.symbols?.length ?? 0) > MAX_DRAWING_SYMBOLS) out.push(`${path}.symbols holds ${s.symbols!.length} symbols; a sheet holds at most ${MAX_DRAWING_SYMBOLS}.`);
  if ((s.holeTables?.length ?? 0) > MAX_DRAWING_HOLE_TABLES) out.push(`${path}.holeTables holds ${s.holeTables!.length} tables; a sheet holds at most ${MAX_DRAWING_HOLE_TABLES}.`);
  if ((s.revisionMarks?.length ?? 0) > MAX_DRAWING_REVISION_MARKS) out.push(`${path}.revisionMarks holds ${s.revisionMarks!.length} signs; a sheet holds at most ${MAX_DRAWING_REVISION_MARKS}.`);
  if ((s.sketches?.length ?? 0) > MAX_DRAWING_SKETCHES) out.push(`${path}.sketches holds ${s.sketches!.length} sketches; a sheet holds at most ${MAX_DRAWING_SKETCHES}.`);
  if (out.length > named) return out;
  if ((s.paper === "custom") !== (s.size !== undefined)) out.push(`${path}.size ${s.size ? "belongs to the paper custom only" : "is missing; the paper custom has one"}.`);
  if (s.size && (s.landscape ? s.size.width < s.size.height : s.size.width > s.size.height)) out.push(`${path}.landscape does not go with the size of the paper.`);
  if (s.list && (s.views.length > 0 || s.dimensions.length > 0 || s.balloons || s.callouts || s.centres || s.shapes || s.pictures || s.symbols || s.holeTables || s.revisionMarks || s.sketches || s.scale || s.target)) out.push(`${path} is the sheet of the parts list and holds something else.`);
  const views = new Map(s.views.map((v) => [v.id, v]));
  const from = new Map(s.views.map((v) => [v.id, v.from]));
  const letters = twice(s.views.flatMap((v) => (v.letter === undefined ? [] : [v.letter])));
  for (const letter of letters) out.push(`${path}.views uses the letter ${letter} twice.`);
  s.views.forEach((v, i) => {
    const at = `${path}.views[${i}]`;
    out.push(...pointProblems(v.place, `${at}.place`), ...derivedProblems(v, at, views));
    if (v.from === undefined) return;
    if (!from.has(v.from)) {
      out.push(`${at}.from names "${v.from}", which is no view of this sheet.`);
      return;
    }
    // A way that is longer than there are views goes round in a circle.
    let way: string | undefined = v.id;
    for (let n = 0; n <= from.size && way !== undefined; n++) way = from.get(way);
    if (way !== undefined) out.push(`${at}.from leads back to where it started.`);
  });
  s.dimensions.forEach((d, i) => {
    const at = `${path}.dimensions[${i}]`;
    if (!from.has(d.view)) out.push(`${at}.view names "${d.view}", which is no view of this sheet.`);
    if (d.arm !== undefined && !views.get(d.view)?.cut?.bend) out.push(`${at}.arm goes with a section that has a bend only.`);
    out.push(...dimensionProblems(d, at));
  });
  out.push(...markProblems(s, path, views, parts), ...handProblems(s, path, views, revisions));
  const { logo, mass: _mass, general, ...texts } = s.title;
  if (general && s.title.tolerance !== undefined) out.push(`${path}.title.general does not go with a tolerance in words.`);
  if (general?.kind === "value" && !(general.value > 0)) out.push(`${path}.title.general.value is not above 0.`);
  for (const [key, text] of Object.entries(texts)) out.push(...textProblems(text, `${path}.title.${key}`));
  s.notes.forEach((n, i) => out.push(...textProblems(n, `${path}.notes[${i}]`)));
  return logo ? [...out, ...pictureProblems(logo, `${path}.title.logo`)] : out;
}

/** The rules the schema cannot say; for a document that matches it. A reference to the model that finds nothing is no error. Ids: id-rules.ts. */
export function drawingProblems(doc: Pick<HalfCubeDocument, "format" | "settings"> & WithDrawings): string[] {
  const out: string[] = [];
  const list = drawingsOf(doc);
  for (const [has, name] of [[doc.drawings !== undefined, "document.drawings"], [doc.settings.projection !== undefined, "document.settings.projection"]] as const)
    if (has && doc.format < DOCUMENT_FORMAT_SURFACES) out.push(`${name} belongs to the format version ${DOCUMENT_FORMAT_SURFACES}, but the document has the version ${doc.format}.`);
  if (list.length > MAX_DRAWINGS) return [...out, `document.drawings holds ${list.length} drawings; a document holds at most ${MAX_DRAWINGS}.`];
  list.forEach((d, i) => {
    const path = `document.drawings[${i}]`;
    out.push(...nameProblems(d.name, `${path}.name`));
    if (d.sheets.length < 1 || d.sheets.length > MAX_DRAWING_SHEETS) out.push(`${path}.sheets holds ${d.sheets.length} sheets; a drawing has from 1 to ${MAX_DRAWING_SHEETS}.`);
    const checkWays = (refs: readonly DrawingBodyRef[], where: string) => {
      const long = refs.find((r) => (r.path?.length ?? 0) > MAX_COMPONENT_DEPTH);
      if (long) out.push(`${where}: a way to a body has ${long.path!.length} occurrences; it has at most ${MAX_COMPONENT_DEPTH}.`);
    };
    d.sheets.forEach((s, k) => {
      const count = referenceCount(s);
      if (count > MAX_DRAWING_ANCHORS) out.push(`${path}.sheets[${k}] has ${count} references to the model; a sheet has at most ${MAX_DRAWING_ANCHORS}.`);
      checkWays(bodyRefsOfSheet(s), `${path}.sheets[${k}]`);
    });
    const all = drawingReferenceCount(d);
    if (all > MAX_DRAWING_REFERENCES) out.push(`${path} has ${all} references to the model; a drawing has at most ${MAX_DRAWING_REFERENCES}.`);
    if (d.whole?.length === 0) out.push(`${path}.whole must not be empty.`);
    if (d.parts) out.push(...partProblems(d.parts, `${path}.parts`));
    else if (d.leftOut) out.push(`${path}.leftOut belongs to a drawing with a parts list only.`);
    if (d.sheets.filter((s) => s.list).length > 1) out.push(`${path} has more than one sheet of the parts list.`);
    checkWays([...(d.whole ?? []), ...(d.leftOut ?? [])], path);
    if (d.revisions) out.push(...revisionProblems(d.revisions, `${path}.revisions`));
    d.sheets.forEach((s, k) => {
      if (d.revisions && s.title.revision !== undefined) out.push(`${path}.sheets[${k}].title.revision does not go with a table of changes.`);
    });
    const parts = new Set((d.parts ?? []).map((p) => p.id));
    const revisions = new Set((d.revisions ?? []).flatMap((r) => (r.id === undefined ? [] : [r.id])));
    d.sheets.forEach((s, k) => out.push(...sheetProblems(s, `${path}.sheets[${k}]`, parts, revisions)));
  });
  return out;
}
