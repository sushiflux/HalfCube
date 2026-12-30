// Notes with a line to a place of a view (DrawingCallout): where on an edge, an outline or a cut the line ends, and how the note is drawn. The end always lies on a
// line of the view, at a share of its length, so it goes along when the part changes. Also the few helpers about the curves of a finished view that the numbers of the
// parts use as well. Pure functions; all places in mm of paper, y down.
import type { DrawingBodyRef, DrawingCallout, DrawingView } from "../document/types.ts";
import type { DrawingCalloutSpot } from "../engine/generated/protocol.ts";
import type { FlatCurve, FlatPoint, LineClass, ViewLine, ViewLines } from "./curves.ts";
import { arrowPoints, drawLeader, paperView, type PaperView } from "./dimension.ts";
import { paperCurve } from "./lines.ts";
import { fill, lineCurve, stroke, text } from "./marks.ts";
import { TEXT_HEIGHT, factorOf } from "./paper.ts";
import { bezierPieces } from "./pdf/spline.ts";
import { entryOf } from "./requests.ts";
import { wrapText } from "./text.ts";
import type { MeasureText, SceneBox, SceneMark, SceneOwner, SheetScene, ShownBody } from "./types.ts";

const TURN = 2 * Math.PI;
/** How far the straight pieces may lie from the curve, in mm of paper. */
const FLAT_MM = 0.02;
const MOST_PIECES = 720;
const BEZIER_PIECES = 24;

/** How many straight pieces keep within FLAT_MM of an arc of `sweep` radians with the radius `r`. */
function piecesFor(r: number, sweep: number): number {
  const most = 2 * Math.acos(Math.max(0, 1 - FLAT_MM / Math.max(r, FLAT_MM)));
  return Math.min(MOST_PIECES, Math.max(4, Math.ceil(Math.abs(sweep) / most)));
}

const positive = (angle: number): number => ((angle % TURN) + TURN) % TURN;

/** Points along a curve of a sheet, in the order it runs, near enough to measure distances and lengths on. A point has none. */
export function curvePoints(curve: FlatCurve): FlatPoint[] {
  const sample = (at: (t: number) => FlatPoint, pieces: number): FlatPoint[] => Array.from({ length: pieces + 1 }, (_, i) => at(i / pieces));
  switch (curve.kind) {
    case "point":
      return [];
    case "line":
      return [curve.start, curve.end];
    case "circle": {
      const { center: c, radius: r } = curve;
      return sample((f) => ({ x: c.x + r * Math.cos(f * TURN), y: c.y - r * Math.sin(f * TURN) }), piecesFor(r, TURN));
    }
    case "arc": {
      const { center: c, radius: r, start, end } = curve;
      const angle = (p: FlatPoint) => Math.atan2(c.y - p.y, p.x - c.x);
      const from = angle(start);
      // Counter-clockwise for the eye unless the curve says otherwise.
      const sweep = curve.clockwise ? -(positive(from - angle(end)) || TURN) : positive(angle(end) - from) || TURN;
      return sample((f) => ({ x: c.x + r * Math.cos(from + sweep * f), y: c.y - r * Math.sin(from + sweep * f) }), piecesFor(r, sweep));
    }
    case "ellipse":
    case "ellipseArc": {
      const { center: c, major: m, longRadius: a, shortRadius: b } = curve;
      // In the coordinates of paper (y down) a growing parameter turns clockwise for the eye.
      const at = (t: number): FlatPoint => ({ x: c.x + a * m.x * Math.cos(t) - b * m.y * Math.sin(t), y: c.y + a * m.y * Math.cos(t) + b * m.x * Math.sin(t) });
      const parameter = (p: FlatPoint): number => Math.atan2(((p.x - c.x) * -m.y + (p.y - c.y) * m.x) / b, ((p.x - c.x) * m.x + (p.y - c.y) * m.y) / a);
      let from = 0, sweep = TURN;
      if (curve.kind === "ellipseArc") {
        from = parameter(curve.start);
        const to = parameter(curve.end);
        sweep = curve.clockwise ? positive(to - from) || TURN : -(positive(from - to) || TURN);
      }
      return sample((f) => at(from + sweep * f), piecesFor(a, sweep));
    }
    case "spline": {
      // The same pieces the PDF is written from, so the points lie on the curve that is drawn.
      const out: FlatPoint[] = [];
      for (const piece of bezierPieces(curve)) {
        for (let i = out.length ? 1 : 0; i <= BEZIER_PIECES; i++) {
          const t = i / BEZIER_PIECES;
          const poles = piece.map((p) => [p[0], p[1], p[2]]);
          for (let r = poles.length - 1; r > 0; r--) for (let k = 0; k < r; k++) for (let j = 0; j < 3; j++) poles[k]![j] = poles[k]![j]! * (1 - t) + poles[k + 1]![j]! * t;
          const [x, y, w] = poles[0]!;
          out.push({ x: x! / w!, y: y! / w! });
        }
      }
      return out;
    }
  }
}

/** A view as it lies on a finished sheet, from the scene and its lines; null while either does not know it. */
export function viewOnPaper(scene: Pick<SheetScene, "views" | "scale">, view: string, lines: ViewLines | undefined): PaperView | null {
  const box = scene.views.get(view);
  return box && lines?.box ? paperView(lines.box, box.x, box.y, factorOf(scene.scale)) : null;
}

// ------------------------------------------------------------------------------------------------ the place on a line

const matches = (spot: DrawingCalloutSpot, entry: number, line: ViewLine): boolean => {
  if (line.entry !== entry) return false;
  if (spot.kind === "edge") return (line.class === "sharp" || line.class === "smooth") && line.name === spot.edge;
  return line.class === (spot.kind === "outline" ? "outline" : "cut") && line.name === spot.face;
};

const length = (points: readonly FlatPoint[]): number => points.slice(1).reduce((n, p, i) => n + Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y), 0);

const before = (a: FlatPoint, b: FlatPoint): boolean => a.x < b.x - 1e-6 || (Math.abs(a.x - b.x) <= 1e-6 && a.y < b.y);

/**
 * The pieces of the line a note points at, as they lie on the sheet: the seen ones, or the hidden ones when the view shows them and there is no seen one. Each piece runs
 * from its left (or upper) end and they stand from left to right, so that a share means the same place however the engine listed them. Empty: the line is not there.
 */
export function calloutPieces(spot: DrawingCalloutSpot, view: DrawingView, lines: ViewLines, paper: PaperView, bodies: readonly ShownBody[]): FlatPoint[][] {
  const entry = entryOf(spot.at, bodies);
  if (entry === undefined) return [];
  const found = lines.lines.filter((l) => matches(spot, entry, l));
  const seen = found.filter((l) => l.visible);
  return (seen.length ? seen : view.hidden ? found : [])
    .flatMap((l) => {
      const curve = paperCurve(paper, l.curve);
      if (!curve) return [];
      const points = curvePoints(curve);
      return [before(points.at(-1)!, points[0]!) ? points.reverse() : points];
    })
    .sort((a, b) => a[0]!.x - b[0]!.x || a[0]!.y - b[0]!.y || a.at(-1)!.x - b.at(-1)!.x || a.at(-1)!.y - b.at(-1)!.y);
}

/** The place at `share` of the whole length of the pieces, from 0 to 1. */
export function pointAt(pieces: readonly (readonly FlatPoint[])[], share: number): FlatPoint {
  let rest = Math.min(1, Math.max(0, share)) * pieces.reduce((n, p) => n + length(p), 0);
  for (const piece of pieces) {
    for (let i = 1; i < piece.length; i++) {
      const a = piece[i - 1]!, b = piece[i]!;
      const long = Math.hypot(b.x - a.x, b.y - a.y);
      if (rest <= long && long > 0) return { x: a.x + ((b.x - a.x) * rest) / long, y: a.y + ((b.y - a.y) * rest) / long };
      rest -= long;
    }
  }
  return pieces.at(-1)!.at(-1)!;
}

/** The share of the place on the pieces nearest to a point, for a click or a drag. */
export function shareAt(pieces: readonly (readonly FlatPoint[])[], point: FlatPoint): number {
  const total = pieces.reduce((n, p) => n + length(p), 0);
  let walked = 0, best = Infinity, share = 0;
  for (const piece of pieces) {
    for (let i = 1; i < piece.length; i++) {
      const a = piece[i - 1]!, b = piece[i]!;
      const dx = b.x - a.x, dy = b.y - a.y, long = Math.hypot(dx, dy);
      const t = Math.min(1, Math.max(0, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (long * long || 1)));
      const away = Math.hypot(a.x + dx * t - point.x, a.y + dy * t - point.y);
      if (away < best) [best, share] = [away, total > 0 ? (walked + t * long) / total : 0];
      walked += long;
    }
  }
  return Math.round(share * 10_000) / 10_000;
}

/** What a note is attached to for a line of a view: the body by its place in the shown list, the name and the class of the line. Null: the body is not shown, or the line is a break, which carries no note. */
export function calloutSpotOf(entry: number, name: string, lineClass: LineClass, bodies: readonly ShownBody[]): DrawingCalloutSpot | null {
  const body = bodies[entry];
  if (!body || lineClass === "break") return null;
  const at: DrawingBodyRef = { body: body.body, ...(body.path.length ? { path: [...body.path] } : {}) };
  if (lineClass === "outline") return { kind: "outline", at, face: name };
  if (lineClass === "cut") return { kind: "cut", at, face: name };
  return { kind: "edge", at, edge: name };
}

// ------------------------------------------------------------------------------------------------ the marks

/** pending: the lines of the view are not there yet; lost: what it points at is gone. */
export type CalloutState = "ok" | "lost" | "pending";

export interface CalloutView {
  readonly view: DrawingView;
  readonly lines: ViewLines | undefined;
  /** From viewOnPaper. */
  readonly paper: PaperView | null;
}

export interface CalloutDrawing {
  readonly marks: readonly SceneMark[];
  /** Where the words of each note lie, for clicking and dragging. */
  readonly boxes: ReadonlyMap<string, SceneBox>;
  readonly states: ReadonlyMap<string, CalloutState>;
  /** The point each line ends at. */
  readonly touches: ReadonlyMap<string, FlatPoint>;
}

/** Wider than this a note wraps into several lines, so that a long one does not run over the sheet. */
const NOTE_WIDTH = 80;
const NOTE_LINE = 5.5;

const owner = (id: string): SceneOwner => ({ kind: "note", id });

/** How far a stretch has to be moved to lie within another, a millimetre from its ends. */
function inward(from: number, size: number, within: number, width: number): number {
  return from < within + 1 ? within + 1 - from : Math.min(0, within + width - 1 - from - size);
}

/** The notes of a sheet. A lost one keeps its words on the screen only, where it stood beside its view. */
export function calloutMarks(input: {
  readonly callouts: readonly DrawingCallout[];
  /** By the id of the view; a view that is off the sheet is not in it, and its notes are not drawn. */
  readonly views: ReadonlyMap<string, CalloutView>;
  readonly bodies: readonly ShownBody[];
  /** The frame of the sheet: the words of a note stay inside it, wherever they were put. */
  readonly frame: SceneBox;
  readonly measure: MeasureText;
}): CalloutDrawing {
  const marks: SceneMark[] = [];
  const boxes = new Map<string, SceneBox>();
  const states = new Map<string, CalloutState>();
  const touches = new Map<string, FlatPoint>();
  for (const note of input.callouts) {
    const at = input.views.get(note.view);
    if (!at) continue;
    if (!at.lines || !at.paper) {
      states.set(note.id, "pending");
      continue;
    }
    const who = owner(note.id);
    // Twice the usual lines of a note fit; one of the longest text a note may have never loses a sign.
    const words = wrapText(input.measure, note.text, TEXT_HEIGHT, false, NOTE_WIDTH, 100).lines;
    const width = Math.max(...words.map((w) => input.measure(w, TEXT_HEIGHT, false)));
    const pieces = calloutPieces(note.spot, at.view, at.lines, at.paper, input.bodies);
    if (pieces.length === 0) {
      states.set(note.id, "lost");
      const middle = { x: at.paper.x + at.paper.width / 2, y: at.paper.y + at.paper.height / 2 };
      words.forEach((w, i) => marks.push({ ...text(who, w, middle.x + note.to.x, middle.y + note.to.y - (words.length - 1 - i) * NOTE_LINE), screenOnly: true }));
      const top = middle.y + note.to.y - (words.length - 1) * NOTE_LINE - TEXT_HEIGHT;
      boxes.set(note.id, { x: middle.x + note.to.x, y: top, width, height: (words.length - 1) * NOTE_LINE + TEXT_HEIGHT });
      continue;
    }
    states.set(note.id, "ok");
    const touch = pointAt(pieces, note.share);
    touches.set(note.id, touch);
    const above = (words.length - 1) * NOTE_LINE;
    let to = note.to;
    let drawn = drawLeader(touch, to, words.at(-1)!, width);
    // Twice, because words pushed past the elbow change to its other side.
    for (let pass = 0; pass < 2; pass++) {
      const b = drawn.textBox;
      const dx = inward(b.x, b.width, input.frame.x, input.frame.width);
      const dy = inward(b.y - above, b.height + above, input.frame.y, input.frame.height);
      if (dx === 0 && dy === 0) break;
      to = { x: to.x + dx, y: to.y + dy };
      drawn = drawLeader(touch, to, words.at(-1)!, width);
    }
    marks.push(stroke(who, drawn.lines.map(([p, q]) => lineCurve(p.x, p.y, q.x, q.y))));
    for (const arrow of drawn.arrows) marks.push(fill(who, arrowPoints(arrow)));
    words.forEach((w, i) => marks.push(text(who, w, drawn.text.at.x, drawn.text.at.y - (words.length - 1 - i) * NOTE_LINE, { anchor: drawn.text.anchor })));
    boxes.set(note.id, { x: drawn.textBox.x, y: drawn.textBox.y - above, width: drawn.textBox.width, height: drawn.textBox.height + above });
  }
  return { marks, boxes, states, touches };
}
