// One view of a sheet, whatever its kind, as everything that draws on it or picks something in it needs it: how it looks at the model, its lines as they are drawn (cut
// off at the circle of a detail, with the middle of a shortened view left out) and where a place of the model lies on the paper. Pure functions.
import { isPlainView } from "../document/drawings.ts";
import { placedBrokenOuts, type PlacedBrokenOut } from "./broken-out.ts";
import { clipCurve } from "./clip.ts";
import type { DrawingCircle, DrawingCut, DrawingScale, DrawingView, DrawingViewPoint } from "../document/types.ts";
import type { DrawingBox, DrawingSpot } from "../engine/generated/protocol.ts";
import type { FlatCurve, SectionLines, ViewLines } from "./curves.ts";
import { detailBox, detailLines, detailRegion } from "./detail.ts";
import { paperView, type PaperView } from "./dimension.ts";
import { drawnIn } from "./lines.ts";
import { factorOf } from "./paper.ts";
import { PdfError } from "./pdf/syntax.ts";
import { seenOnly } from "./half.ts";
import { followCircle, followCut, type HoldState } from "./section.ts";
import { breakOf, isLeftOut, piecesOf, shortenCurve, shortenLines, shortenedAt, shortenedBox, shortenedPapers, type Break } from "./shorten.ts";
import type { SheetAnswers, SheetInput, SheetScene, ShownBody } from "./types.ts";
import { basisOfView, motherOf } from "./view-basis.ts";
import type { DimensionEnd, MeasuredGeometry, ViewBasis } from "./viewspace.ts";

/** What a view shows, before it has a place on the paper. */
export interface Picture {
  readonly view: DrawingView;
  readonly basis: ViewBasis;
  readonly scale: DrawingScale;
  readonly factor: number;
  /** All lines, nothing cut off: of a detail those of the view it is taken from. Undefined while they are calculated. */
  readonly whole: ViewLines | SectionLines | undefined;
  /** The lines as they are drawn, to be placed with `papers.lines`. */
  readonly lines: ViewLines | undefined;
  /** The outline of the whole view, of a detail the square around its circle. */
  readonly box: DrawingBox;
  /** The outline of what is drawn: that of a shortened view is smaller. */
  readonly drawn: DrawingBox;
  readonly broken: Break | null;
  /** The cutting line of a section where it lies now, in the coordinates of the view it is taken from. */
  readonly cut?: DrawingCut;
  /** The same for the circle of a detail. */
  readonly circle?: DrawingCircle;
  /** Its broken-out places where they lie now, in the order of its list. */
  readonly brokenOuts?: readonly PlacedBrokenOut[];
  /** Of the references that line or circle hangs on, or the face the view looks at. */
  readonly holds: readonly HoldState[];
  /** Where the picture is cut open: all of a section, the outlines of the broken-out places of another view that are opened. A detail is as the view it is taken from. */
  readonly opened?: "all" | readonly (readonly DrawingViewPoint[])[];
}

/** A view with its place on the sheet. */
export interface ViewFrame extends Picture {
  /** `lines`: for the lines as they are drawn. `model`: for places of the model, such as the ends of a dimension. The same unless the view is shortened. */
  readonly papers: { readonly lines: PaperView; readonly model: PaperView };
}

/**
 * The outline of the plain views of a kind: around all of them that have lines, so that two of the same kind have the same place and scale on the sheet. An exploded one
 * shows the parts somewhere else and has its own.
 */
export function boxOfKind(kind: DrawingView["kind"], views: readonly DrawingView[], answers: Pick<SheetAnswers, "views">): DrawingBox | undefined {
  let all: DrawingBox | undefined;
  for (const view of views) {
    const box = view.kind === kind && !view.explode ? answers.views.get(view.id)?.box : undefined;
    if (!box) continue;
    all = all ? { minU: Math.min(all.minU, box.minU), minV: Math.min(all.minV, box.minV), maxU: Math.max(all.maxU, box.maxU), maxV: Math.max(all.maxV, box.maxV) } : box;
  }
  return all;
}

/** The cut and shortened lines of a view, kept with the lines they were made of: the sheet is built again on every movement of the mouse. */
const made = new WeakMap<ViewLines, Map<string, ViewLines>>();
const MOST_MADE = 12;

function kept(of: ViewLines, key: string, make: () => ViewLines): ViewLines {
  const own = made.get(of) ?? new Map<string, ViewLines>();
  made.set(of, own);
  const known = own.get(key);
  if (known) return known;
  const lines = make();
  if (own.size >= MOST_MADE) own.clear();
  own.set(key, lines);
  return lines;
}

/** What of the answers a picture is made from. */
export type PictureAnswers = Pick<SheetAnswers, "views" | "holds" | "ownDetails" | "extent" | "facings">;

/** The outline of a plain view, of all of its kind together (boxOfKind); undefined while there are no lines. */
export const boxOfPlain = (view: Pick<DrawingView, "id" | "kind" | "explode">, views: readonly DrawingView[], answers: Pick<SheetAnswers, "views">): DrawingBox | undefined =>
  view.explode ? answers.views.get(view.id)?.box : boxOfKind(view.kind, views, answers);

/** Where a view with these lines is cut open. */
function openedIn(view: DrawingView, whole: ViewLines | undefined, answers: PictureAnswers): Pick<Picture, "opened"> {
  if (view.kind === "section") return { opened: "all" };
  if (!isPlainView(view) || !view.brokenOut?.length) return {};
  // The lines of before a new place was opened know nothing of it.
  if (!whole || !("areas" in whole)) return { opened: [] };
  const opened = placedBrokenOuts(view.brokenOut, view.kind, answers.holds?.get(view.id) ?? [], answers.extent).flatMap((p) => (p.issue ? [] : [p.brokenOut.outline]));
  return { opened };
}

/**
 * The picture of a view at the scale of the sheet. `boxFor`: the outline to go by while there are no lines. Null: a section or a detail without the view it is taken
 * from.
 */
export function pictureOf(view: DrawingView, views: readonly DrawingView[], answers: PictureAnswers, scale: DrawingScale, boxFor: (basis: ViewBasis) => DrawingBox): Picture | null {
  const basis = basisOfView(view, views);
  if (!basis) return null;
  const mother = motherOf(view, views);
  const held = answers.holds?.get(view.id) ?? [];
  if (view.kind === "detail") {
    if (!mother || !view.circle) return null;
    const { circle, state } = followCircle(view.circle, basis, held[0]);
    const own = view.scale ?? scale;
    const whole = answers.views.get(answers.ownDetails?.has(view.id) ? view.id : mother.id);
    const box = detailBox(circle);
    const lines = whole && kept(whole, `o ${circle.u} ${circle.v} ${circle.radius}`, () => detailLines(whole, circle));
    return { view, basis, scale: own, factor: factorOf(own), whole, lines, box, drawn: box, broken: null, circle, holds: [state], ...openedIn(mother, whole, answers) };
  }
  // Only a pictorial and an auxiliary view have a scale of their own here.
  const own = view.scale ?? scale, factor = factorOf(own);
  const whole = answers.views.get(view.id);
  const plain = isPlainView(view);
  const box = (plain ? boxOfPlain(view, views, answers) : whole?.box) ?? boxFor(basis);
  const broken = view.shorten ? breakOf(view.shorten, box, factor) : null;
  // Neither half of a half section shows hidden edges.
  const shown = whole && view.cut?.half ? kept(whole, "seen", () => seenOnly(whole)) : whole;
  const lines = shown && broken ? kept(shown, `- ${broken.axis} ${JSON.stringify(piecesOf(broken))}`, () => shortenLines(shown, box, broken)) : shown;
  const followed = view.cut && mother ? followCut(view.cut, basisOfView(mother, views) ?? basis, held) : null;
  const facing = view.facing && answers.facings?.get(view.id);
  return {
    view,
    basis,
    scale: own,
    factor,
    whole,
    lines,
    box,
    drawn: broken ? shortenedBox(broken, box) : box,
    broken,
    ...(followed ? { cut: followed.cut } : {}),
    ...(plain && view.brokenOut ? { brokenOuts: placedBrokenOuts(view.brokenOut, view.kind, held, answers.extent) } : {}),
    holds: followed?.states ?? (facing ? [facing.state] : []),
    ...openedIn(view, whole, answers),
  };
}

/** The picture with its upper left corner at a place of the paper. */
export function frameAt(picture: Picture, x: number, y: number): ViewFrame {
  if (picture.broken) return { ...picture, papers: shortenedPapers(picture.broken, picture.box, x, y, picture.factor) };
  const paper = paperView(picture.box, x, y, picture.factor);
  return { ...picture, papers: { lines: paper, model: paper } };
}

/** A view as it lies on a finished sheet, for picking in it and drawing over it; null while it has no lines or is not on the sheet. */
export function frameOf(input: Pick<SheetInput, "sheet" | "answers">, scene: Pick<SheetScene, "views" | "scale">, id: string): ViewFrame | null {
  const view = input.sheet.views.find((v) => v.id === id);
  const place = scene.views.get(id);
  if (!view || !place) return null;
  const picture = pictureOf(view, input.sheet.views, input.answers, scene.scale, () => ({ minU: 0, minV: 0, maxU: 0, maxV: 0 }));
  return picture?.whole?.box ? frameAt(picture, place.x, place.y) : null;
}

/** What is drawn of a curve of the whole view (`whole`), such as the line of a thread: cut off at the circle of a detail, without what a shortened view leaves out. */
export function drawnCurve({ circle, broken }: Pick<Picture, "circle" | "broken">, curve: FlatCurve): FlatCurve[] {
  try {
    return circle ? clipCurve(curve, detailRegion(circle)) : broken ? shortenCurve(curve, broken) : [curve];
  } catch (error) {
    if (error instanceof PdfError) return [];
    throw error;
  }
}

/** Visible places of bodies in the coordinates of the lines as they are drawn (`papers.lines`): in a shortened view what lies behind the break moves up to it. */
export function spotsInPicture(picture: Picture, spots: ReadonlyMap<number, DrawingSpot> | undefined): ReadonlyMap<number, DrawingSpot> | undefined {
  const { broken } = picture;
  if (!broken || !spots) return spots;
  return new Map([...spots].map(([entry, s]) => [entry, s.state !== "seen" ? s : broken.axis === "x" ? { ...s, u: shortenedAt(broken, s.u) } : { ...s, v: shortenedAt(broken, s.v) }]));
}

type LinearGeometry = Extract<MeasuredGeometry, { kind: "linear" }>;

/**
 * What a dimension in a detail is drawn from: the features it goes to reach far beyond the circle, but its extension lines start where the picture ends. The measured
 * places themselves stay.
 */
export function withinPicture(picture: Picture, geometry: LinearGeometry): LinearGeometry {
  if (!picture.circle) return geometry;
  const { box } = picture;
  const upright = Math.abs(geometry.direction.u) < 1e-6;
  const [low, high] = upright ? [box.minU, box.maxU] : [box.minV, box.maxV];
  const inside = (n: number): number => Math.min(high, Math.max(low, n));
  const end = (e: DimensionEnd): DimensionEnd => (e.span ? { ...e, span: [inside(e.span[0]), inside(e.span[1])] } : e);
  return { ...geometry, a: end(geometry.a), b: end(geometry.b) };
}

const EDGE = 1e-3;

/** Whether the piece a shortened view leaves out holds a whole line the view would draw, a dashed one too: a hole or an edge the sheet then does not show. */
export function breakHides(picture: Picture, bodies: readonly ShownBody[]): boolean {
  const { broken, whole } = picture;
  if (!broken || !whole) return false;
  const drawn = drawnIn(picture.view, bodies);
  // A line that begins in one gap and ends in another is seen between them.
  const gapAt = (n: number): number => (isLeftOut(broken, n - EDGE) && isLeftOut(broken, n + EDGE) ? piecesOf(broken).findIndex((piece) => piece.low > n) : -1);
  const inside = (n: number): boolean => gapAt(n) >= 0;
  return whole.lines.some((line) => {
    if (!drawn(line)) return false;
    const { curve } = line;
    if (curve.kind === "circle" || curve.kind === "ellipse") return inside(curve.center[broken.axis]);
    if (!("start" in curve)) return false;
    const gap = gapAt(curve.start[broken.axis]);
    return gap >= 0 && gap === gapAt(curve.end[broken.axis]);
  });
}

/** Whether a view is taken from another one of its sheet. */
export const isDerived = (view: DrawingView): boolean => !isPlainView(view);
