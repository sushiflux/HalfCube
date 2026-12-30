// The tools that work in the browser demo: the one place that decides it. Every other tool of the toolbars stays visible, greyed out, with the reason
// "Only in the program". To open or lock a tool, add or remove its id here (tests/unit/demo/page.test.ts checks that every id exists).

/** Tools of the body tab: a step kind (steps/) or a tool of screens/main/toolbar/. */
export const OPEN_BODY_TOOLS: ReadonlySet<string> = new Set([
  "sketch",
  "extrude",
  "revolve",
  "fillet",
  "chamfer",
  "hole",
  "shell",
  "pattern",
  "mirror",
  "measure",
  "parameters",
  // The same parameter dialog in the sketch tab.
  "sketch-parameters",
  // No modelling tool: it only computes the model again.
  "recompute",
]);

/** Tools of the sketch tab (screens/sketch/draw-registry.ts). */
export const OPEN_SKETCH_TOOLS: ReadonlySet<string> = new Set([
  "line",
  "lineMidpoint",
  "centerline",
  "rectangle",
  "rectangle3p",
  "rectangleCenter",
  "circle",
  "circle2p",
  "circle3p",
  "circleTan2",
  "circleTan3",
  "arc3p",
  "arcCenter",
  "arcTangent",
  "ellipse",
  "polygonEdge",
  "polygonInner",
  "polygonOuter",
  "slotArc3p",
  "slotArcCenter",
  "slotCenterPoint",
  "slotCenters",
  "slotOverall",
  "point",
  "dimension",
  "mirror",
  "patternCirc",
  "patternRect",
  "patternEdit",
  "trim",
  "extend",
  "break",
  "fillet",
  "chamferEqual",
  "chamferTwoDist",
  "chamferDistAngle",
  "offset",
  "move",
  "auto",
  "coincident",
  "collinear",
  "concentric",
  "curvature",
  "equal",
  "fix",
  "horizontal",
  "midpoint",
  "parallel",
  "perpendicular",
  "pointOnCurve",
  "symmetric",
  "tangent",
  "vertical",
]);

/** Entries of the file menu that work: a new part, an example, the download. */
export const OPEN_FILE_ENTRIES: ReadonlySet<string> = new Set(["new", "open", "saveAs"]);

/** Areas of the settings dialog that have nothing to set here, and the size of the interface (the browser has its own zoom). */
export const LOCKED_SETTINGS: ReadonlySet<string> = new Set(["print", "updates", "drawings", "interfaceScale"]);
