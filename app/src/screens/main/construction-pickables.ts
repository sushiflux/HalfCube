// The construction planes, axes and points of the shown model as things the 3D view can pick (viewport/construction-pick.ts): one item per
// construction step that is visible, worked and reported where it lies (StepStatus.datum), and seven for a coordinate system (StepStatus.frame:
// its planes, axes and origin, each with an id of its own), and one for a 3D curve (StepStatus.curve: its pieces as polylines). A pure converter, run in Node; the window hands
// its result to viewport.setConstructionPickables at every model update.
//
// A coordinate system is seven items of its own (viewport/construction-pick.ts, coordinateSystemItems) that the view draws with its own look
// (viewport/coordinate-system-view.ts), each plane a square, each axis longer; the name of the system rides on its origin as the tag.
//
// The same items are what the 3D view draws (viewport/construction.ts): the rectangle of a plane and the length of an axis are the drawn
// and the pickable size at once. A plane's rectangle has the axes a new sketch on it would have (document/sketch-plane.ts, defaultSketchUp).
// With bodies in the model (the `bodies` argument) a plane that is made from a body face sits centred on that face and is 8 mm larger than it, any
// other plane covers the bodies the same way, and an axis runs over them (viewport/construction-extent.ts); without bodies the size is a
// square of CONSTRUCTION_PICK_HALF_MM around the plane's point and a segment of that half length along the axis.
import { spacesOf } from "../../document/occurrences.ts";
import { defaultSketchUp } from "../../document/sketch-plane.ts";
import type { ConstructionPlaneFeature, Feature, GeomRef, HalfCubeDocument } from "../../document/types.ts";
import type { StepStatus, Vec3 } from "../../engine/generated/protocol.ts";
import { coordinateSystemItems, type ConstructionPickable } from "../../viewport/construction-pick.ts";
import { axisSpanAround, cornersOfBoxes, facePoints, planeRectAround } from "../../viewport/construction-extent.ts";
import { systemSize } from "../../viewport/coordinate-system-view.ts";
import type { Bounds, Vec3 as ViewVec3 } from "../../viewport/math.ts";

/** The half size (mm) of the pickable square of a plane and the half length of the pickable piece of an axis. */
export const CONSTRUCTION_PICK_HALF_MM = 20;

/** What of a body the sizes need: its box and, for a face, its triangles (a BodyView of the shown model has all of it). */
export interface DatumBody {
  id: string;
  preview?: boolean;
  bbox: { min: Vec3; max: Vec3 };
  faces: readonly { name: string; refName?: string; triangleStart: number; triangleCount: number }[];
  mesh: { positions: ArrayLike<number>; indices: ArrayLike<number> };
}

/**
 * The face a plane is made from: the first reference of its definition that names a face of a body (the reference plane, or the first of two);
 * a plane tangent to a face (both forms) sits on that face. The other extended planes (normal to a curve, through two lines, along a path)
 * are not made from a face and are sized by the bodies as a whole (not checked how that looks for a long path).
 */
function faceOfDefinition(feature: ConstructionPlaneFeature): { body: string; face: string } | null {
  const d = feature.definition;
  if (d.kind === "tangent" || d.kind === "tangentAngle") return d.face;
  const candidates: GeomRef[] = d.kind === "offset" ? [d.plane] : d.kind === "angle" ? [d.plane] : d.kind === "midplane" ? [d.plane1, d.plane2] : [];
  for (const c of candidates) if (c.kind === "bodyFace") return c.face;
  return null;
}

/** The face of a body by the name a reference stores: the exact name, the short form, or the one piece left of it (its name with #1, #2 ... appended). */
function findFace(body: DatumBody, name: string): DatumBody["faces"][number] | undefined {
  const exact = body.faces.find((f) => f.name === name || f.refName === name);
  if (exact) return exact;
  const pieces = body.faces.filter((f) => f.name.startsWith(`${name}#`));
  return pieces.length === 1 ? pieces[0] : undefined;
}

const boundsOf = (b: DatumBody): Bounds => ({ min: [b.bbox.min.x, b.bbox.min.y, b.bbox.min.z], max: [b.bbox.max.x, b.bbox.max.y, b.bbox.max.z] });

const CONSTRUCTION_TYPES = new Set<string>(["constructionPlane", "constructionAxis", "constructionPoint"]);

const finite = (v: Vec3 | undefined): v is Vec3 => v !== undefined && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const along = (p: Vec3, d: Vec3, s: number): ViewVec3 => [p.x + d.x * s, p.y + d.y * s, p.z + d.z * s];
const view = (v: Vec3): ViewVec3 => [v.x, v.y, v.z];

function unit(v: Vec3): Vec3 | null {
  const l = Math.hypot(v.x, v.y, v.z);
  return l > 0 && Number.isFinite(l) ? { x: v.x / l, y: v.y / l, z: v.z / l } : null;
}

/**
 * The pickable items of the construction steps. Only steps of the document's timeline that are visible (their eye), whose state in the shown
 * answer is ok or warning, and that report a datum of their own kind; a failed, suppressed or rolled-back step has no datum and gives none.
 */
export function constructionPickablesOf(
  doc: { timeline: readonly Feature[] } & Partial<Pick<HalfCubeDocument, "components" | "occurrences">>,
  steps: readonly StepStatus[],
  half = CONSTRUCTION_PICK_HALF_MM,
  bodies: readonly DatumBody[] = [],
): ConstructionPickable[] {
  const states = new Map(steps.map((s) => [s.featureId, s]));
  const out: ConstructionPickable[] = [];
  // A body of a command's preview comes and goes while it runs: the sizes follow the bodies that stay.
  const visible = bodies.filter((b) => !b.preview);
  // Each space has its own coordinates: a step is sized by the bodies of its own space, a part placed far away does not make its planes huge.
  const spaces = doc.components && doc.occurrences && doc.occurrences.length > 0 ? spacesOf({ components: doc.components, occurrences: doc.occurrences }) : null;
  const bodySpace = new Map(spaces ? doc.components!.flatMap((c) => c.bodies.map((b) => [b.id, spaces.get(c.id)] as const)) : []);
  const inSpace = new Map<string | undefined, { shown: DatumBody[]; covered: ViewVec3[] }>();
  const sizesFor = (feature: Feature): { shown: DatumBody[]; covered: ViewVec3[] } => {
    const space = spaces ? spaces.get(feature.component) : undefined;
    let known = inSpace.get(space);
    if (!known) {
      const shown = spaces ? visible.filter((b) => bodySpace.get(b.id) === space) : visible;
      inSpace.set(space, (known = { shown, covered: cornersOfBoxes(shown.map(boundsOf)) }));
    }
    return known;
  };
  for (const feature of doc.timeline) {
    const { shown, covered } = sizesFor(feature);
    if (feature.type === "coordinateSystem") {
      const state = states.get(feature.id);
      const frame = state?.frame;
      if (!feature.visible || !frame || (state.state !== "ok" && state.state !== "warning")) continue;
      if (![frame.origin, frame.u, frame.v, frame.normal].every(finite)) continue;
      // The planes of a coordinate system are a fifth of the bodies' diagonal across (without bodies the plain size); its name is the tag in the view.
      out.push(...coordinateSystemItems(feature.id, { origin: view(frame.origin), x: view(frame.u), y: view(frame.v), z: view(frame.normal) }, systemSize(shown.map(boundsOf), half), feature.name));
      continue;
    }
    if (feature.type === "curve3d") {
      const state = states.get(feature.id);
      const curve = state?.curve;
      if (!feature.visible || !curve || (state.state !== "ok" && state.state !== "warning")) continue;
      const polylines = curve.pieces.map((p) => p.points.filter(finite).map(view)).filter((l) => l.length >= 2);
      if (polylines.length > 0) out.push({ type: "curve", stepId: feature.id, polylines, closed: curve.closed });
      continue;
    }
    if (!CONSTRUCTION_TYPES.has(feature.type) || !("visible" in feature) || !feature.visible) continue;
    const state = states.get(feature.id);
    const datum = state?.datum;
    if (!datum || (state.state !== "ok" && state.state !== "warning") || !finite(datum.origin)) continue;
    if (feature.type === "constructionPoint" && datum.kind === "point") {
      out.push({ type: "point", stepId: feature.id, point: view(datum.origin) });
      continue;
    }
    const direction = finite(datum.direction) ? unit(datum.direction) : null;
    if (!direction) continue;
    if (feature.type === "constructionAxis" && datum.kind === "axis") {
      if (covered.length === 0) out.push({ type: "axis", stepId: feature.id, from: along(datum.origin, direction, -half), to: along(datum.origin, direction, half) });
      else {
        const span = axisSpanAround(view(datum.origin), [direction.x, direction.y, direction.z], covered);
        out.push({ type: "axis", stepId: feature.id, from: span.from, to: span.to });
      }
    } else if (feature.type === "constructionPlane" && datum.kind === "plane") {
      const yAxis = defaultSketchUp(direction);
      const xAxis = cross(yAxis, direction);
      if (covered.length === 0) {
        out.push({ type: "plane", stepId: feature.id, frame: { origin: view(datum.origin), xAxis: view(xAxis), yAxis: view(yAxis) }, halfWidth: half, halfHeight: half });
        continue;
      }
      const ref = faceOfDefinition(feature);
      const body = ref ? shown.find((b) => b.id === ref.body) : undefined;
      const face = body && ref ? findFace(body, ref.face) : undefined;
      // The face it is made from when that is still in the model, otherwise the bodies as a whole.
      const points = body && face ? facePoints(body.mesh.positions, body.mesh.indices, face.triangleStart, face.triangleCount) : covered;
      const rect = planeRectAround(view(datum.origin), view(xAxis), view(yAxis), points);
      out.push({ type: "plane", stepId: feature.id, frame: { origin: rect.centre, xAxis: view(xAxis), yAxis: view(yAxis) }, halfWidth: rect.halfWidth, halfHeight: rect.halfHeight });
    }
  }
  return out;
}
