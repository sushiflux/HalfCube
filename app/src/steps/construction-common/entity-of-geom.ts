// The thing of the 3D view a stored reference stands for, without any React: the dialogs and the analysis entries mark it as chosen.
import { idNumber } from "../../document/id-number.ts";
import type { GeomRef } from "../../document/types.ts";
import type { BodyView } from "../../model/editors.ts";
import { coordinateSystemPartId } from "../../viewport/construction-pick.ts";
import { ORIGIN_POINT_STEP_ID, originAxisStepId } from "../../viewport/construction.ts";
import type { EntityRef } from "../../viewport/types.ts";

/** The thing of the view a stored reference stands for in the shown model, to mark it as chosen; null when the view has none. */
export function entityOfGeom(geom: GeomRef, bodies: readonly BodyView[]): EntityRef | null {
  switch (geom.kind) {
    case "originPlane":
      return { kind: "plane", plane: geom.plane };
    case "construction":
      return { kind: "construction", stepId: geom.step };
    case "coordinateSystem":
      return { kind: "construction", stepId: coordinateSystemPartId(geom.step, geom.part) };
    case "bodyFace": {
      const body = bodies.find((b) => b.id === geom.face.body && !b.preview);
      const faceId = body?.faces.findIndex((f) => (f.refName ?? f.name) === geom.face.face || f.name === geom.face.face) ?? -1;
      return faceId >= 0 ? { kind: "face", bodyId: geom.face.body, faceId } : null;
    }
    case "bodyEdge": {
      const body = bodies.find((b) => b.id === geom.edge.body && !b.preview);
      const edgeId = body?.edges.findIndex((e) => (e.refName ?? e.name) === geom.edge.edge || e.name === geom.edge.edge) ?? -1;
      return edgeId >= 0 ? { kind: "edge", bodyId: geom.edge.body, edgeId } : null;
    }
    case "sketchCurve": {
      const n = idNumber(geom.curve);
      return n !== null ? { kind: "sketch", sketchId: geom.sketch, entityId: n } : null;
    }
    case "bodyVertex": {
      const body = bodies.find((b) => b.id === geom.vertex.body && !b.preview);
      const vertexId = body?.vertices?.findIndex((v) => (v.refName ?? v.name) === geom.vertex.vertex || v.name === geom.vertex.vertex) ?? -1;
      return vertexId >= 0 ? { kind: "vertex", bodyId: geom.vertex.body, vertexId } : null;
    }
    // The origin axes and the origin point are construction pick targets of the view with reserved ids (viewport/construction.ts).
    case "originAxis":
      return { kind: "construction", stepId: originAxisStepId(geom.axis) };
    case "originPoint":
      return { kind: "construction", stepId: ORIGIN_POINT_STEP_ID };
    case "sketchPoint":
      return { kind: "sketchPoint", sketchId: geom.sketch, pointId: geom.point };
    // A 3D curve is a construction pick target of the view under its step id (viewport/construction-pick.ts, item type curve).
    case "curve3d":
      return { kind: "construction", stepId: geom.step };
  }
}
