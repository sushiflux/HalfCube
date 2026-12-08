// The symbol of each way a construction plane, axis or point is made: every method has its own, shown by its toolbar tool, by the header of its
// dialog and by its step in the timeline. A table keyed by the method, so a new method does not compile until it has a symbol.
//
// A step of the document shows the symbol of its method. `alongPath` is made as a plane and as a point, so a definition is not looked up by its
// kind alone: glyphOfDatumKind reads the kind together with the step type and gives the plane its symbol (planeAlongPath) and the point its own
// (pointAlongPath). The tangent plane at a point and the one at an angle share one symbol.
import type { GlyphName } from "../../ui/glyph-data.ts";
import type { DatumMethod } from "./methods.ts";

export const DATUM_GLYPH = {
  offset: "fnPlaneOffset",
  angle: "fnPlaneAngle",
  midplane: "fnPlaneMid",
  threePoints: "fnPlane3Pt",
  tangent: "fnPlaneTangent",
  tangentAngle: "fnPlaneTangent",
  normalToCurve: "fnPlaneNormal",
  twoLines: "fnPlane2Lines",
  planeAlongPath: "fnPlanePath",
  faceAxis: "fnAxisCyl",
  edge: "fnAxisEdge",
  twoPoints: "fnAxis2Pt",
  normalToFace: "fnAxisNormal",
  twoPlanes: "fnAxis2Planes",
  // The point of the model has the sign of the sketch point.
  vertex: "toolPoint",
  at: "fnPointCentre",
  twoCurves: "fnPoint2Curves",
  threePlanes: "fnPoint3Planes",
  curvePlane: "fnPointCurvePlane",
  pointAlongPath: "fnPointPath",
} as const satisfies Record<DatumMethod, GlyphName>;

/** The step kinds that make a plane, an axis or a point. */
export type DatumStepType = "constructionPlane" | "constructionAxis" | "constructionPoint";

/**
 * The symbol of a stored definition: its `kind` read together with the step type, because `alongPath` is the kind of a plane and of a point
 * and each has its own symbol. Null for a kind this version has no symbol for (a document of a newer version): the caller shows its family symbol.
 */
export function glyphOfDatumKind(type: DatumStepType, kind: string): GlyphName | null {
  const method = kind === "alongPath" ? (type === "constructionPlane" ? "planeAlongPath" : type === "constructionPoint" ? "pointAlongPath" : kind) : kind;
  return Object.hasOwn(DATUM_GLYPH, method) ? DATUM_GLYPH[method as DatumMethod] : null;
}
