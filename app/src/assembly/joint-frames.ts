// From the stored side of a joint to its frame (assembly/frame.ts): the geometry the reference names, read from the last rebuild, in the coordinates of the part the
// joint moves or holds.
//
// Where the numbers come from: the rebuild answers the geometry of every body in the coordinates of its own space (occurrences are no input of the rebuild), so a
// reference is read where it is, never in a part's first position and never across a space; the occurrences on the way below the moved part carry it into that
// part's coordinates. Planar faces, corners, straight edges, the origin, construction steps, coordinate systems and sketch elements are in the model view already.
// The centre and the axis of a curved face or of a circular edge are not (the view only has its triangles), so they are asked of the engine (inspect.measure),
// which finds the face or edge by its persistent name exactly as a step does and answers the exact surface; a joint is made on this exact
// geometry (loaded on demand), and the answer is kept by the body's meshKey.
//
// A reference that names nothing of the right space, or that the rebuild cannot find, gives "lost" ("Bezug fehlt"); the joint is then not applied and its parts
// stay where they are. Nothing is ever guessed in its place.
import { MAX_COMPONENT_DEPTH, type BodyEdgeGeomRef, type BodyFaceGeomRef, type MeasuredItem, type StepStatus } from "../engine/generated/protocol.ts";
import { componentOf } from "../document/components.ts";
import { holderOfRef, spaceLookup, walkPath } from "../document/joints.ts";
import { placementOf } from "../document/occurrences.ts";
import type { GeomRef, HalfCubeDocument, Joint, JointSide, SketchFeature } from "../document/types.ts";
import type { BodyView, ModelView } from "../model/editors.ts";
import { isNamedBy } from "../model/reference-names.ts";
import { originSketchFrame, sketchPlaneState } from "../model/sketch-frames.ts";
import { add, scale, sub, type Vec3 } from "../viewport/math.ts";
import { tupleOf } from "./doc-vectors.ts";
import { makeFrame, type Frame } from "./frame.ts";
import { applyDirection, applyPlacement, composePlacements, IDENTITY_PLACEMENT, type Placement } from "./placement.ts";

/** What frame resolution reads: the document and the last rebuild. */
export interface FrameContext {
  readonly doc: Pick<HalfCubeDocument, "components" | "occurrences" | "timeline">;
  readonly view: Pick<ModelView, "steps" | "bodies">;
}

/** A point and an axis, and a direction X when the geometry has one of its own (a sketch plane, a coordinate system, the origin). */
export interface RefFrame {
  readonly origin: Vec3;
  readonly z: Vec3;
  readonly x?: Vec3;
}

/**
 * Why a side has no frame:
 * - missing: the body, face, edge, corner, step or sketch element is not there in the last rebuild (deleted, used up, failed, renamed away);
 * - ambiguous: the persistent name finds several pieces;
 * - otherSpace: it names geometry of another space than the part of the side (never read across a space);
 * - unsuitable: it is there but gives no point (a 3D curve, a free-form edge or face, a mesh body);
 * - path: the way to the part names an occurrence that is not there (only in a document the check would refuse).
 */
export type LostReason = "missing" | "ambiguous" | "otherSpace" | "unsuitable" | "path";

export type SideFrame =
  | {
      readonly state: "ok";
      /** In the coordinates of the part the side lies on (its first occurrence), or of the space for an empty path. */
      readonly frame: Frame;
      /** The same frame in the coordinates of the geometry (those of the side's stored x). */
      readonly local: Frame;
      /** No direction X was stored and the geometry has none of its own: it was chosen from the axis. */
      readonly xDerived: boolean;
    }
  | { readonly state: "lost"; readonly reason: LostReason };

/** What the view alone cannot say: the exact centre and axis of a curved face or a circular edge. */
export type ExactRef = BodyFaceGeomRef | BodyEdgeGeomRef;

/** The answer of the view for a side: a frame in the coordinates of its geometry, a lost reference, or the question for the engine. */
export type SideLookup =
  | { readonly state: "ok"; readonly geometry: RefFrame; readonly inner: Placement }
  | { readonly state: "lost"; readonly reason: LostReason }
  | { readonly state: "exact"; readonly ref: ExactRef; readonly body: BodyView; readonly inner: Placement };

const Z: Vec3 = [0, 0, 1];
const X: Vec3 = [1, 0, 0];
const lost = (reason: LostReason): { state: "lost"; reason: LostReason } => ({ state: "lost", reason });

/** A step that worked in the last rebuild; the datum and frame of any other one do not count. */
const workedStep = (view: FrameContext["view"], id: string): StepStatus | undefined => view.steps.find((s) => s.featureId === id && (s.state === "ok" || s.state === "warning"));

/** A face, edge or corner by the name a reference stores: the exact name, the short one, or the only piece left of it. Ambiguous when several pieces are left. */
function partByName<P extends { name: string; refName?: string }>(parts: readonly P[], name: string): P | "ambiguous" | undefined {
  const exact = parts.find((p) => isNamedBy(p, name));
  if (exact) return exact;
  const pieces = parts.filter((p) => p.name.startsWith(`${name}#`));
  return pieces.length === 1 ? pieces[0] : pieces.length > 1 ? "ambiguous" : undefined;
}

const committedBody = (view: FrameContext["view"], id: string): BodyView | undefined => view.bodies.find((b) => b.id === id && !b.preview);

function originFrame(ref: Extract<GeomRef, { kind: "originPlane" | "originAxis" | "originPoint" }>): RefFrame {
  switch (ref.kind) {
    case "originPoint":
      return { origin: [0, 0, 0], z: Z, x: X };
    case "originAxis":
      return { origin: [0, 0, 0], z: ref.axis === "x" ? X : ref.axis === "y" ? [0, 1, 0] : Z };
    case "originPlane": {
      const f = originSketchFrame(ref.plane);
      return { origin: tupleOf(f.origin), z: tupleOf(f.normal), x: tupleOf(f.u) };
    }
  }
}

function coordinateSystemFrame(view: FrameContext["view"], ref: Extract<GeomRef, { kind: "coordinateSystem" }>): RefFrame | null {
  const f = workedStep(view, ref.step)?.frame;
  if (!f) return null;
  const [o, u, v, n] = [tupleOf(f.origin), tupleOf(f.u), tupleOf(f.v), tupleOf(f.normal)];
  switch (ref.part) {
    case "origin":
    case "xy":
      return { origin: o, z: n, x: u };
    // The planes follow the origin planes: XZ looks along -Y, YZ along +X.
    case "xz":
      return { origin: o, z: scale(v, -1), x: u };
    case "yz":
      return { origin: o, z: u, x: v };
    case "x":
      return { origin: o, z: u, x: v };
    case "y":
      return { origin: o, z: v, x: n };
    case "z":
      return { origin: o, z: n, x: u };
  }
}

function sketchFrame(ctx: FrameContext, ref: Extract<GeomRef, { kind: "sketchPoint" | "sketchCurve" }>): RefFrame | LostReason {
  const step = ctx.doc.timeline.find((f): f is SketchFeature => f.type === "sketch" && f.id === ref.sketch);
  if (!step) return "missing";
  const plane = sketchPlaneState(step, ctx.view.steps);
  if (plane.state !== "resolved") return "missing";
  const { origin, u, v, normal } = plane.frame;
  const [o, uu, vv, n] = [tupleOf(origin), tupleOf(u), tupleOf(v), tupleOf(normal)];
  const points = new Map(step.sketch.points.map((p) => [p.id, p]));
  const at = (id: string): Vec3 | null => {
    const p = points.get(id);
    return p ? add(o, add(scale(uu, p.x), scale(vv, p.y))) : null;
  };
  if (ref.kind === "sketchPoint") {
    const p = at(ref.point);
    return p ? { origin: p, z: n, x: uu } : "missing";
  }
  const line = step.sketch.lines.find((l) => l.id === ref.curve);
  if (line) {
    const a = at(line.p1);
    const b = at(line.p2);
    // A line is an axis: through its middle, along it.
    return a && b ? { origin: scale(add(a, b), 0.5), z: sub(b, a) } : "missing";
  }
  const centred = [...step.sketch.circles, ...(step.sketch.arcs ?? []), ...(step.sketch.ellipses ?? []), ...(step.sketch.ellipseArcs ?? [])].find((c) => c.id === ref.curve);
  if (centred) {
    const c = at(centred.center);
    return c ? { origin: c, z: n, x: uu } : "missing";
  }
  const other = [...(step.sketch.splines ?? []), ...(step.sketch.conics ?? [])].some((c) => c.id === ref.curve);
  return other ? "unsuitable" : "missing";
}

/** The two ends of an edge's polyline. */
function edgeEnds(body: BodyView, start: number, count: number): [Vec3, Vec3] {
  const p = body.mesh.edgePoints;
  const at = (i: number): Vec3 => [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!];
  return [at(start), at(start + count - 1)];
}

/** What the view says of a body reference: a frame, a lost one, or that the engine has to be asked. */
function bodyFrame(view: FrameContext["view"], ref: Extract<GeomRef, { kind: "bodyFace" | "bodyEdge" | "bodyVertex" }>): RefFrame | LostReason | { exact: ExactRef; body: BodyView } {
  const id = ref.kind === "bodyFace" ? ref.face.body : ref.kind === "bodyEdge" ? ref.edge.body : ref.vertex.body;
  const body = committedBody(view, id);
  if (!body) return "missing";
  if (body.kind === "mesh") return "unsuitable";
  switch (ref.kind) {
    case "bodyFace": {
      const face = partByName(body.faces, ref.face.face);
      if (face === undefined || face === "ambiguous") return face ?? "missing";
      if (face.plane) return { origin: tupleOf(face.plane.point), z: tupleOf(face.plane.normal) };
      return face.surface === "cylinder" || face.surface === "cone" || face.surface === "sphere" || face.surface === "torus" ? { exact: ref, body } : "unsuitable";
    }
    case "bodyEdge": {
      const edge = partByName(body.edges, ref.edge.edge);
      if (edge === undefined || edge === "ambiguous") return edge ?? "missing";
      if (edge.curve === "line" && edge.pointCount >= 2) {
        const [a, b] = edgeEnds(body, edge.pointStart, edge.pointCount);
        // A straight edge is an axis: through its middle, the way the edge runs.
        return { origin: scale(add(a, b), 0.5), z: sub(b, a) };
      }
      return edge.curve === "circle" || edge.curve === "ellipse" ? { exact: ref, body } : "unsuitable";
    }
    case "bodyVertex": {
      const vertex = partByName(body.vertices ?? [], ref.vertex.vertex);
      if (vertex === undefined || vertex === "ambiguous") return vertex ?? "missing";
      return { origin: tupleOf(vertex.point), z: Z, x: X };
    }
  }
}

/** The geometry of a reference in the coordinates of its space, as the view has it. */
function refFrame(ctx: FrameContext, ref: GeomRef): RefFrame | LostReason | { exact: ExactRef; body: BodyView } {
  switch (ref.kind) {
    case "originPlane":
    case "originAxis":
    case "originPoint":
      return originFrame(ref);
    case "construction": {
      const datum = workedStep(ctx.view, ref.step)?.datum;
      if (!datum) return "missing";
      // A plane: its point and normal; an axis: its point and direction; a point: the axes of its space.
      return datum.direction ? { origin: tupleOf(datum.origin), z: tupleOf(datum.direction) } : { origin: tupleOf(datum.origin), z: Z, x: X };
    }
    case "coordinateSystem":
      return coordinateSystemFrame(ctx.view, ref) ?? "missing";
    case "sketchPoint":
    case "sketchCurve":
      return sketchFrame(ctx, ref);
    case "bodyFace":
    case "bodyEdge":
    case "bodyVertex":
      return bodyFrame(ctx.view, ref);
    case "curve3d":
      return "unsuitable";
  }
}

/** The occurrences of a side's path and the space its geometry lies in; null when the path names something that is not there. */
function sideWay(ctx: FrameContext, joint: Pick<Joint, "in">, side: JointSide): { inner: Placement; space: string } | null {
  const spaceOf = spaceLookup(ctx.doc);
  const space = spaceOf(joint.in);
  if (space === undefined) return null;
  const occurrences = new Map((ctx.doc.occurrences ?? []).map((o) => [o.id, o]));
  const walked = walkPath(side.path.slice(0, MAX_COMPONENT_DEPTH), space, (id) => occurrences.get(id), spaceOf);
  if (!walked.ok) return null;
  // The first occurrence is the part itself; the ones below it carry the geometry into its coordinates.
  const inner = walked.occurrences.slice(1).reduce((at, o) => composePlacements(at, placementOf(o)), IDENTITY_PLACEMENT);
  return { inner, space: walked.occurrences.at(-1)?.component ?? space };
}

/** The side as far as the view can say it. */
export function lookUpSide(ctx: FrameContext, joint: Pick<Joint, "in">, side: JointSide): SideLookup {
  const way = sideWay(ctx, joint, side);
  if (!way) return lost("path");
  const { ref } = side;
  if (ref.kind !== "originPlane" && ref.kind !== "originAxis" && ref.kind !== "originPoint") {
    // Only geometry of the side's own space: anything else would read another part where it was first built.
    const holder = holderOfRef(ctx.doc, ref);
    if (holder === null || !componentOf(ctx.doc, holder)) return lost("missing");
    if (spaceLookup(ctx.doc)(holder) !== way.space) return lost("otherSpace");
  }
  const found = refFrame(ctx, ref);
  if (typeof found === "string") return lost(found);
  if ("exact" in found) return { state: "exact", ref: found.exact, body: found.body, inner: way.inner };
  return { state: "ok", geometry: found, inner: way.inner };
}

/** The frame of geometry read in its own coordinates, carried into the part's. The stored direction X wins over the one of the geometry. */
export function sideFrameOf(geometry: RefFrame, inner: Placement, storedX: Vec3 | undefined): SideFrame {
  const local = makeFrame(geometry.origin, geometry.z, storedX ?? geometry.x);
  if (!local.ok) return lost("unsuitable");
  const { origin, z, x } = local.frame;
  const frame: Frame = { origin: applyPlacement(inner, origin), z: applyDirection(inner, z), x: applyDirection(inner, x) };
  return { state: "ok", frame, local: local.frame, xDerived: storedX === undefined && local.xDerived };
}

/** The frame of what the engine measured of a curved face or a circular edge. */
export function exactGeometry(item: MeasuredItem): RefFrame | LostReason {
  if (item.problem) return item.problem.code === "reference_ambiguous" ? "ambiguous" : "missing";
  if (!item.center) return "unsuitable";
  const centre = tupleOf(item.center);
  // A sphere has no axis: the axes of its space.
  if (item.surface === "sphere") return { origin: centre, z: Z, x: X };
  return item.direction ? { origin: centre, z: tupleOf(item.direction) } : "unsuitable";
}

/** Asks the engine what it measures of one reference (inspect.measure on the last rebuild). */
export type MeasureAsk = (ref: ExactRef) => Promise<MeasuredItem>;

/**
 * The answers of the engine, by body, mesh key and name, so a joint that is solved again after a change elsewhere asks nothing: a body that is built again gets
 * another mesh key. Holds at most `most` answers; when more come, the oldest go.
 */
export class ExactCache {
  private readonly answers = new Map<string, Promise<MeasuredItem>>();
  private readonly most: number;
  constructor(most = 2048) {
    this.most = most;
  }

  get(body: BodyView, ref: ExactRef, ask: MeasureAsk): Promise<MeasuredItem> {
    const name = ref.kind === "bodyFace" ? `face:${ref.face.face}` : `edge:${ref.edge.edge}`;
    const key = `${body.id}|${body.meshKey}|${name}`;
    let answer = this.answers.get(key);
    if (!answer) {
      answer = ask(ref);
      // A failed question is asked again next time.
      answer.catch(() => this.answers.delete(key));
      this.answers.set(key, answer);
      if (this.answers.size > this.most) this.answers.delete(this.answers.keys().next().value!);
    }
    return answer;
  }
}

/** The frames of both sides of a joint. */
export interface JointFrames {
  readonly a: SideFrame;
  readonly b: SideFrame;
}

/** Where the exact geometry comes from; without it, curved faces and circular edges stay lost ("missing") until an engine is there. */
export interface ExactSource {
  readonly measure: MeasureAsk;
  readonly cache?: ExactCache;
}

/** The frames of the sides of the joints, by joint id. Asks the engine only for curved faces and circular edges, each once, all at the same time. */
export async function resolveJointFrames(ctx: FrameContext, joints: readonly Joint[], exact?: ExactSource): Promise<Map<string, JointFrames>> {
  const cache = exact?.cache ?? new ExactCache();
  const side = async (joint: Joint, which: "a" | "b"): Promise<SideFrame> => {
    const s = joint[which];
    const found = lookUpSide(ctx, joint, s);
    const storedX = s.x ? tupleOf(s.x) : undefined;
    switch (found.state) {
      case "lost":
        return found;
      case "ok":
        return sideFrameOf(found.geometry, found.inner, storedX);
      case "exact": {
        if (!exact) return lost("missing");
        let item: MeasuredItem;
        try {
          item = await cache.get(found.body, found.ref, exact.measure);
        } catch {
          return lost("missing");
        }
        const geometry = exactGeometry(item);
        return typeof geometry === "string" ? lost(geometry) : sideFrameOf(geometry, found.inner, storedX);
      }
    }
  };
  const out = new Map<string, JointFrames>();
  await Promise.all(
    joints.map(async (j) => {
      const [a, b] = await Promise.all([side(j, "a"), side(j, "b")]);
      out.set(j.id, { a, b });
    }),
  );
  return out;
}

/** The frames as the view alone has them, at once: curved faces and circular edges are lost here (no engine). For tests and for a quick look. */
export function viewJointFrames(ctx: FrameContext, joints: readonly Joint[]): Map<string, JointFrames> {
  const side = (joint: Joint, s: JointSide): SideFrame => {
    const found = lookUpSide(ctx, joint, s);
    if (found.state === "ok") return sideFrameOf(found.geometry, found.inner, s.x ? tupleOf(s.x) : undefined);
    return found.state === "lost" ? found : lost("missing");
  };
  return new Map(joints.map((j) => [j.id, { a: side(j, j.a), b: side(j, j.b) }]));
}

