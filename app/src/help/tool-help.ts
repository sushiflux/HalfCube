// Which tools of the toolbar have a help card, and where their words, their manual section and their clip come from. A tool is named by its tab and its id: the same id
// can mean two tools (the fillet of the body and the fillet of a sketch). The words are in the catalogue under main.helpTools.<tab>.<id> (translations/<language>/main/helpTools.json);
// the clip of a tool is the file clips/<file>.webm of the manual (see clipFileOf). A tool that is not in the list keeps its small tooltip.
import type { MessageKey } from "../i18n/types.ts";
import type { HelpTopic } from "./manual-anchors.ts";
import { topicOfTool } from "./help-context.ts";
import { furtherToolTopic } from "./tool-topics.ts";

export type HelpTab = "body" | "sketch";

/** The tools that have a card, by tab: every tool of the toolbar catalogue, in the buttons and in the group menus, the button "3D drucken" (body tab, id "print"), the workspace button (id "workspace") and the tools of the animation workspace (ids "anim...") the button "Video ausgeben" (id "video") and the tools of the render workspace (ids "render..."). Every id has a text in both languages (the catalogue's types and tests/unit/help/tool-help.test.ts check it). */
export const TOOL_HELP_IDS = {
  body: ["sketch", "extrude", "revolve", "hole", "pressPull", "fillet", "chamfer", "shell", "measure", "analysis", "newComponent", "joint", "pattern", "mirror", "sweep", "loft", "box", "cylinder", "sphere", "torus", "coil", "pipe", "rib", "web", "emboss", "thread", "thicken", "draft", "scale", "combine", "offsetFace", "replaceFace", "splitFace", "splitBody", "splitSilhouette", "move", "align", "remove", "delete", "recompute", "parameters", "material", "appearance", "materials", "bom",
    "constructionPlane-offset", "constructionPlane-angle", "constructionPlane-midplane", "constructionPlane-tangent", "constructionPlane-tangentAngle", "constructionPlane-normalToCurve", "constructionPlane-twoLines", "constructionPlane-threePoints", "constructionPlane-alongPath",
    "constructionAxis-faceAxis", "constructionAxis-edge", "constructionAxis-twoPoints", "constructionAxis-normalToFace", "constructionAxis-twoPlanes",
    "constructionPoint-vertex", "constructionPoint-at", "constructionPoint-twoCurves", "constructionPoint-threePlanes", "constructionPoint-curvePlane", "constructionPoint-alongPath",
    "curve3d", "coordinateSystem", "print",
    "workspace", "animOpenClose", "animExplode", "animAssemble", "animTurntable", "animView", "animText", "animFade", "video", "renderView", "renderFormat", "renderLens", "renderAppearance"],
  sketch: ["line", "rectangle", "circle", "arc3p", "arcCenter", "arcTangent", "trim", "fillet", "offset", "mirror", "patternRect", "dimension",
    "centerline", "lineMidpoint", "rectangle3p", "rectangleCenter", "circle2p", "circle3p", "circleTan2", "circleTan3", "polygonOuter", "polygonInner", "polygonEdge", "slotCenters", "slotOverall", "slotCenterPoint", "slotArc3p", "slotArcCenter", "ellipse", "splineFit", "splineCtrl", "conic", "point", "text", "patternCirc", "project", "intersect",
    "chamferEqual", "chamferDistAngle", "chamferTwoDist", "extend", "break", "blend", "move", "scale", "patternEdit", "sketch-parameters",
    "coincident", "horizontal", "vertical", "fix", "tangent", "parallel", "perpendicular", "equal", "pointOnCurve", "midpoint", "concentric", "collinear", "symmetric", "curvature", "auto"],
} as const satisfies Record<HelpTab, readonly string[]>;

/** Whether the tool has a card. */
export function hasToolHelp(tab: HelpTab, id: string): boolean {
  return (TOOL_HELP_IDS[tab] as readonly string[]).includes(id);
}

/** The key of the card's text in the catalogue. */
export function toolHelpKey(tab: HelpTab, id: string): MessageKey {
  return `main.helpTools.${tab}.${id}` as MessageKey;
}

/** The manual topic the card's link opens: the tool's own section. */
export function toolHelpTopic(tab: HelpTab, id: string): HelpTopic | null {
  return topicOfTool(tab, id) ?? furtherToolTopic(tab, id);
}

/** The sketch tools that have the id of a body tool as well; their clips carry the prefix "sketch-" ("fillet", "mirror", "move" and "scale" are the body tools' files). */
const SKETCH_CLIP_PREFIXED: readonly string[] = ["fillet", "mirror", "move", "scale"];

/** The name of the tool's clip file (without ".webm") in the manual's clips folder: the tool's id, with the prefix "sketch-" for a sketch tool that shares its id with a body tool. */
export function clipFileOf(tab: HelpTab, id: string): string {
  return tab === "sketch" && SKETCH_CLIP_PREFIXED.includes(id) ? `sketch-${id}` : id;
}

/** The key of a tool in the card controller: tab and id. */
export const toolHelpKeyOf = (tab: HelpTab, id: string): string => `${tab}:${id}`;
