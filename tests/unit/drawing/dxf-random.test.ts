// Many random views, with lines drawn twice, overlapping pieces and ends that nearly meet: the DXF file has to be well formed, pass the check of the main process,
// hold every line that is asked for within 0.01 mm and nothing else, nothing of no length and nothing twice.
import { describe, expect, it, vi } from "vitest";
import type { FlatCurve, FlatPoint, LineClass, ViewLine } from "../../../app/src/drawing/curves.ts";
import { writeViewDxf } from "../../../app/src/drawing/dxf/write.ts";
import { away, line, onArc, readDxf, splineAt, sweepOf, walk, type Read } from "./dxf-reader.ts";
import { random } from "./generated-parts.ts";

vi.mock("electron", () => ({ ipcMain: { handle: vi.fn<() => void>(), on: vi.fn<() => void>() } }));
const { parseExportRequest } = await import("../../../desktop/src/files/export-ipc.ts");

const VIEWS = Number(process.env.HALFCUBE_DXF_VIEWS ?? 150);
const TOLERANCE = 0.0101;

interface Made {
  readonly line: ViewLine;
  /** The point at a share 0..1 of the true curve. */
  readonly at: (share: number) => FlatPoint;
}

function view(seed: number): Made[] {
  const next = random(seed);
  const whole = (from: number, to: number) => Math.round(from + next() * (to - from));
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
  // Few places and radii, so that lines meet and lie on each other.
  const places = Array.from({ length: 9 }, () => ({ x: whole(-200, 200) + pick([0, 0, 0.25, 1 / 3]), y: whole(-200, 200) + pick([0, 0, 0.5, 1 / 7]) }));
  const radii = [5, 12.5, whole(20, 60)];
  const nearly = (p: FlatPoint): FlatPoint => (next() < 0.2 ? { x: p.x + next() * 0.001 - 0.0005, y: p.y + next() * 0.001 - 0.0005 } : p);
  const made: Made[] = [];
  const add = (curve: FlatCurve, at: Made["at"]) => {
    const lineClass: LineClass = pick(["sharp", "sharp", "sharp", "outline", "cut", "smooth"]);
    const visible = next() < 0.85;
    made.push({ line: line(curve, lineClass, visible, `e${made.length}`), at });
  };
  const straightPiece = (a: FlatPoint, b: FlatPoint) => add({ kind: "line", start: a, end: b }, (s) => ({ x: a.x + (b.x - a.x) * s, y: a.y + (b.y - a.y) * s }));
  const arcPiece = (center: FlatPoint, radius: number, from: number, sweep: number) => {
    const at = (degrees: number) => onArc(center, radius, degrees);
    const clockwise = next() < 0.3;
    const ends = clockwise ? { start: at(from + sweep), end: at(from), clockwise: true as const } : { start: at(from), end: at(from + sweep) };
    add({ kind: "arc", center, radius, ...ends }, (s) => at(from + sweep * s));
  };
  const count = whole(2, 30);
  while (made.length < count) {
    const kind = pick(["line", "line", "line", "circle", "arc", "arc", "ellipse", "ellipseArc", "spline", "again", "again"]);
    const center = pick(places);
    const radius = pick(radii);
    if (kind === "line") {
      const a = nearly(pick(places));
      const b = nearly(pick(places));
      if (next() < 0.35) {
        // A part of the way from a to b, to overlap with others.
        const [s, t] = [pick([0, 0.25, 0.5]), pick([0.75, 1, 1.5])];
        const along = (u: number) => ({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u });
        straightPiece(along(s), along(t));
      } else straightPiece(a, b);
    } else if (kind === "circle") add({ kind: "circle", center, radius }, (s) => onArc(center, radius, 360 * s));
    else if (kind === "arc") arcPiece(center, radius, pick([0, 30, 90, 180, 300, 359.999]), pick([1, 45, 90, 120, 180, 270, 359]));
    else if (kind === "ellipse" || kind === "ellipseArc") {
      const angle = pick([0, 0.4, Math.PI / 2, 2.5]);
      const major = { x: Math.cos(angle), y: Math.sin(angle) };
      const long = radius * 1.7;
      const short = pick([radius / 2, radius, 0]);
      const on = (t: number) => ({ x: center.x + long * Math.cos(t) * major.x - short * Math.sin(t) * major.y, y: center.y + long * Math.cos(t) * major.y + short * Math.sin(t) * major.x });
      const shape = { center, major, longRadius: long, shortRadius: short };
      const from = pick([0, 0.7, 2, 5.9]);
      const sweep = pick([0.5, 1.5, 3, 5]);
      if (kind === "ellipse") add({ kind: "ellipse", ...shape }, (s) => on(2 * Math.PI * s));
      else if (short > 0) add({ kind: "ellipseArc", ...shape, start: on(from), end: on(from + sweep) }, (s) => on(from + sweep * s));
    } else if (kind === "spline") {
      const degree = pick([1, 2, 3]);
      const poles = Array.from({ length: degree + 1 + whole(0, 3) }, () => nearly(pick(places)));
      const inner = poles.length - degree - 1;
      const spline = {
        kind: "spline" as const, degree, periodic: false, poles, weights: poles.map(() => pick([1, 1, 0.5, 2])),
        knots: Array.from({ length: inner + 2 }, (_, i) => i),
        multiplicities: [degree + 1, ...Array<number>(inner).fill(1), degree + 1],
      };
      add(spline, splineAt(spline));
    } else if (made.length > 0) {
      const one = pick(made);
      made.push({ ...one, line: { ...one.line, visible: next() < 0.7 } });
    }
  }
  return made;
}

const ANCHOR = { x: -1000, y: -1000 };

/** Two entities that draw the same stretch, as a sentence; nothing when there are none. */
function twice(entities: readonly Read[]): string[] {
  const out: string[] = [];
  entities.forEach((a, i) => {
    for (const b of entities.slice(i + 1)) {
      if (a.kind === "LINE" && b.kind === "LINE") {
        const [long, short] = Math.hypot(a.b.x - a.a.x, a.b.y - a.a.y) >= Math.hypot(b.b.x - b.a.x, b.b.y - b.a.y) ? [a, b] : [b, a];
        const length = Math.hypot(long.b.x - long.a.x, long.b.y - long.a.y);
        const d = { x: (long.b.x - long.a.x) / length, y: (long.b.y - long.a.y) / length };
        const across = (p: FlatPoint) => Math.abs((p.x - long.a.x) * d.y - (p.y - long.a.y) * d.x);
        const along = (p: FlatPoint) => (p.x - long.a.x) * d.x + (p.y - long.a.y) * d.y;
        if (across(short.a) > 0.001 || across(short.b) > 0.001) continue;
        if (Math.min(length, Math.max(along(short.a), along(short.b))) - Math.max(0, Math.min(along(short.a), along(short.b))) > 0.01) out.push("two lines on each other");
      } else if ((a.kind === "ARC" || a.kind === "CIRCLE") && (b.kind === "ARC" || b.kind === "CIRCLE")) {
        if (Math.hypot(a.center.x - b.center.x, a.center.y - b.center.y) > 0.001 || Math.abs(a.radius - b.radius) > 0.001) continue;
        const span = (e: typeof a) => (e.kind === "ARC" ? { from: e.from, sweep: sweepOf(e.from, e.to) } : { from: 0, sweep: 360 });
        const [p, q] = [span(a), span(b)];
        const inside = (angle: number, s: typeof p) => s.sweep === 360 || (sweepOf(s.from, angle) > 0.01 && sweepOf(s.from, angle) < s.sweep - 0.01);
        if (inside(p.from + p.sweep / 2, q) || inside(q.from + q.sweep / 2, p)) out.push("two arcs on each other");
      } else if (a.kind === "POLYLINE" && b.kind === "POLYLINE") {
        if (walk(a).every((p) => away(p, [b]) < 0.002) && walk(b).every((p) => away(p, [a]) < 0.002)) out.push("a polyline twice");
      }
    }
  });
  return out;
}

const length = (e: Read): number => {
  if (e.kind === "CIRCLE") return 2 * Math.PI * e.radius;
  if (e.kind === "ARC") return (e.radius * sweepOf(e.from, e.to) * Math.PI) / 180;
  const points = walk(e);
  return points.slice(1).reduce((n, p, i) => n + Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y), 0);
};

function problems(seed: number): string[] {
  const made = view(seed);
  const next = random(seed + 7919);
  const options = { hidden: next() < 0.4, tangent: next() < 0.4 };
  const anchor = line({ kind: "line", start: ANCHOR, end: { x: ANCHOR.x + 1, y: ANCHOR.y } }, "sharp", true, "anchor");
  const result = writeViewDxf({ lines: [anchor, ...made.map((m) => m.line)] }, options);
  if (!result.ok) return [`no file: ${result.reason}`];
  parseExportRequest({ format: "dxf", bytes: result.bytes }, 256 * 1024 * 1024);
  const drawing = readDxf(result.bytes);
  const out: string[] = [];
  const moved = (p: FlatPoint) => ({ x: p.x - ANCHOR.x, y: p.y - ANCHOR.y });

  const walked = drawing.entities.map((e) => walk(e, 96));
  const xs = walked.flat().map((p) => p.x);
  const ys = walked.flat().map((p) => p.y);
  if (Math.abs(Math.min(...xs)) > 1e-5 || Math.abs(Math.min(...ys)) > 1e-5) out.push("not at the origin");
  if (Math.abs(Math.max(...xs) - drawing.high.x) > 0.05 || Math.abs(Math.max(...ys) - drawing.high.y) > 0.05 || Math.abs(drawing.high.x - result.width) > 1e-6) out.push("wrong extent");
  if (drawing.entities.length !== result.entities) out.push("wrong count");

  // Everything that is asked for is there. A tangent edge is asked for only where all of them are.
  const wanted = made.filter((m) => (m.line.visible || options.hidden) && (m.line.class !== "smooth" || options.tangent));
  for (const m of wanted)
    for (let i = 0; i <= 40; i++) {
      const gap = away(moved(m.at(i / 40)), drawing.entities);
      // A curve with no length is not written.
      if (gap > TOLERANCE && Math.hypot(m.at(1).x - m.at(0).x, m.at(1).y - m.at(0).y) + Math.hypot(m.at(0.5).x - m.at(0).x, m.at(0.5).y - m.at(0).y) > 0.01) {
        out.push(`${m.line.curve.kind} is ${gap} from what is written`);
        break;
      }
    }

  // Nothing else is there: every point of the file lies on a curve of the view. Looked at with coarse samples first; only a point they do not explain is held
  // against very fine ones, which a sharply turning spline needs.
  const sampled = (m: Made, count: number) => {
    const points = Array.from({ length: count + 1 }, (_, i) => moved(m.at(i / count)));
    const px = points.map((p) => p.x);
    const py = points.map((p) => p.y);
    return { box: [Math.min(...px), Math.min(...py), Math.max(...px), Math.max(...py)] as const, chords: points.slice(1).map((b, i): Read => ({ kind: "LINE", layer: "", a: points[i]!, b, raw: [] })) };
  };
  const curves = [anchorTruth(), ...made.filter((m) => m.line.visible || options.hidden)];
  const coarse = curves.map((m) => sampled(m, m.line.curve.kind === "line" ? 1 : 600));
  let fine: typeof coarse | undefined;
  const on = (p: FlatPoint, truths: typeof coarse) =>
    truths.some(({ box, chords }) => p.x >= box[0] - 0.02 && p.y >= box[1] - 0.02 && p.x <= box[2] + 0.02 && p.y <= box[3] + 0.02 && away(p, chords) <= TOLERANCE);
  const isTrue = (p: FlatPoint) => on(p, coarse) || on(p, (fine ??= curves.map((m) => sampled(m, m.line.curve.kind === "line" ? 1 : 30_000))));
  for (const e of drawing.entities) if (!walk(e, 8).filter((_, i) => i % 3 === 0).every(isTrue)) out.push(`a ${e.kind} that the view does not have`);

  for (const e of drawing.entities) if (!(length(e) > 0.001)) out.push(`a ${e.kind} of no length`);
  out.push(...twice(drawing.entities));
  return out;

  function anchorTruth(): Made {
    return { line: anchor, at: (s) => ({ x: ANCHOR.x + s, y: ANCHOR.y }) };
  }
}

describe("DXF of random views", () => {
  it("holds what is asked for, nothing else and nothing twice", { timeout: 300_000 + VIEWS * 500 }, () => {
    const failed: string[] = [];
    for (let seed = 1; seed <= VIEWS && failed.length < 8; seed++) for (const what of problems(seed)) failed.push(`seed ${seed}: ${what}`);
    expect(failed).toEqual([]);
  });
});
