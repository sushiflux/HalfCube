// Whether a view that is cut open still shows what a dimension is attached to: a section, a view with broken-out places, and a detail of either. There a hole or an edge can
// be cut away or lie behind the hatching, and whatever points at its place would point at something else. It is told by the names of the lines, so an equal hole behind it
// never stands in for it. Pure functions.
import type { DrawingAnchor, DrawingSheet, DrawingViewPoint } from "../document/types.ts";
import type { DrawingShape } from "../engine/generated/protocol.ts";
import type { BodyView } from "../model/editors.ts";
import { isNamedBy } from "../model/reference-names.ts";
import { isIn } from "./broken-out.ts";
import { pointsAlong } from "./clip.ts";
import type { FlatArea, FlatCurve, ViewLine, ViewLines } from "./curves.ts";
import type { ViewFrame } from "./frames.ts";
import { PdfError } from "./pdf/syntax.ts";
import type { AnchorLines } from "./types.ts";
import { geomOf, type MeasuredGeometry, type ViewBasis, type ViewPoint } from "./viewspace.ts";

/** Places nearer than this are one, in mm of the model. */
const NEAR = 1e-3;
/** How far the straight pieces may leave a curve, in mm of the model. */
const FLAT = 0.005;
/** The same for a round line of many metres, as a share of its radius: held to FLAT it would have thousands of pieces. */
const FLAT_SHARE = 1e-6;

const flatOf = (curve: FlatCurve): number =>
  Math.max(FLAT, FLAT_SHARE * (curve.kind === "circle" || curve.kind === "arc" ? curve.radius : curve.kind === "ellipse" || curve.kind === "ellipseArc" ? curve.longRadius : 0));

/** Whether a view is cut open somewhere, or a detail of one that is. */
export function isCutOpen({ views }: Pick<DrawingSheet, "views">, id: string): boolean {
  const view = views.find((v) => v.id === id), of = view?.kind === "detail" ? views.find((v) => v.id === view.from) : view;
  return of?.kind === "section" || !!of?.brokenOut?.length;
}

// ------------------------------------------------------------------------------------------------ the lines of a reference

type NamedBody = Pick<BodyView, "faces" | "edges" | "vertices"> & { readonly mesh: Pick<BodyView["mesh"], "positions" | "indices" | "triangleFace" | "edgePoints"> };

interface Beside {
  /** The faces beside every edge, by their places in the lists of the body. */
  readonly edges: readonly (readonly number[])[];
  /** Those around a corner. */
  readonly around: (point: { readonly x: number; readonly y: number; readonly z: number } | undefined) => readonly number[];
}

/** Numbers the distinct ones among many points, from 0. Without a text or an object for each: a plate with thousands of holes has millions of them. */
class Places {
  count = 0;
  private readonly slots: Int32Array;
  private readonly at: Float32Array;
  private readonly word = new Float32Array(3);
  private readonly bits = new Int32Array(this.word.buffer);

  constructor(most: number) {
    this.slots = new Int32Array(2 ** Math.ceil(Math.log2(2 * most + 2))).fill(-1);
    this.at = new Float32Array(3 * most);
  }

  /** The number of a point, single precision as the corners of the display are; -1 for an unknown one, which `file` gives the next number. */
  of(x: number, y: number, z: number, file = false): number {
    const { slots, at, word, bits } = this, last = slots.length - 1;
    // Adding 0 makes -0 the same as 0.
    word[0] = x + 0;
    word[1] = y + 0;
    word[2] = z + 0;
    let hash = Math.imul(bits[0]!, 0x9e3779b1) ^ Math.imul(bits[1]!, 0x85ebca77) ^ Math.imul(bits[2]!, 0xc2b2ae3d);
    hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
    for (let slot = (hash ^ (hash >>> 13)) & last; ; slot = (slot + 1) & last) {
      const known = slots[slot]!;
      if (known < 0) {
        if (!file) return -1;
        at.set(word, 3 * this.count);
        return (slots[slot] = this.count++);
      }
      if (at[3 * known] === word[0] && at[3 * known + 1] === word[1] && at[3 * known + 2] === word[2]) return known;
    }
  }
}

const known = new WeakMap<NamedBody["mesh"], Beside>();

/** An edge belongs to the faces that have all of its points as corners: the display makes both from the same points. */
function besideOf({ faces, edges, vertices, mesh }: NamedBody): Beside {
  const made = known.get(mesh);
  if (made) return made;
  const { positions, indices, triangleFace, edgePoints } = mesh;
  const places = new Places(edgePoints.length / 3 + (vertices?.length ?? 0));
  const numbered = (p: ArrayLike<number>, i: number, file = false): number => places.of(p[3 * i]!, p[3 * i + 1]!, p[3 * i + 2]!, file);
  const pointAt = new Int32Array(edgePoints.length / 3);
  for (let i = 0; i < pointAt.length; i++) pointAt[i] = numbered(edgePoints, i, true);
  for (const { point } of vertices ?? []) places.of(point.x, point.y, point.z, true);
  // The faces that have a corner at each of these points; every other corner of the display belongs to one face only.
  const facesAround: number[][] = [];
  for (let i = 0; i < places.count; i++) facesAround.push([]);
  const corners = new Int32Array(positions.length / 3).fill(-2);
  for (let i = 0; i < indices.length; i++) {
    const corner = indices[i]!, face = triangleFace[Math.floor(i / 3)]!;
    if (corners[corner] === -2) corners[corner] = numbered(positions, corner);
    const own = facesAround[corners[corner]!];
    if (own && face < faces.length && !own.includes(face)) own.push(face);
  }
  const beside = edges.map(({ pointStart, pointCount }): readonly number[] => {
    let found: readonly number[] = facesAround[pointAt[pointStart]!] ?? [];
    for (let i = 1; i < pointCount && found.length; i++) {
      const own = facesAround[pointAt[pointStart + i]!] ?? [];
      if (!found.every((face) => own.includes(face))) found = found.filter((face) => own.includes(face));
    }
    return pointCount ? [...found].sort((p, q) => p - q) : [];
  });
  const all: Beside = { edges: beside, around: (point) => [...((point && facesAround[places.of(point.x, point.y, point.z)]) ?? [])].sort((p, q) => p - q) };
  known.set(mesh, all);
  return all;
}

/** The faces a reference lies on, by their places in the list of the body: those beside an edge, those around a corner, a face itself. */
function facesAt(body: NamedBody, anchor: Exclude<DrawingAnchor, { kind: "extent" }>): readonly number[] {
  const { faces, edges } = body;
  if (anchor.kind === "face") return faces.flatMap((f, i) => (isNamedBy(f, anchor.face) ? [i] : []));
  const beside = besideOf(body);
  if (anchor.kind === "edge") return beside.edges[edges.findIndex((e) => isNamedBy(e, anchor.edge))] ?? [];
  return beside.around(body.vertices?.find((v) => isNamedBy(v, anchor.vertex))?.point);
}

/** The names of the faces both references lie on. */
export function commonFaces(body: NamedBody, a: DrawingAnchor, b: DrawingAnchor): string[] {
  if (a.kind === "extent" || b.kind === "extent") return [];
  const other = facesAt(body, b);
  return facesAt(body, a).flatMap((i) => (other.includes(i) ? [body.faces[i]!.name] : []));
}

/**
 * The names of the lines that show what a dimension is attached to. A round thing is shown by any line of its wall and of the edges around that, so a dimension on one edge
 * of a hole holds while another part of the same hole is there. Undefined where the names cannot be told.
 */
export function linesOfAnchor(body: NamedBody | undefined, anchor: DrawingAnchor): AnchorLines | undefined {
  if (!body || anchor.kind === "extent") return undefined;
  const { faces, edges } = body, beside = besideOf(body);
  const withEdges = (of: ReadonlySet<number>): Set<string> =>
    new Set([...[...of].map((i) => faces[i]!.name), ...edges.flatMap((e, i) => (beside.edges[i]!.some((face) => of.has(face)) ? [e.name] : []))]);
  const around = facesAt(body, anchor);
  if (anchor.kind === "face") return around.length ? { own: withEdges(new Set(around)) } : undefined;
  if (anchor.kind === "vertex") return around.length ? { own: new Set(), beside: withEdges(new Set(around)) } : undefined;
  const edge = edges.find((e) => isNamedBy(e, anchor.edge));
  if (!edge) return undefined;
  if (edge.curve === "line") return { own: new Set([edge.name]), beside: withEdges(new Set(around)) };
  return { own: new Set([edge.name, ...withEdges(new Set(around.filter((face) => faces[face]!.surface !== "plane")))]) };
}

// ------------------------------------------------------------------------------------------------ what the view draws of them

type OpenFrame = Pick<ViewFrame, "view" | "basis" | "whole" | "opened">;

/** Kept with the curves: many dimensions can ask for the same line. */
const pointsKept = new WeakMap<FlatCurve, readonly ViewPoint[]>();

function pointsOf(curve: FlatCurve): readonly ViewPoint[] {
  const known = pointsKept.get(curve);
  if (known) return known;
  let points: readonly ViewPoint[];
  try {
    points = pointsAlong(curve, flatOf(curve)).map(({ x, y }) => ({ u: x, v: y }));
  } catch (error) {
    if (!(error instanceof PdfError)) throw error;
    points = [];
  }
  pointsKept.set(curve, points);
  return points;
}

const inside = (places: readonly (readonly DrawingViewPoint[])[], p: ViewPoint): boolean => places.some((outline) => isIn(outline, p));

const isDrawn = ({ view }: OpenFrame, line: ViewLine): boolean => line.visible || (view.hidden === true && !view.cut?.half);

/** The lines of one body that count as shown, kept with those of the view: the sheet is built again on every movement of the mouse. */
const shownLines = new WeakMap<ViewLines, Map<string, readonly ViewLine[]>>();

/** What is left of a body in a view. Outside its broken-out places a view may carry dimensions on what it hides, as any view from a fixed side. */
export function linesLeft(frame: OpenFrame, entry: number): readonly ViewLine[] {
  const { whole, view, opened } = frame;
  if (!whole) return [];
  const own = shownLines.get(whole) ?? new Map<string, readonly ViewLine[]>();
  shownLines.set(whole, own);
  const key = JSON.stringify([entry, isDrawn(frame, { visible: false } as ViewLine), view.kind, opened]);
  const made = own.get(key);
  if (made) return made;
  const places = opened === "all" ? null : (opened ?? []);
  const lines = whole.lines.filter((line) => line.entry === entry && (isDrawn(frame, line) || (places && !(places.length && pointsOf(line.curve).every((p) => inside(places, p))))));
  if (own.size > 200) own.clear();
  own.set(key, lines);
  return lines;
}

const off = (p: ViewPoint, a: ViewPoint, b: ViewPoint): number => {
  const du = b.u - a.u, dv = b.v - a.v, long = du * du + dv * dv, t = long === 0 ? 0 : Math.min(1, Math.max(0, ((p.u - a.u) * du + (p.v - a.v) * dv) / long));
  return Math.hypot(p.u - a.u - t * du, p.v - a.v - t * dv);
};

/** How far two points lie from the endless line through `at` along `way` (of length 1), the farther one. */
const beyond = (at: ViewPoint, way: ViewPoint, points: readonly ViewPoint[]): number => Math.max(...points.map((p) => Math.abs((p.u - at.u) * way.v - (p.v - at.v) * way.u)));

const straightOf = ({ curve }: ViewLine): readonly [ViewPoint, ViewPoint] | null => {
  if (curve.kind !== "line") return null;
  const a = { u: curve.start.x, v: curve.start.y }, b = { u: curve.end.x, v: curve.end.y };
  return Math.hypot(b.u - a.u, b.v - a.v) > NEAR ? [a, b] : null;
};

/** Whether a line of a face beside a straight edge or a corner runs through its place: the same face, cut open, ends there. */
function runsThrough(line: ViewLine, basis: ViewBasis, shape: DrawingShape, anchor: DrawingAnchor): boolean {
  const g = geomOf(basis, shape, anchor);
  if (g?.kind === "segment") {
    const long = Math.hypot(g.b.u - g.a.u, g.b.v - g.a.v), ends = straightOf(line);
    return !!ends && beyond(g.a, { u: (g.b.u - g.a.u) / long, v: (g.b.v - g.a.v) / long }, ends) < NEAR;
  }
  if (g?.kind !== "point") return false;
  const points = pointsOf(line.curve);
  return points.some((p, i) => off(g, points[Math.max(0, i - 1)]!, p) < (line.curve.kind === "line" ? NEAR : 2 * flatOf(line.curve)));
}

/**
 * Whether the view still shows a reference where it is measured; also true where nobody can tell. `names`: linesOfAnchor. `at`: the place a dimension points at: in a
 * broken-out one only what is drawn counts, even where the same hole goes on hidden beside it.
 */
export function isSeen(frame: OpenFrame, entry: number | undefined, anchor: DrawingAnchor, shape: DrawingShape, names: AnchorLines | undefined, at?: ViewPoint): boolean {
  const { whole, basis, opened } = frame;
  if (opened?.length === 0) return true;
  if (!names || !whole || whole.trust === "none" || entry === undefined) return true;
  // Of a body whose lines are not complete a missing one says nothing.
  if (whole.doubts.some((doubt) => doubt.reason !== "freeformOutline" && (!doubt.entries.length || doubt.entries.includes(entry)))) return true;
  // A body the user took out of a view from a fixed side is missing for another reason than an opened place.
  if (opened !== "all" && !whole.lines.some((line) => line.entry === entry)) return true;
  const left = linesLeft(frame, entry), lines = at && opened && opened !== "all" && inside(opened, at) ? left.filter((line) => isDrawn(frame, line)) : left;
  if (anchor.kind === "face" && anchor.side) {
    // The outline itself is measured: of a hole cut beside its middle the line that is drawn lies somewhere else.
    const g = geomOf(basis, shape, anchor);
    if (g?.kind === "cylinder") {
      const way = anchor.side === "low" ? -1 : 1, at = Math.abs(g.along.u) < 1e-6 ? { u: g.u + way * g.r, v: g.v } : { u: g.u, v: g.v + way * g.r };
      return lines.some((line) => {
        const ends = names.own.has(line.name) ? straightOf(line) : null;
        return !!ends && beyond(at, g.along, ends) < NEAR;
      });
    }
  }
  return lines.some((line) => names.own.has(line.name) || (names.beside?.has(line.name) === true && runsThrough(line, basis, shape, anchor)));
}

type Round = Extract<MeasuredGeometry, { kind: "round" }>;

/**
 * What is drawn of the outline a radius or a diameter points at, as straight pieces: its arrow ends there and nowhere else. Undefined: the whole outline counts, because
 * nothing is cut away from it, or because nobody can tell.
 */
export function outlineLeft(frame: OpenFrame, entry: number | undefined, names: AnchorLines | undefined, g: Round): Round["drawn"] {
  const { opened } = frame;
  if (!names || entry === undefined || !opened) return undefined;
  const { along } = g;
  const around = along ? [-1, 1].map((way) => ({ u: g.u + way * along.v * g.r, v: g.v - way * along.u * g.r })) : Array.from({ length: 72 }, (_, i) => ({ u: g.u + g.r * Math.cos((i * Math.PI) / 36), v: g.v + g.r * Math.sin((i * Math.PI) / 36) }));
  if (opened !== "all" && !around.some((p) => inside(opened, p))) return undefined;
  const own = linesLeft(frame, entry).filter((line) => names.own.has(line.name) && isDrawn(frame, line));
  if (!along) {
    const round = own.filter(({ curve: c }) => (c.kind === "circle" || c.kind === "arc") && Math.hypot(c.center.x - g.u, c.center.y - g.v) < NEAR && Math.abs(c.radius - g.r) < NEAR);
    return round.length ? round.map((line) => pointsOf(line.curve)) : undefined;
  }
  const straight = own.flatMap((line) => {
    const ends = straightOf(line);
    return ends ? [{ line, ends }] : [];
  });
  const walls = straight.filter(({ line, ends }) => (line.class === "outline" || line.class === "cut") && beyond(ends[0], along, ends) < NEAR);
  const found = walls.length ? walls : straight;
  return found.length ? found.map(({ ends }) => ends) : undefined;
}

/** Tells whether a place of a section or a broken-out view lies on a cut face, which is hatched. */
export function onHatching(areas: readonly FlatArea[]): (at: ViewPoint) => boolean {
  const all = areas.map(({ border }) =>
    border.map((curve) => {
      const points = pointsOf(curve);
      let [low, high, right] = [Infinity, -Infinity, -Infinity];
      for (const { u, v } of points) [low, high, right] = [Math.min(low, v), Math.max(high, v), Math.max(right, u)];
      return { points, low, high, right };
    }),
  );
  // Every second crossing on the way out leads out of the area again. Only a curve that reaches over the height of the place, to the right of it, can be crossed.
  return (at) =>
    all.some((curves) => {
      let odd = false;
      for (const { points, low, high, right } of curves) {
        if (at.v < low || at.v > high || at.u > right) continue;
        for (let i = 1; i < points.length; i++) {
          const a = points[i - 1]!, b = points[i]!;
          if (a.v > at.v !== b.v > at.v && at.u < a.u + ((at.v - a.v) / (b.v - a.v)) * (b.u - a.u)) odd = !odd;
        }
      }
      return odd;
    });
}
