// What a thing picked in the 3D view is for a construction dialog: as a plane, as an axis and as a point, turned at once into the reference a step
// stores (a face or an edge by its persistent name from the model the view shows now; the view's numbers name another face after the next
// rebuild). Only what the app can tell is decided here: a flat face is a plane, a cylinder, cone or torus is an axis, an edge that is straight
// in the view's polyline is an axis, a corner and a construction point are points; everything finer (a cone's axis, an edge that only looks straight) is the engine's answer at the rebuild
// (reference_unsuitable). Pure functions, run in Node.
//
// The basic ways read a pick as they always did (classicPick). The extended ways also take faces of any surface, edges and sketch curves
// as curves, the centre of a circular edge, of a sketch circle, arc or ellipse and of a sphere or torus face as a point (blockSixPick): the
// roles a thing could play are all reported, and slotForPick (methods.ts) chooses the slot by what the method asks for.
import { idNumber } from "../../document/id-number.ts";
import { curveElements } from "../../document/sketch-elements.ts";
import type { Feature, GeomRef } from "../../document/types.ts";
import { entityGeomRef } from "../../model/body-vertices.ts";
import type { BodyView } from "../../model/editors.ts";
import { COORDINATE_SYSTEM_PART_WANT } from "../../document/kinds/geom-ref.ts";
import { coordinateSystemPartOfRef } from "../../viewport/construction-pick.ts";
import { originAxisOfRef, originPointOfRef } from "../../viewport/construction.ts";
import { sketchPointOfRef } from "../../viewport/sketch-point.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { storedFaceName } from "../common/part-name.ts";
import { isBlock6Method, type DatumMethod, type DatumPickRoles } from "./methods.ts";

/** What the pick reads: the bodies of the shown model and the steps of the document. */
export interface DatumPickWorld {
  bodies: readonly BodyView[];
  timeline: readonly Feature[];
}

/** Why a pick serves nothing: a face that is neither flat nor round about an axis, an edge that is not straight, a thing no field takes. */
export type DatumPickRefusal = "faceUnsuitable" | "edgeNotStraight" | "unknown" | "wrongKind";

export type DatumPick = DatumPickRoles | { refusal: DatumPickRefusal };

/** The faces whose axis the engine gives (a surface of revolution). */
const ROUND_SURFACES = new Set(["cylinder", "cone", "torus"]);

/** The polyline of an edge in the view is straight: every point lies on the line through its ends (within a small part of its length). */
export function polylineIsStraight(points: ArrayLike<number>, start: number, count: number): boolean {
  if (count < 2) return false;
  const at = (i: number): [number, number, number] => [points[(start + i) * 3]!, points[(start + i) * 3 + 1]!, points[(start + i) * 3 + 2]!];
  const a = at(0);
  const b = at(count - 1);
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = Math.hypot(d[0]!, d[1]!, d[2]!);
  if (!(len > 0)) return false;
  const tol = Math.max(1e-4, len * 1e-4);
  for (let i = 1; i < count - 1; i += 1) {
    const p = at(i);
    const v = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
    // |v x d| / |d| is the distance of the point from the line.
    const cx = v[1]! * d[2]! - v[2]! * d[1]!;
    const cy = v[2]! * d[0]! - v[0]! * d[2]!;
    const cz = v[0]! * d[1]! - v[1]! * d[0]!;
    if (Math.hypot(cx, cy, cz) / len > tol) return false;
  }
  return true;
}

/** The curves of a sketch that have a centre as a point. */
const ROUND_ELEMENTS = new Set(["circle", "arc", "ellipse", "ellipseArc"]);

/** The centres of these faces are points (the engine takes a sphere or a torus face as its centre). */
const CENTRE_SURFACES = new Set(["sphere", "torus"]);

/**
 * What a pick of the view is as a plane, as an axis and as a point; for an extended way (`method`) also as a curve and as a face. Without a
 * method, or for a basic way, a pick is read as it was before the extended ways existed.
 */
export function datumPick(ref: EntityRef, world: DatumPickWorld, method?: DatumMethod): DatumPick {
  return method !== undefined && isBlock6Method(method) ? blockSixPick(ref, world) : classicPick(ref, world);
}

/** What a pick is for the extended ways: every role it could play, by what the app can tell (the engine has the last word at the rebuild). */
function blockSixPick(ref: EntityRef, world: DatumPickWorld): DatumPick {
  switch (ref.kind) {
    case "face": {
      const body = world.bodies.find((b) => b.id === ref.bodyId && !b.preview);
      const face = body?.faces[ref.faceId];
      if (!face) return { refusal: "unknown" };
      const geom: GeomRef = { kind: "bodyFace", face: { body: ref.bodyId, face: storedFaceName(face.refName ?? face.name, world.timeline) } };
      return {
        asFace: { geom, surface: face.surface },
        ...(face.plane ? { asPlane: geom } : {}),
        ...(ROUND_SURFACES.has(face.surface) ? { asAxis: geom } : {}),
        // Only a sphere's or a torus's centre is a point; the pick does not say the face is round about a point otherwise.
        ...(CENTRE_SURFACES.has(face.surface) ? { asPoint: geom } : {}),
      };
    }
    case "edge": {
      const body = world.bodies.find((b) => b.id === ref.bodyId && !b.preview);
      const edge = body?.edges[ref.edgeId];
      if (!body || !edge) return { refusal: "unknown" };
      const geom: GeomRef = { kind: "bodyEdge", edge: { body: ref.bodyId, edge: edge.refName ?? edge.name } };
      // The engine tells the kind of the edge's curve (BodyEdge.curve); an older engine does not, then only the polyline says "straight".
      const straight = edge.curve !== undefined ? edge.curve === "line" : polylineIsStraight(body.mesh.edgePoints, edge.pointStart, edge.pointCount);
      return { asCurve: geom, ...(straight ? { asAxis: geom } : {}), ...(edge.curve === "circle" ? { asPoint: geom } : {}) };
    }
    case "sketch": {
      const step = world.timeline.find((f) => f.id === ref.sketchId && f.type === "sketch");
      if (step?.type !== "sketch") return { refusal: "unknown" };
      const curve = curveElements(step.sketch).find((c) => idNumber(c.id) === ref.entityId);
      // A text is no curve; every other curve is one, a line is also an axis and a round one has a centre.
      if (!curve || curve.kind === "text") return { refusal: "wrongKind" };
      const geom: GeomRef = { kind: "sketchCurve", sketch: step.id, curve: curve.id };
      return { asCurve: geom, ...(curve.kind === "line" ? { asAxis: geom } : {}), ...(ROUND_ELEMENTS.has(curve.kind) ? { asPoint: geom } : {}) };
    }
    case "plane":
    case "construction":
    case "vertex":
    case "sketchPoint":
    case "body":
    case "component":
    case "profile":
      // A plane, a construction step, a corner and a sketch point are read as before: what they are, they are for every method.
      return classicPick(ref, world);
  }
}

/** What a pick of the view is as a plane, as an axis and as a point, for the basic ways. */
function classicPick(ref: EntityRef, world: DatumPickWorld): DatumPick {
  switch (ref.kind) {
    case "plane":
      return { asPlane: { kind: "originPlane", plane: ref.plane } };
    case "face": {
      const body = world.bodies.find((b) => b.id === ref.bodyId && !b.preview);
      const face = body?.faces[ref.faceId];
      if (!face) return { refusal: "unknown" };
      const geom: GeomRef = { kind: "bodyFace", face: { body: ref.bodyId, face: storedFaceName(face.refName ?? face.name, world.timeline) } };
      if (face.plane) return { asPlane: geom };
      return ROUND_SURFACES.has(face.surface) ? { asAxis: geom } : { refusal: "faceUnsuitable" };
    }
    case "edge": {
      const body = world.bodies.find((b) => b.id === ref.bodyId && !b.preview);
      const edge = body?.edges[ref.edgeId];
      if (!body || !edge) return { refusal: "unknown" };
      if (!polylineIsStraight(body.mesh.edgePoints, edge.pointStart, edge.pointCount)) return { refusal: "edgeNotStraight" };
      return { asAxis: { kind: "bodyEdge", edge: { body: ref.bodyId, edge: edge.refName ?? edge.name } } };
    }
    case "sketch": {
      const step = world.timeline.find((f) => f.id === ref.sketchId && f.type === "sketch");
      if (step?.type !== "sketch") return { refusal: "unknown" };
      // The view numbers a sketch's curves by the digits of their ids (view-bridge.ts entityNumber); only a line is an axis.
      const curve = curveElements(step.sketch).find((c) => c.list === "lines" && idNumber(c.id) === ref.entityId);
      return curve ? { asAxis: { kind: "sketchCurve", sketch: step.id, curve: curve.id } } : { refusal: "wrongKind" };
    }
    case "construction": {
      // The origin axes and the origin point are no steps: the view names them with reserved ids ("origin:x", "origin:point").
      const originAxis = originAxisOfRef(ref);
      if (originAxis) return { asAxis: originAxis };
      const originPoint = originPointOfRef(ref);
      if (originPoint) return { asPoint: originPoint };
      const part = coordinateSystemPartOfRef(ref);
      if (part) {
        const want = COORDINATE_SYSTEM_PART_WANT[part.part];
        return want === "plane" ? { asPlane: part } : want === "axis" ? { asAxis: part } : { asPoint: part };
      }
      const type = world.timeline.find((f) => f.id === ref.stepId)?.type;
      if (type === "constructionPlane") return { asPlane: { kind: "construction", step: ref.stepId } };
      if (type === "constructionAxis") return { asAxis: { kind: "construction", step: ref.stepId } };
      if (type === "constructionPoint") return { asPoint: { kind: "construction", step: ref.stepId } };
      return { refusal: type === undefined ? "unknown" : "wrongKind" };
    }
    case "vertex": {
      // The corner by its persistent name from the model the view shows now (a preview body's corners are not offered).
      const body = world.bodies.find((b) => b.id === ref.bodyId && !b.preview);
      const geom = body ? entityGeomRef(ref, [body]) : null;
      return geom ? { asPoint: geom } : { refusal: "unknown" };
    }
    case "sketchPoint": {
      // A point of a finished sketch is a point (its sketch must come earlier; the document check holds it to that).
      const point = sketchPointOfRef(ref);
      return point ? { asPoint: point } : { refusal: "unknown" };
    }
    case "body":
    case "component":
    case "profile":
      return { refusal: "wrongKind" };
  }
}
