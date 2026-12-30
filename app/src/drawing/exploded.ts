// The parts of an assembly drawn apart: every body at the place the exploded view of the document gives it, and thin lines along the ways the parts came. The rule for
// both is that of the 3D view (assembly/explode.ts); what stands in front of a line is told by the triangles of the display, so a line runs behind a part and is seen
// through its openings. A place in a picture is given in mm of the model, u to the right, v up and w towards the eye. Pure functions.
import { explodedPlacements, explodeSceneOf, sceneDisplacements, type ExplodeScene } from "../assembly/explode-scene.ts";
import { guideLinesOf } from "../assembly/explode.ts";
import type { JointFrames } from "../assembly/joint-frames.ts";
import { quatOf, tupleOf, xyzOf } from "../assembly/doc-vectors.ts";
import { applyPlacement, type Placement } from "../assembly/placement.ts";
import { bodyRefAt, bodyRefKey } from "../document/drawing-places.ts";
import { expandPlaces, spaceOf, storedPlace } from "../document/occurrences.ts";
import type { DrawingBodyRef, DrawingExplode, DrawingTarget, HalfCubeDocument, Vec3 } from "../document/types.ts";
import type { BodyView } from "../model/editors.ts";
import { scenePlaces } from "../screens/main/scene-places.ts";
import { sceneIdOf, type SceneId } from "../viewport/scene-id.ts";
import { chainDash } from "./centre.ts";
import type { PaperView } from "./dimension.ts";
import { lineCurve, stroke } from "./marks.ts";
import type { ShownEntry } from "./shown.ts";
import { LINE_WIDTHS, type SceneOwner, type SceneStroke } from "./types.ts";
import { toView, type ViewBasis, type ViewPoint } from "./viewspace.ts";

export interface ExplodedInput {
  readonly doc: HalfCubeDocument;
  readonly target: DrawingTarget;
  /** The bodies the drawing shows (shownEntries). */
  readonly entries: readonly ShownEntry[];
  /** Every body of the model, also one the drawing leaves out: the parts then stand where the 3D view puts them. */
  readonly bodies: readonly Pick<BodyView, "id" | "bbox">[];
  /** Where the joints hold the parts, by joint; one that is missing gives its part no direction of its own. */
  readonly frames: ReadonlyMap<string, JointFrames>;
}

/** The way of a part or of a body, from where it belongs to where it is drawn. */
export interface GuideWay {
  readonly from: Vec3;
  readonly to: Vec3;
  /** The shown bodies that came along it: one line for all of them. Without it, a view names them all in `noGuide`. */
  readonly bodies: readonly DrawingBodyRef[];
}

export interface Exploded {
  /** The same bodies in the same order, each at the place where it is drawn. */
  readonly entries: readonly ShownEntry[];
  /** Empty when the view shows none. */
  readonly ways: readonly GuideWay[];
}

/** The plan of the exploded view below what is drawn, and the name each shown body has in it. */
function planOf({ doc, target, bodies, frames }: ExplodedInput): { scene: ExplodeScene; idOf: (entry: ShownEntry) => SceneId } | null {
  if (target.kind !== "component") return null;
  const base = expandPlaces(doc).find((p) => p.component === spaceOf(doc, target.component));
  if (!base) return null;
  const boxes = new Map(bodies.map((b) => [b.id, b.bbox]));
  const scene = explodeSceneOf({ doc, places: scenePlaces(doc, { view: base.path }), active: { component: target.component, path: base.path }, boxOf: (id) => boxes.get(id), frames, depth: "all" });
  return { scene, idOf: ({ body, path }) => sceneIdOf(body, [...base.occurrences, ...path].join("/")) };
}

/** Whether there is anything to draw apart: a single part has nothing it could move away from. */
export function canExplode(input: ExplodedInput): boolean {
  const plan = input.entries.length < 2 ? null : planOf(input);
  if (!plan) return false;
  const placed = explodedPlacements(plan.scene, sceneDisplacements(plan.scene, 1));
  return input.entries.some((e) => placed.has(plan.idOf(e)));
}

/** The shown bodies at the places of an exploded view, and the lines along their ways. */
export function explodedEntries(input: ExplodedInput, { amount, guides, noGuide }: DrawingExplode): Exploded {
  const { entries } = input, plan = planOf(input);
  if (!plan) return { entries, ways: [] };
  const { scene, idOf } = plan, displacements = sceneDisplacements(scene, amount), placed = explodedPlacements(scene, displacements);
  const moved = entries.map((entry): ShownEntry => {
    const at = placed.get(idOf(entry));
    if (!at) return entry;
    const { place: _before, ...rest } = entry, place = storedPlace(at);
    return place ? { ...rest, place } : rest;
  });
  if (!guides) return { entries: moved, ways: [] };
  // What each part or body carries along, itself included.
  const parentOf = new Map(scene.plan.entries.map((e) => [e.id, e.parent])), nodeOf = new Map(scene.bodies.map((b) => [b.id, b.node]));
  const carried = new Map<string, DrawingBodyRef[]>();
  for (const entry of entries) {
    for (let id: string | null | undefined = nodeOf.get(idOf(entry)); id; id = parentOf.get(id)) (carried.get(id) ?? carried.set(id, []).get(id)!).push(bodyRefAt(entry.body, entry.path));
  }
  const without = new Set((noGuide ?? []).map((r) => bodyRefKey(r.body, r.path)));
  const ways = guideLinesOf(scene.plan, displacements).flatMap(({ id, from, to }): GuideWay[] => {
    const bodies = carried.get(id) ?? [];
    return bodies.every((r) => without.has(bodyRefKey(r.body, r.path))) ? [] : [{ from: xyzOf(from), to: xyzOf(to), bodies }];
  });
  return { entries: moved, ways };
}

// ------------------------------------------------------------------------------------------------ what is seen of a line

type Point = ViewPoint & { readonly w: number };
type Span = readonly [number, number];

/** A part hides a line that lies further than this behind it, in mm: what runs along its face is seen. */
const BEHIND = 1e-3;
/** Two hidden pieces nearer than this to each other, as part of the line, are one: the triangles between them share an edge. */
const NO_GAP = 1e-6;

/** Cuts a span down to where a value that runs evenly from `a` at 0 to `b` at 1 is not below 0; null when nothing is left. */
function notBelow([low, high]: Span, a: number, b: number): Span | null {
  if (a >= 0 && b >= 0) return [low, high];
  if (a < 0 && b < 0) return null;
  const at = a / (a - b), span: Span = a < 0 ? [Math.max(low, at), high] : [low, Math.min(high, at)];
  return span[0] < span[1] ? span : null;
}

/** The piece of the line from p to q that lies behind a triangle, as parts of its length. */
function behind(p: Point, q: Point, a: Point, b: Point, c: Point): Span | null {
  const twice = (b.u - a.u) * (c.v - a.v) - (b.v - a.v) * (c.u - a.u);
  // Seen from its edge it covers nothing.
  if (Math.abs(twice) < 1e-9) return null;
  /** How much each corner weighs at a place: the three are not below 0 inside. */
  const weights = (x: Point): readonly [number, number, number] => {
    const wb = ((x.u - a.u) * (c.v - a.v) - (x.v - a.v) * (c.u - a.u)) / twice, wc = ((b.u - a.u) * (x.v - a.v) - (b.v - a.v) * (x.u - a.u)) / twice;
    return [1 - wb - wc, wb, wc];
  };
  const atP = weights(p), atQ = weights(q);
  let span: Span | null = [0, 1];
  for (const i of [0, 1, 2] as const) span &&= notBelow(span, atP[i], atQ[i]);
  const front = (x: Point, [wa, wb, wc]: readonly [number, number, number]): number => wa * a.w + wb * b.w + wc * c.w - x.w - BEHIND;
  return span && notBelow(span, front(p, atP), front(q, atQ));
}

/** Whether a place of the picture lies on a triangle, its border included. */
function covers(x: ViewPoint, a: ViewPoint, b: ViewPoint, c: ViewPoint): boolean {
  const twice = (b.u - a.u) * (c.v - a.v) - (b.v - a.v) * (c.u - a.u);
  if (Math.abs(twice) < 1e-9) return false;
  const wb = ((x.u - a.u) * (c.v - a.v) - (x.v - a.v) * (c.u - a.u)) / twice, wc = ((b.u - a.u) * (x.v - a.v) - (b.v - a.v) * (x.u - a.u)) / twice;
  return wb >= -1e-9 && wc >= -1e-9 && wb + wc <= 1 + 1e-9;
}

const placementOf = ({ place }: ShownEntry): Placement | null => (place ? { move: tupleOf(place.move), turn: quatOf(place.turn) } : null);

/** A piece of a way that is seen, in the picture. */
export interface GuidePiece {
  readonly from: ViewPoint;
  readonly to: ViewPoint;
  /** Which way it belongs to, by its number in the list. */
  readonly way: number;
}

/**
 * The pieces of the ways that no part stands in front of. `entries`: the bodies where they are drawn (Exploded.entries). A body without triangles hides nothing: a line is
 * rather drawn over it than broken at the wrong place. A way whose start, the place where its part belongs, still lies under the picture of that part itself has no
 * pieces at all: it would not lead from the part to anything, only across its own face. Goes through every triangle a way passes, so the answer is kept for as long as
 * the parts stay where they are.
 */
export function guidePieces(basis: ViewBasis, ways: readonly GuideWay[], entries: readonly ShownEntry[], bodies: readonly Pick<BodyView, "id" | "mesh">[]): GuidePiece[] {
  const lines = ways.map(({ from, to, bodies: own }) => ({ p: toView(basis, from), q: toView(basis, to), hidden: [] as Span[], own: new Set(own.map((r) => bodyRefKey(r.body, r.path))), onItself: false }));
  const meshes = new Map(bodies.map((b) => [b.id, b.mesh]));
  for (const entry of lines.length > 0 ? entries : []) {
    const mesh = meshes.get(entry.body);
    if (!mesh) continue;
    const { positions, indices } = mesh, placement = placementOf(entry), corners: Point[] = [];
    let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity;
    for (let i = 0; i + 2 < positions.length; i += 3) {
      const own = [positions[i]!, positions[i + 1]!, positions[i + 2]!] as const, at = toView(basis, xyzOf(placement ? applyPlacement(placement, own) : own));
      corners.push(at);
      [minU, minV, maxU, maxV] = [Math.min(minU, at.u), Math.min(minV, at.v), Math.max(maxU, at.u), Math.max(maxV, at.v)];
    }
    const key = bodyRefKey(entry.body, entry.path);
    for (const line of lines) {
      const { p, q, hidden, own } = line;
      if (line.onItself || Math.max(p.u, q.u) < minU || Math.min(p.u, q.u) > maxU || Math.max(p.v, q.v) < minV || Math.min(p.v, q.v) > maxV) continue;
      const carried = own.has(key);
      for (let t = 0; t + 2 < indices.length; t += 3) {
        const a = corners[indices[t]!]!, b = corners[indices[t + 1]!]!, c = corners[indices[t + 2]!]!;
        if (carried && covers(p, a, b, c)) {
          line.onItself = true;
          break;
        }
        const span = behind(p, q, a, b, c);
        if (span) hidden.push(span);
      }
    }
  }
  return lines.flatMap(({ p, q, hidden, onItself }, way) => {
    if (onItself) return [];
    const at = (t: number): ViewPoint => ({ u: p.u + (q.u - p.u) * t, v: p.v + (q.v - p.v) * t });
    const out: GuidePiece[] = [];
    let seen = 0;
    for (const [low, high] of [...hidden.sort((a, b) => a[0] - b[0]), [1, 1] as const]) {
      if (low > seen + NO_GAP) out.push({ from: at(seen), to: at(low), way });
      seen = Math.max(seen, high);
    }
    return out;
  });
}

/** A shorter piece than this, in mm of paper, would only be a dot. */
const LEAST_PIECE = 0.5;

/** The lines on the sheet: thin chain lines. `ownerOf`: who a line belongs to, by the number of its way. */
export const guideStrokes = (pieces: readonly GuidePiece[], paper: PaperView, ownerOf: (way: number) => SceneOwner): SceneStroke[] =>
  pieces.flatMap(({ from, to, way }) => {
    const p = paper.at(from.u, from.v), q = paper.at(to.u, to.v), length = Math.hypot(q.x - p.x, q.y - p.y);
    return length < LEAST_PIECE ? [] : [stroke(ownerOf(way), [lineCurve(p.x, p.y, q.x, q.y)], LINE_WIDTHS.thin, chainDash(length))];
  });
