// What the commands of the technical drawings share (builtin-drawing*.ts): the answers to what is refused, their parameters, how a reference gets the way to its body, and
// how a sheet and its dimensions are measured.
import { bodyPlaces, anchorWithRefs, placedRef } from "../document/drawing-places.ts";
import { anchorsOfDimension, drawingById, isPlainView, MAX_DRAWING_NAME_LENGTH, projectionOf, targetOfSheet } from "../document/drawings.ts";
import type { DocumentStore } from "../document/store.ts";
import type {
  Drawing,
  DrawingAnchor,
  DrawingBodyRef,
  DrawingDimension,
  DrawingDimensionPlace,
  DrawingEdgeLine,
  DrawingHoleNumbers,
  DrawingLines,
  DrawingPaperSize,
  DrawingSheet,
  DrawingTarget,
  DrawingTitle,
  DrawingView,
  HalfCubeDocument,
  SurfacePicture,
} from "../document/types.ts";
import { MAX_DRAWING_LOGO_BYTES, MAX_DRAWING_LOGO_PIXELS, MAX_DRAWING_PAPER_MM, MIN_DRAWING_PAPER_MM } from "../engine/generated/protocol.ts";
import { renewSheet, type NewSheetOptions } from "../drawing/auto.ts";
import { armAt, type Arm } from "../drawing/bend.ts";
import type { Ref } from "../drawing/features.ts";
import { frameOf, type ViewFrame } from "../drawing/frames.ts";
import { paperFits } from "../drawing/paper.ts";
import { isCutOpen } from "../drawing/seen-anchors.ts";
import { frameFor, readOnSheet } from "../drawing/scene.ts";
import { DrawingUnavailable, type DrawingService, type MeasuredTarget } from "../drawing/service.ts";
import { leftOutRefs, shownEntries } from "../drawing/shown.ts";
import { readHoleOf } from "../drawing/hole-numbers.ts";
import { readDimension, type DimensionReading } from "../drawing/state.ts";
import { roundNoise } from "../drawing/text.ts";
import { templateTitle } from "../drawing/template.ts";
import type { AnchorAnswers, SheetInput, SheetScene } from "../drawing/types.ts";
import { basisOfView, takesDimensions } from "../drawing/view-basis.ts";
import type { MeasuredView, ViewPoint } from "../drawing/viewspace.ts";
import { findView, isRefusal, newTitle, type DrawingDefaults, type DrawingDone, type DrawingRefusal } from "../model/drawing-edit.ts";
import { projectSizeLimit } from "../model/meshes.ts";
import { array, number, object, oneOf, optional, string, type JsonValue } from "./params.ts";
import { fail, failParams, type CommandContext } from "./registry.ts";

// ------------------------------------------------------------------------------------------------ answers to what is refused

const REFUSED_TEXT = {
  nothing_to_draw: "nothingShown",
  too_many: "tooMany",
  text: "badText",
  name: "badText",
  last_sheet: "lastSheet",
  list_exists: "listExists",
  not_on_list: "notOnList",
  not_from_here: "notFromHere",
  bad_line: "badLine",
  nothing_to_shorten: "nothingToShorten",
  no_letter: "noLetter",
} as const;
const TOO_MANY_TEXT = { drawings: "tooManyDrawings", sheets: "tooManySheets", parts: "tooManyParts", brokenOuts: "tooManyBrokenOuts", revisions: "tooManyRevisions", holeTables: "tooManyHoleTables", holes: "tooManyHoles", revisionMarks: "tooManyRevisionMarks", sketches: "tooManySketches" } as const;

const REFUSED_LOG = {
  last_sheet: "A drawing keeps at least one sheet.",
  list_exists: "The drawing already has a sheet with the parts list.",
  not_on_list: "The sheet of the parts list takes no views, dimensions or notes with a line.",
  bad_line: "The points make no line that crosses the part.",
  nothing_to_shorten: "The view has no stretch that could be left out.",
  no_letter: "Every letter is given on this sheet.",
} as const;

/** Answers a refused edit; `details.drawing` names the words of it (main.drawing.refused), `details.refusal` holds the refusal. */
export function answer(refusal: DrawingRefusal): never {
  const details = (drawing?: string) => ({ reason: "drawing", ...(drawing ? { drawing } : {}), refusal });
  switch (refusal.reason) {
    case "not_found":
      return fail("not_found", `The document has no ${refusal.kind} "${refusal.id}" there.`, { ...details(), kind: refusal.kind, id: refusal.id });
    case "name":
      return fail("refused", refusal.error === "empty" ? "The name is empty." : refusal.error === "hidden" ? "The name has a character that is not seen." : `The name is too long; it has at most ${refusal.limit} characters.`, details(REFUSED_TEXT.name));
    case "text":
      return fail("refused", refusal.error === "too_long" ? `"${refusal.field}" is longer than ${refusal.limit} characters.` : `"${refusal.field}" has a line break or another character that is not seen.`, details(REFUSED_TEXT.text));
    case "too_many":
      return fail("refused", `There can be at most ${refusal.limit} ${refusal.what}.`, { ...details(refusal.what in TOO_MANY_TEXT ? TOO_MANY_TEXT[refusal.what as keyof typeof TOO_MANY_TEXT] : REFUSED_TEXT.too_many), limit: refusal.limit });
    case "nothing_to_draw":
      return fail("refused", "There is no visible body to draw.", details(REFUSED_TEXT.nothing_to_draw));
    case "no_dimensions_here":
      return fail("refused", "This view takes no dimensions; use a straight view such as the top view.", { ...details("noDimensionsHere"), view: refusal.view });
    case "not_from_here":
      return fail("refused", "This is not possible in this view; use a straight view such as the top view.", { ...details(REFUSED_TEXT.not_from_here), view: refusal.view });
    case "last_sheet":
    case "list_exists":
    case "not_on_list":
    case "bad_line":
    case "nothing_to_shorten":
    case "no_letter":
      return fail("refused", REFUSED_LOG[refusal.reason], details(REFUSED_TEXT[refusal.reason]));
    case "invalid":
      return fail("refused", refusal.problems.join(" "), details());
  }
}

/** Why something about a drawing cannot be done, by the name of its words (main.drawing.refused), with the sentence for the log. */
const REFUSED = {
  fitKind: "A tolerance class goes with a distance, a thickness or a diameter only.",
  fitForm: "A tolerance class is one or two letters and one or two digits, such as H7 or g6.",
  fitPartner: "The class of the other part has to be one of a shaft for a hole, and of a hole for a shaft.",
  toleranceOrder: "The upper deviation is below the lower one.",
  toleranceUnits: "One of the two measures an angle and the other a length.",
  noTolerance: "The dimension has no tolerance that could be copied.",
  alikeKind: "Only a chamfer can speak for the others of its step.",
  fullKind: "Only a diameter can say everything about its hole.",
  chainTooFew: "At least two references at different places are needed.",
  chainPlace: "The line cannot stand there: above or below for level dimensions, left or right for upright ones.",
  chamferNotInView: "The view does not show the chamfer from the side.",
  chamferNotAlike: "There are no other chamfers of the same step that are surely the same size.",
  chamferNotSquare: "The faces beside the chamfer do not stand square on each other, so it has no length and angle of this kind.",
  notFlatFace: "The clicked face is not flat.",
  sideShowsIt: "One of the straight views looks at this face already.",
  halfOneLeg: "Only a section along one straight line can end at an axis.",
  halfNoAxis: "The reference has no axis that crosses the cutting line at one place.",
  halfOutside: "The axis does not lie inside the part.",
  outlineCrosses: "The outline crosses itself.",
  outlineFlat: "The outline encloses nothing.",
  brokenOutOverlap: "The outline meets another broken-out place of this view.",
  noDepth: "Nothing lies at this depth.",
  noDepthHere: "The reference lies at no one depth in this view.",
  notWithBreaks: "A shortened view cannot be broken out, and a broken-out view cannot be shortened.",
  breaksOverlap: "The pieces that stay meet each other or the ends.",
  nothingToExplode: "There is only one part, so nothing can be moved apart.",
  notRound: "A centre mark needs a circle that is seen face-on, or a round face or edge seen from the side.",
  centreNotStraight: "A centre line lies between two straight edges or axes that the view shows as lines.",
  notParallel: "The two do not run the same way.",
  onePlace: "The two lie on one line, so there is no middle between them.",
  noLength: "The view does not show how long this round face is.",
  centreThere: "There is a centre line at this place already.",
  centreTooSmall: "The circle is too small on this sheet to be marked.",
  shapeNoSize: "The shape has no size, or leaves what a sheet can hold.",
  pictureTooLarge: "The picture is too large for a sheet.",
  paperTooSmall: "The title block has no room on this paper.",
  paperSize: "Only a paper of its own size has a width and a height, and it needs both.",
  scaleKind: "Only a detail, an auxiliary and a pictorial view have a scale of their own.",
  revisionMark: "The last mark is neither a letter nor a number, so the next one has to be given.",
  revisionInTable: "The state of the drawing stands in its table of changes.",
  symbolNoLine: "The view does not show this line.",
  shadedKind: "Only a pictorial view can be filled with colour.",
  overBend: "The dimension would reach over the bend of the section and be wrong at the part.",
  bendNear: "The third point lies at the bend itself.",
  bendStraight: "The line has to turn off by at least 1 and at most 179 degrees.",
  bendStart: "The line has to begin before it turns off.",
  bendBlocked: "The section ends at an axis or is shortened, or a detail or a table of holes belongs to it: none of these goes with a bend.",
  notWithBend: "This is not possible at a section with a bend.",
  behindBend: "A centre line of one's own stands in the part of the section before the bend only.",
  pitchTooFew: "A pitch circle needs three holes.",
  holeTwice: "Two of the holes have their middle at one place.",
  axesNotParallel: "The holes do not go the same way.",
  fromSide: "The view does not look into the holes.",
  inLine: "The middles of the holes lie on one straight line.",
  notOnCircle: "The middles of the holes do not lie on one circle.",
  ordinateOrigin: "The origin needs a place in both directions of the view.",
  ordinateNotHole: "Coordinates go to round things that the view shows as circles.",
  ordinateNothing: "Every hole lies where the origin is.",
  ordinatePlace: "There is no row left for a number.",
  notOrdinate: "Only an ordinate dimension belongs to a set that is deleted together.",
  ordinateFixed: "The direction of an ordinate dimension belongs to its set and stays.",
  holeTableThere: "The view has a table of holes already.",
  holeTableOpenings: "The view shows a table of openings already, whose numbers begin at 1 as well.",
  holeTableOnBend: "A section with a bend takes no table of holes.",
  tooManyHoleTables: "A sheet has as many tables of holes as it takes.",
  noRevision: "The table of changes has no row yet that a sign could name.",
} as const;
export type RefusedWord = keyof typeof REFUSED;

export const refuse = (word: RefusedWord, more: Record<string, JsonValue> = {}): never => fail("refused", REFUSED[word], { reason: "drawing", drawing: word, ...more });

export const check = <T extends object>(value: T | DrawingRefusal): T => (isRefusal(value) ? answer(value) : value);

export const done = (result: DrawingDone): { drawing: Drawing; changed: boolean } => (result.ok ? { drawing: result.drawing, changed: result.changed } : answer(result.refusal));

/** Why a measurement did not work, as the answer of a command. */
export function unavailable(error: unknown): never {
  if (!(error instanceof DrawingUnavailable)) throw error;
  const { code, cause, names } = error.problem;
  const words = code === "nothing_shown" ? "nothingShown" : code === "not_built" ? (names ? "notBuiltNamed" : "notBuilt") : code === "model_failed" || code === "model_busy" || code === "model_cancelled" || code === "engine_down" ? "noModel" : code === "cancelled" ? "cancelled" : null;
  return fail(words ? "refused" : "engine", cause, { reason: "drawing", ...(words ? { drawing: words } : {}), ...(names ? { names: [...names] } : {}), problem: code });
}

export function serviceOf(ctx: CommandContext): DrawingService {
  return ctx.model.drawings ?? fail("unavailable", "Drawings need the engine side of the model.", { reason: "no_engine" });
}

export function drawingOf(ctx: CommandContext, id: string): Drawing {
  return drawingById(ctx.store.getSnapshot(), id) ?? answer({ reason: "not_found", kind: "drawing", id });
}

/** The measurement belongs to the document as it was; anything that changed it meanwhile makes it worthless. */
export function unchanged(store: DocumentStore, before: HalfCubeDocument): void {
  if (store.getSnapshot() !== before) fail("busy", "The document changed while the drawing was being measured, so nothing was done. Run the command again.", { reason: "drawing", drawing: "changed" });
}

/** What a sheet shows now (DrawingService.targetOf): what a measurement for it has to be made on. */
export async function shownTarget(service: DrawingService, drawing: Drawing, sheet: DrawingSheet, signal?: AbortSignal): Promise<DrawingTarget> {
  try {
    return await service.targetOf(drawing, sheet, signal);
  } catch (error) {
    return unavailable(error);
  }
}

export async function measureTarget(service: DrawingService, target: DrawingTarget, leftOut: readonly DrawingBodyRef[], signal?: AbortSignal): Promise<MeasuredTarget> {
  try {
    return await service.measureTarget(target, leftOut, signal);
  } catch (error) {
    return unavailable(error);
  }
}

// ------------------------------------------------------------------------------------------------ parameters

export const id = string({ minLength: 1, description: "Id of the drawing (\"z12\")." });
export const viewId = string({ minLength: 1, description: "Id of the view (\"z14\")." });
export const sheetId = optional(string({ minLength: 1, description: "Id of the sheet (\"z13\"). Default: the first one." }));
export const dimensionId = string({ minLength: 1, description: "Id of the dimension (\"z20\")." });
export const drawingName = (description: string) => string({ minLength: 1, description: `${description} At most ${MAX_DRAWING_NAME_LENGTH} characters.` });

export const WAYS = ["base", "chain", "table"] as const;
export const PAPERS = ["A0", "A1", "A2", "A3", "A4", "A5", "ansiA", "ansiB", "ansiC", "ansiD", "ansiE", "legal", "archA", "archB", "archC", "archD", "archE", "archE1", "custom"] as const satisfies readonly DrawingSheet["paper"][];
export const paperSizeParam = object(
  { width: number({ min: MIN_DRAWING_PAPER_MM, max: MAX_DRAWING_PAPER_MM }), height: number({ min: MIN_DRAWING_PAPER_MM, max: MAX_DRAWING_PAPER_MM }) },
  { description: "Only of the paper custom: its size as it lies, in mm." },
);
type Paper = Pick<DrawingSheet, "paper" | "landscape" | "size">;

/** The paper that is meant when only a part of it is given: one of its own size keeps it, and turns it with `landscape`. Refuses one without room for the title block. */
export function paperOf(old: Paper, p: { paper?: Paper["paper"] | undefined; landscape?: boolean | undefined; size?: DrawingPaperSize | undefined }): Paper {
  const paper = p.paper ?? (p.size ? "custom" : old.paper);
  let size = paper === "custom" ? (p.size ?? old.size) : undefined;
  if ((paper === "custom") !== (size !== undefined) || (p.size && paper !== "custom")) return refuse("paperSize");
  if (size && p.landscape !== undefined && size.width !== size.height && size.width > size.height !== p.landscape) size = { width: size.height, height: size.width };
  const landscape = size ? (size.width === size.height ? (p.landscape ?? old.landscape) : size.width > size.height) : (p.landscape ?? old.landscape);
  return paperFits(paper, landscape, size) ? { paper, landscape, ...(size ? { size } : {}) } : refuse("paperTooSmall");
}

export const onPaper = (sheet: DrawingSheet, { paper, landscape, size }: Paper): DrawingSheet => withField({ ...sheet, paper, landscape }, "size", size);

export const VIEW_KINDS = ["top", "front", "left", "right", "back", "bottom", "pictorial"] as const;
export const DIMENSION_KINDS = ["distance", "diameter", "radius", "thickness", "angle"] as const;
export const SIDES = ["above", "below", "left", "right"] as const;
export const DIRECTIONS = ["horizontal", "vertical"] as const;
export const ENDS = ["a", "b"] as const;

export const paperMm = number({ min: -MAX_DRAWING_PAPER_MM, max: MAX_DRAWING_PAPER_MM, description: "mm of paper." });
export const armParam = optional(oneOf(["first", "second"] as const, { description: "Only at a section with a bend: the part before the bend (first) or the one behind it. Default: the one in which all of it can be measured, first before second." }));
export const point = object({ x: paperMm, y: paperMm }, { description: "A point or a way on the paper: x to the right, y down." });
export const bodyRef = object(
  { body: string({ minLength: 1, description: "Id of the body." }), path: optional(array(string({ minLength: 1 }), { description: "The occurrences on the way from the drawn component to it, when it is there several times." })) },
  { description: "A body at one of its places." },
);

export const anchorParam = object(
  {
    kind: oneOf(["edge", "vertex", "face", "extent"] as const, { description: "edge, vertex and face take at and the name; extent takes axis and end." }),
    at: optional(bodyRef),
    edge: optional(string({ minLength: 1, description: "edge: BodyEdge.name." })),
    vertex: optional(string({ minLength: 1, description: "vertex: BodyVertex.name." })),
    face: optional(string({ minLength: 1, description: "face: BodyFace.name." })),
    side: optional(oneOf(["low", "high"] as const, { description: "face: the outline of a round face seen from the side." })),
    bodies: optional(array(bodyRef, { minItems: 1, description: "extent: the bodies that count. Absent: all shown ones." })),
    axis: optional(oneOf(["x", "y", "z"] as const)),
    end: optional(oneOf(["low", "high"] as const)),
  },
  { description: "What a dimension hangs on." },
);

export const placeParam = object(
  {
    kind: oneOf(["row", "line", "leader", "arc"] as const, { description: "row and line: a distance, with side and row or offset. arc: an angle, with radius and sector. leader: the others, with to." }),
    side: optional(oneOf(SIDES)),
    row: optional(number({ integer: true, min: 0, max: 1000, description: "row: 0 is next to the view." })),
    offset: optional(paperMm),
    to: optional(point),
    radius: optional(number({ min: 1, max: MAX_DRAWING_PAPER_MM, description: "arc: mm of paper from where the two lines meet." })),
    sector: optional(number({ integer: true, min: 0, max: 3, description: "arc: which of the four fields between the lines. Default: the first." })),
  },
  { description: "Where the dimension stands." },
);

export const lineParam = object(
  {
    kind: oneOf(["edge", "outline", "body"] as const),
    at: bodyRef,
    edge: optional(string({ minLength: 1 })),
    face: optional(string({ minLength: 1 })),
  },
  { description: "Lines of a view: an edge (edge), the outline of a curved face (face), or every line of a body." },
);

export type Parsed<P> = P extends { parse(input: unknown, env: never, path: string): infer R } ? (R extends { ok: true; value: infer V } ? V : never) : never;
export type AnchorInput = Parsed<typeof anchorParam>;
export type PlaceInput = Parsed<typeof placeParam>;
export type LineInput = Parsed<typeof lineParam>;

export const missingField = (path: string, field: string) => failParams([{ path: `${path}.${field}`, message: `"${path}" needs the field "${field}".`, code: "required" }]);

export const refOf = (at: { body: string; path?: string[] }) => ({ body: at.body, ...(at.path && at.path.length > 0 ? { path: at.path } : {}) });

export function toAnchor(p: AnchorInput, path: string): DrawingAnchor {
  if (p.kind === "extent") {
    if (!p.axis) return missingField(path, "axis");
    if (!p.end) return missingField(path, "end");
    return { kind: "extent", ...(p.bodies ? { bodies: p.bodies.map(refOf) } : {}), axis: p.axis, end: p.end };
  }
  if (!p.at) return missingField(path, "at");
  const at = refOf(p.at);
  if (p.kind === "edge") return p.edge ? { kind: "edge", at, edge: p.edge } : missingField(path, "edge");
  if (p.kind === "vertex") return p.vertex ? { kind: "vertex", at, vertex: p.vertex } : missingField(path, "vertex");
  return p.face ? { kind: "face", at, face: p.face, ...(p.side ? { side: p.side } : {}) } : missingField(path, "face");
}

export function toPlace(p: PlaceInput, path: string): DrawingDimensionPlace {
  if (p.kind === "leader") return p.to ? { kind: "leader", to: p.to } : missingField(path, "to");
  if (p.kind === "arc") return p.radius === undefined ? missingField(path, "radius") : { kind: "arc", radius: p.radius, sector: p.sector ?? 0 };
  if (!p.side) return missingField(path, "side");
  if (p.kind === "row") return { kind: "row", side: p.side, row: p.row ?? 0 };
  return p.offset === undefined ? missingField(path, "offset") : { kind: "line", side: p.side, offset: p.offset };
}

export function toLine(p: LineInput, path: string): DrawingLines {
  const at = refOf(p.at);
  if (p.kind === "body") return { kind: "body", at };
  if (p.kind === "edge") return p.edge ? { kind: "edge", at, edge: p.edge } : missingField(path, "edge");
  return p.face ? { kind: "outline", at, face: p.face } : missingField(path, "face");
}

export const toEdgeLines = (list: readonly LineInput[], path: string): DrawingEdgeLine[] =>
  list.map((p, i) => {
    const line = toLine(p, `${path}.${i}`);
    return line.kind === "edge" ? line : failParams([{ path: `${path}.${i}.kind`, message: "Only edges can be listed here.", code: "kind" }]);
  });

// ------------------------------------------------------------------------------------------------ references

/** A reference given without a path gets the one of the place it means, so that it stays with that place (document/drawing-places.ts). */
export function withPaths(anchor: DrawingAnchor, doc: HalfCubeDocument, drawing: Drawing, sheet: DrawingSheet): DrawingAnchor {
  const entries = shownEntries(doc, targetOfSheet(drawing, sheet), { endedBodies: [], steps: [] }, leftOutRefs(sheet));
  return anchorWithRefs(anchor, (ref) => placedRef(ref, entries));
}

/** The same for the lines of a view; they may name a body that is left out. */
export function linesWithPaths<L extends DrawingLines>(lines: readonly L[], doc: HalfCubeDocument, drawing: Drawing, sheet: DrawingSheet): L[] {
  const target = targetOfSheet(drawing, sheet);
  const places = target.kind === "component" ? bodyPlaces(doc, target.component).map((e) => ({ body: e.body.id, path: e.path })) : [];
  return lines.map((l) => ({ ...l, at: placedRef(l.at, places) }));
}

/** Refuses a view that takes no dimensions. */
export function needsDimensionView(sheet: DrawingSheet, view: string): void {
  if (!takesDimensions(check(findView(sheet, view)), sheet.views)) answer({ reason: "no_dimensions_here", view });
}

// ------------------------------------------------------------------------------------------------ measuring

/** How a view looks at the model, for measuring. */
export function looksOf(sheet: DrawingSheet, id: string): MeasuredView {
  const view = check(findView(sheet, id));
  return (takesDimensions(view, sheet.views) ? basisOfView(view, sheet.views) : null) ?? "pictorial";
}

/**
 * A view of the document as it looks now, without the things of the sheet that have nothing to do with it: a dimension that fails must not stand in the way.
 * `dimensions`: those that are to be measured on it.
 */
export async function picturedView(service: DrawingService, drawing: Drawing, sheet: DrawingSheet, view: DrawingView, dimensions: DrawingDimension[] = []): Promise<{ frame: ViewFrame; scene: SheetScene; input: SheetInput }> {
  const { balloons: _balloons, callouts: _callouts, centres: _centres, shapes: _shapes, pictures: _pictures, symbols: _symbols, holeTables: _holeTables, revisionMarks: _revisionMarks, sketches: _sketches, ...rest } = sheet;
  const only: DrawingSheet = { ...rest, views: sheet.views.filter((v) => isPlainView(v) || v.id === view.id || v.id === view.from), dimensions };
  try {
    const { input, pages } = await service.sheetAhead(drawing, only);
    const frame = frameOf(input, pages[0]!, view.id);
    return frame ? { frame, scene: pages[0]!, input } : answer({ reason: "nothing_to_draw" });
  } catch (error) {
    return unavailable(error);
  }
}

/** A whole sheet as it looks now, with everything that stands on it. */
export async function sheetNow(service: DrawingService, drawing: Drawing, sheet: DrawingSheet): Promise<{ input: SheetInput; scene: SheetScene }> {
  try {
    const { input, pages } = await service.sheetAhead(drawing, sheet);
    return { input, scene: pages[0]! };
  } catch (error) {
    return unavailable(error);
  }
}

/** References with what the engine says to them now; refuses one that is not there and says which (`at`). */
export async function measuredRefs(service: DrawingService, drawing: Drawing, sheet: DrawingSheet, anchors: readonly DrawingAnchor[]): Promise<Ref[]> {
  let results: Awaited<ReturnType<DrawingService["measureAnchors"]>>["results"];
  try {
    ({ results } = await service.measureAnchors(await service.targetOf(drawing, sheet), anchors, leftOutRefs(sheet)));
  } catch (error) {
    return unavailable(error);
  }
  return anchors.map((anchor, i) => {
    const result = results[i]!;
    if (result.state === "ok") return { anchor, shape: result.shape };
    return fail("refused", "One of the references is not there.", { reason: "drawing", drawing: result.state === "notBuilt" ? "notBuilt" : "lost", at: i });
  });
}

// ------------------------------------------------------------------------------------------------ the two parts of a section with a bend

export const isBent = (view: DrawingView): boolean => view.cut?.bend !== undefined;

/** What a dimension keeps of the part it belongs to (DrawingDimension.arm). */
export const armField = (arm: Arm | undefined): Pick<DrawingDimension, "arm"> => (arm === "second" ? { arm } : {});

/**
 * The parts of a view a new dimension may belong to, in the order they are tried: of a section with a bend the named one or both, of every other view itself alone.
 * `looks`: how the view looks at the model there.
 */
export async function partsOfView(service: DrawingService, drawing: Drawing, sheet: DrawingSheet, id: string, given?: Arm): Promise<{ arm: Arm; looks: MeasuredView }[]> {
  const view = check(findView(sheet, id));
  if (!isBent(view)) return given === "second" ? failParams([{ path: "arm", message: "The view is no section with a bend.", code: "arm" }]) : [{ arm: "first", looks: looksOf(sheet, id) }];
  const { frame, input } = await picturedView(service, drawing, sheet, view);
  return (given ? [given] : (["first", "second"] as const)).map((arm) => ({ arm, looks: frameFor(frame, armField(arm), input.answers).basis }));
}

/** A clicked place of the picture as the part it lies in sees it. */
export async function placeInPart(service: DrawingService, drawing: Drawing, sheet: DrawingSheet, id: string, at: ViewPoint): Promise<{ arm: Arm; looks: MeasuredView; at: ViewPoint }> {
  const view = check(findView(sheet, id));
  if (!isBent(view)) return { arm: "first", looks: looksOf(sheet, id), at };
  const { frame, input } = await picturedView(service, drawing, sheet, view), join = input.answers.bends?.get(id);
  if (!join || armAt(join, at) === "first") return { arm: "first", looks: frame.basis, at };
  return { arm: "second", looks: join.second, at: join.axis === "x" ? { u: at.u - join.move, v: at.v } : { u: at.u, v: at.v - join.move } };
}

/**
 * The first of several drafts of the same new dimensions, one for each part of the view, that can be measured in full, with its readings. With none the refusal of one that
 * would reach over the bend counts first, then that of the first draft.
 */
export async function measuredIn<T>(service: DrawingService, drawing: Drawing, sheet: DrawingSheet, drafts: readonly T[], dimensionsOf: (draft: T) => readonly DrawingDimension[]): Promise<{ draft: T; readings: MeasuredReading[] }> {
  const all: { draft: T; readings: MeasuredReading[] }[] = [];
  for (const draft of drafts) {
    const readings = await readingsOf(service, drawing, sheet, dimensionsOf(draft));
    all.push({ draft, readings });
    if (readings.every((r) => r.state === "ok" || r.state === "changed")) return all.at(-1)!;
  }
  return all.some(({ readings }) => readings.some((r) => r.overBend)) ? refuse("overBend") : all[0]!;
}

/** The same chamfer dimension, speaking for the other chamfers of the step that are the same size as well; for its own alone where there are none for sure. */
export function withAlike(service: DrawingService, d: DrawingDimension): DrawingDimension {
  const { a } = d, faces = a.kind === "face" ? service.alikeChamfers(a.at.body, a.face) : [];
  return withField(d, "more", a.kind === "face" && faces.length ? faces.map((face) => ({ ...a, face })) : undefined);
}

/** With what the text of a diameter says about its hole now. */
export interface MeasuredReading extends DimensionReading {
  /** As it is accepted (DrawingDimension.wasHole). Absent: it is no diameter, or nobody can tell. */
  readonly hole?: DrawingHoleNumbers;
  /** The hole is no longer the accepted one. */
  readonly holeChanged?: true;
}

/** The readings of dimensions that are measured on the lines of their view, or that a section or a broken-out place may not show. */
async function readPictured(service: DrawingService, drawing: Drawing, sheet: DrawingSheet, dimensions: readonly DrawingDimension[]): Promise<Map<DrawingDimension, MeasuredReading>> {
  const out = new Map<DrawingDimension, MeasuredReading>();
  for (const id of new Set(dimensions.map((d) => d.view))) {
    const own = dimensions.filter((d) => d.view === id).map((d, i) => ({ d, draft: { ...d, id: `draft${i}` } }));
    const { frame, input } = await picturedView(service, drawing, sheet, check(findView(sheet, id)), own.map(({ draft }) => draft));
    for (const { d, draft } of own) out.set(d, readOnSheet(input, draft, frameFor(frame, draft, input.answers)));
  }
  return out;
}

/** What the engine says to the anchors of dimensions now, asked in one go; one reading per dimension, in their order. */
export async function readingsOf(service: DrawingService, drawing: Drawing, sheet: DrawingSheet, all: readonly DrawingDimension[]): Promise<MeasuredReading[]> {
  const onLines = all.filter((d) => {
    const view = check(findView(sheet, d.view));
    return d.kind === "chamfer" || isBent(view) || (!view.off && isCutOpen(sheet, d.view));
  });
  const pictured = await readPictured(service, drawing, sheet, onLines);
  const dimensions = all.filter((d) => !pictured.has(d));
  const others = dimensions.length ? await readPlaces(service, drawing, sheet, dimensions) : [];
  return withHoles(service, drawing, sheet, all, all.map((d) => pictured.get(d) ?? others[dimensions.indexOf(d)]!));
}

async function readPlaces(service: DrawingService, drawing: Drawing, sheet: DrawingSheet, dimensions: readonly DrawingDimension[]): Promise<MeasuredReading[]> {
  const looks = dimensions.map((d) => looksOf(sheet, d.view)), format = service.formatNow();
  let measured: Awaited<ReturnType<DrawingService["measureAnchors"]>>;
  try {
    measured = await service.measureAnchors(await service.targetOf(drawing, sheet), dimensions.flatMap(anchorsOfDimension), leftOutRefs(sheet));
  } catch (error) {
    return unavailable(error);
  }
  let at = 0;
  return dimensions.map((dimension, i): MeasuredReading => {
    const [a, ...rest] = measured.results.slice(at, (at += anchorsOfDimension(dimension).length));
    const answers: AnchorAnswers = { a: a!, ...(dimension.b ? { b: rest.shift()! } : {}), ...(dimension.more ? { more: rest } : {}) };
    return readDimension(dimension, looks[i]!, measured.entries, answers, format);
  });
}

/** The readings of the diameters among them with their holes, the way the finished sheet reads them. */
async function withHoles(service: DrawingService, drawing: Drawing, sheet: DrawingSheet, dimensions: readonly DrawingDimension[], readings: readonly MeasuredReading[]): Promise<MeasuredReading[]> {
  const known = readings.map((r, i) => dimensions[i]!.kind === "diameter" && (r.state === "ok" || r.state === "changed"));
  if (!known.includes(true)) return [...readings];
  let source: Awaited<ReturnType<DrawingService["measureHoles"]>>;
  try {
    source = await service.measureHoles(await service.targetOf(drawing, sheet), leftOutRefs(sheet));
  } catch (error) {
    return unavailable(error);
  }
  return readings.map((reading, i) => {
    if (!known[i]) return reading;
    const { numbers, changed } = readHoleOf(dimensions[i]!, reading.value, source);
    return { ...reading, ...(numbers ? { hole: numbers } : {}), ...(changed ? { state: "changed", holeChanged: true } : {}) };
  });
}

const CHAMFER_REFUSED = { notInView: "chamferNotInView", notSquare: "chamferNotSquare", notAlike: "chamferNotAlike" } as const;

/** The value of a dimension that can be measured; refuses one that is lost, not built or has no size between these places. */
export function valueOf(reading: DimensionReading): number {
  if (reading.state === "ok" || reading.state === "changed") return roundNoise(reading.value);
  if (reading.overBend) return refuse("overBend");
  if (reading.notShown !== undefined) return refuse("symbolNoLine");
  if (reading.refusal) return refuse(CHAMFER_REFUSED[reading.refusal]);
  if (reading.state === "unknown") return fail("refused", "A body of the dimension was not built, so it cannot be measured.", { reason: "drawing", drawing: "notBuilt" });
  return fail("refused", "The dimension cannot be measured: a reference is gone, or there is no size between these places.", { reason: "drawing", drawing: reading.state === "lost" ? "lost" : "noSize" });
}

/**
 * The automatic dimensions of the sheet made again; the same sheet when nothing is different but the numbers of the new ones. `before`: the sheet and projection
 * they were laid out for, when the user's deletions have to hold (another paper, scale or projection).
 */
export function renewed(service: DrawingService, store: DocumentStore, drawing: Drawing, sheet: DrawingSheet, measured: MeasuredTarget, before?: NewSheetOptions["before"]): DrawingSheet {
  const input: NewSheetOptions = { ...sheetInput(service, store.getSnapshot(), drawing, measured), before, newId: () => store.newId("z") };
  const next = renewSheet(sheet, input);
  const content = (s: DrawingSheet) => s.dimensions.map(({ id: _id, ...d }) => JSON.stringify(d)).sort();
  return JSON.stringify(content(next)) === JSON.stringify(content(sheet)) ? sheet : next;
}

export function sheetInput(service: DrawingService, doc: HalfCubeDocument, { way, revisions }: Pick<Drawing, "way" | "revisions">, measured: MeasuredTarget): Omit<NewSheetOptions, "newId"> {
  const words = service.words(doc.settings);
  return {
    way,
    bodies: measured.entries,
    low: measured.low,
    high: measured.high,
    ...(measured.facts ? { facts: measured.facts } : {}),
    number: words.number,
    words,
    projection: projectionOf(doc.settings),
    revisions,
    format: service.format(doc),
    holes: { bodies: measured.entries, facts: measured.facts, timeline: doc.timeline, threads: measured.threads ?? [], words },
  };
}

/** What a sheet shows measured, or null while the model or the engine cannot say or nothing of it is left. */
export async function measureIfPossible(service: DrawingService, drawing: Drawing, sheet: DrawingSheet): Promise<MeasuredTarget | null> {
  try {
    const measured = await service.measureTarget(await service.targetOf(drawing, sheet), leftOutRefs(sheet));
    return measured.entries.length > 0 ? measured : null;
  } catch (error) {
    if (!(error instanceof DrawingUnavailable)) throw error;
    return null;
  }
}

/** A field that is only written while it says something. */
export function withField<T extends object, K extends keyof T>(thing: T, key: K, value: T[K] | undefined): T {
  if (value !== undefined) return { ...thing, [key]: value };
  const rest = { ...thing };
  delete rest[key];
  return rest;
}

/** Why a picture that was taken over cannot come into the project, or null: the file would become too large. */
export function pictureLimit(ctx: CommandContext, picture: SurfacePicture): ReturnType<typeof projectSizeLimit> {
  if (!ctx.model.meshes) return null;
  const files = ctx.model.meshes.bytesIn(ctx.store.getSnapshot());
  files.set(picture.checksum, picture.bytes);
  return projectSizeLimit(files, ctx.model.pictures?.list().map((p) => p.bytes.byteLength));
}

/** The title block of a new drawing: what the settings say, and over it what the template does. */
export function newDrawingTitle({ defaults, logo }: { defaults: DrawingDefaults; logo: SurfacePicture | undefined }): DrawingTitle {
  const title = newTitle(defaults, logo);
  return defaults.template ? templateTitle(title, defaults.template) : title;
}

/**
 * What the user's settings give a new drawing, with the own logo taken over like a picture of a surface. Without settings, or where one of them cannot be read,
 * the drawing is made all the same.
 */
export async function ownTitle(ctx: CommandContext): Promise<{ defaults: DrawingDefaults; logo: SurfacePicture | undefined; release: () => void } | null> {
  let defaults: DrawingDefaults;
  try {
    const read = ctx.model.drawingDefaults;
    if (!read) return null;
    defaults = await read();
  } catch {
    return null;
  }
  const pictures = ctx.model.surfacePictures;
  const taken = defaults.logo && pictures ? await pictures.take(defaults.logo) : undefined;
  if (!taken?.ok) return { defaults, logo: undefined, release: () => undefined };
  const { picture, release } = taken;
  const tooLarge = picture.bytes > MAX_DRAWING_LOGO_BYTES || Math.max(picture.width, picture.height) > MAX_DRAWING_LOGO_PIXELS;
  const fits = !tooLarge && !pictureLimit(ctx, picture);
  return { defaults, logo: fits ? picture : undefined, release };
}

