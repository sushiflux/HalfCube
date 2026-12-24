// What a click in the 3D view is for a field of the 3D curve dialog, turned at once into the source the step stores (a face or an edge by its
// persistent name from the model the view shows now). Pure functions, run in Node.
//
//   first, second   a surface: a face of a body (any face, flat or curved), an origin plane, a construction plane, a plane of a coordinate system
//   curves          a curve of a sketch (a text is no curve)
//   faces           a face of a body
//   edges           an edge of a body, a curve of a sketch, or an earlier 3D curve (a link of the chain, in the order of the clicks)
//   points          a point as a construction point takes it (a corner, a sketch point, a construction point, the origin, the centre of a round edge)
import { idNumber } from "../../document/id-number.ts";
import { curveElements } from "../../document/sketch-elements.ts";
import type { Curve3dSurfaceRef, GeomRef } from "../../document/types.ts";
import { coordinateSystemPartOfRef } from "../../viewport/construction-pick.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { storedFaceName } from "../common/part-name.ts";
import { entitiesOf } from "../construction-common/methods.ts";
import { datumPick, type DatumPickWorld } from "../construction-common/pick.ts";
import type { RefField } from "./draft.ts";

/** The kinds of thing the view offers for a field. The projection offers curves and faces together: a click goes to the field of its kind. */
export function viewKindsOf(field: RefField): EntityRef["kind"][] {
  switch (field) {
    case "first":
    case "second":
      return ["face", "plane", "construction"];
    case "curves":
    case "faces":
      return ["sketch", "face"];
    case "edges":
      return ["edge", "sketch", "construction"];
    case "points":
      return entitiesOf("at");
  }
}

/** A face of the shown model by its persistent name, or null when the view's face is not there. */
function faceOf(ref: EntityRef, world: DatumPickWorld): Extract<GeomRef, { kind: "bodyFace" }> | null {
  if (ref.kind !== "face") return null;
  const body = world.bodies.find((b) => b.id === ref.bodyId && !b.preview);
  const face = body?.faces[ref.faceId];
  return face ? { kind: "bodyFace", face: { body: ref.bodyId, face: storedFaceName(face.refName ?? face.name, world.timeline) } } : null;
}

/** A curve of a finished sketch (no text), or null. */
function sketchCurveOf(ref: EntityRef, world: DatumPickWorld): Extract<GeomRef, { kind: "sketchCurve" }> | null {
  if (ref.kind !== "sketch") return null;
  const step = world.timeline.find((f) => f.id === ref.sketchId && f.type === "sketch");
  if (step?.type !== "sketch") return null;
  const curve = curveElements(step.sketch).find((c) => idNumber(c.id) === ref.entityId);
  return curve && curve.kind !== "text" ? { kind: "sketchCurve", sketch: step.id, curve: curve.id } : null;
}

/** A surface of an intersection: a face, an origin plane, a construction plane or a plane of a coordinate system; null for anything else. */
export function surfaceOf(ref: EntityRef, world: DatumPickWorld): Curve3dSurfaceRef | null {
  if (ref.kind === "plane") return { kind: "originPlane", plane: ref.plane };
  if (ref.kind === "face") return faceOf(ref, world);
  if (ref.kind === "body") return { kind: "body", body: ref.bodyId };
  if (ref.kind !== "construction") return null;
  const part = coordinateSystemPartOfRef(ref);
  if (part) return part.part === "xy" || part.part === "xz" || part.part === "yz" ? part : null;
  const step = world.timeline.find((f) => f.id === ref.stepId);
  return step?.type === "constructionPlane" ? { kind: "construction", step: step.id } : null;
}

/**
 * The source a click stands for and the field it goes to: `field` is where the dialog aims; in a projection a sketch curve goes to the curves and a face
 * to the faces whatever is aimed. Null when the click can be no such source.
 */
export function pickedSource(ref: EntityRef, field: RefField, world: DatumPickWorld): { field: RefField; source: GeomRef | Curve3dSurfaceRef } | null {
  switch (field) {
    case "first":
    case "second": {
      const surface = surfaceOf(ref, world);
      return surface ? { field, source: surface } : null;
    }
    case "curves":
    case "faces": {
      const curve = sketchCurveOf(ref, world);
      if (curve) return { field: "curves", source: curve };
      const face = faceOf(ref, world);
      return face ? { field: "faces", source: face } : null;
    }
    case "edges": {
      if (ref.kind === "edge") {
        const body = world.bodies.find((b) => b.id === ref.bodyId && !b.preview);
        const edge = body?.edges[ref.edgeId];
        return edge ? { field, source: { kind: "bodyEdge", edge: { body: ref.bodyId, edge: edge.refName ?? edge.name } } } : null;
      }
      const curve = sketchCurveOf(ref, world);
      if (curve) return { field, source: curve };
      if (ref.kind === "construction" && world.timeline.some((f) => f.id === ref.stepId && f.type === "curve3d")) return { field, source: { kind: "curve3d", step: ref.stepId } };
      return null;
    }
    case "points": {
      const found = datumPick(ref, world, "at");
      return "refusal" in found || !found.asPoint ? null : { field, source: found.asPoint };
    }
  }
}
