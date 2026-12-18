// The manual section of every tool of the toolbar that has no section of a command of its own (help-context.ts has those): the tools of the group menus, the construction tools
// and the button "3D drucken". Several tools may share one section (the four basic bodies, the planes, axes and points of the construction geometry). A tool that is in no table
// here and not in help-context.ts has no section; tests/unit/help/tool-catalogue.test.ts fails for that.
import type { HelpTopic } from "./manual-anchors.ts";

/** The body tab's tools by id. */
const BODY: Readonly<Record<string, HelpTopic>> = {
  sweep: "sweep",
  loft: "loft",
  box: "primitives",
  cylinder: "primitives",
  sphere: "primitives",
  torus: "primitives",
  coil: "coil",
  pipe: "pipe",
  rib: "ribWeb",
  web: "ribWeb",
  emboss: "emboss",
  thread: "thread",
  thicken: "thicken",
  draft: "draft",
  scale: "scale",
  combine: "combine",
  offsetFace: "offsetFace",
  replaceFace: "replaceFace",
  splitFace: "splitFace",
  splitBody: "splitBody",
  splitSilhouette: "splitSilhouette",
  move: "moveBodies",
  align: "align",
  remove: "remove",
  delete: "deleteBodies",
  recompute: "recompute",
  parameters: "parameters",
  material: "material",
  appearance: "appearance",
  materials: "materials",
  bom: "bom",
  curve3d: "construction",
  coordinateSystem: "construction",
  print: "print",
};

/** The body tab's tools whose id starts with one of these (the planes, axes and points of the construction geometry). */
const BODY_PREFIX: Readonly<Record<string, HelpTopic>> = {
  "constructionPlane-": "construction",
  "constructionAxis-": "construction",
  "constructionPoint-": "construction",
};

/** The sketch tab's tools by id. */
const SKETCH: Readonly<Record<string, HelpTopic>> = {
  centerline: "centerline",
  lineMidpoint: "centerline",
  rectangle3p: "rectangleVariants",
  rectangleCenter: "rectangleVariants",
  circle2p: "circles",
  circle3p: "circles",
  circleTan2: "circles",
  circleTan3: "circles",
  polygonOuter: "polygons",
  polygonInner: "polygons",
  polygonEdge: "polygons",
  slotCenters: "slots",
  slotOverall: "slots",
  slotCenterPoint: "slots",
  slotArc3p: "slots",
  slotArcCenter: "slots",
  ellipse: "ellipse",
  splineFit: "splines",
  splineCtrl: "splines",
  conic: "conic",
  point: "point",
  text: "text",
  patternCirc: "sketchPattern",
  project: "projectBody",
  intersect: "projectBody",
  chamferEqual: "sketchChamfer",
  chamferDistAngle: "sketchChamfer",
  chamferTwoDist: "sketchChamfer",
  extend: "sketchExtend",
  break: "sketchBreak",
  blend: "sketchBlend",
  move: "sketchMove",
  scale: "sketchScale",
  patternEdit: "sketchPatternEdit",
  "sketch-parameters": "parameters",
  coincident: "constraints",
  horizontal: "constraints",
  vertical: "constraints",
  fix: "constraints",
  tangent: "constraints",
  parallel: "constraints",
  perpendicular: "constraints",
  equal: "constraints",
  pointOnCurve: "constraints",
  midpoint: "constraints",
  concentric: "constraints",
  collinear: "constraints",
  symmetric: "constraints",
  curvature: "constraints",
  auto: "constraints",
};

/** The topic of a tool that help-context.ts does not know, or null. */
export function furtherToolTopic(tab: "body" | "sketch", id: string): HelpTopic | null {
  if (tab === "sketch") return Object.hasOwn(SKETCH, id) ? SKETCH[id]! : null;
  if (Object.hasOwn(BODY, id)) return BODY[id]!;
  const prefix = Object.keys(BODY_PREFIX).find((p) => id.startsWith(p));
  return prefix !== undefined ? BODY_PREFIX[prefix]! : null;
}
