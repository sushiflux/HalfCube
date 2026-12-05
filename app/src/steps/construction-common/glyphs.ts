// The symbol of each way a construction plane, axis or point is made: every method has its own, shown by its toolbar tool, by the header of its
// dialog and by its step in the timeline. A table keyed by the method (the same word as the step's definition.kind), so a new method does not
// compile until it has a symbol.
import type { GlyphName } from "../../ui/glyph-data.ts";
import type { DatumMethod } from "./methods.ts";

export const DATUM_GLYPH = {
  offset: "fnPlaneOffset",
  angle: "fnPlaneAngle",
  midplane: "fnPlaneMid",
  threePoints: "fnPlane3Pt",
  faceAxis: "fnAxisCyl",
  edge: "fnAxisEdge",
  twoPoints: "fnAxis2Pt",
  // The point of the model has the sign of the sketch point.
  vertex: "toolPoint",
} as const satisfies Record<DatumMethod, GlyphName>;
