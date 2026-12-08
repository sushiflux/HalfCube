// The tools of the group "Konstruktion": a construction plane at an offset (the group's button), at an angle, midway between two planes and
// through three points, a construction axis through a round face, along a straight edge and through two points, and a construction point at a
// corner (entries of the group's menu). Each starts the command of its kind with its own method
// (steps/construction-common/use-datum-step.tsx), so the repeat key starts the same method again. Each method shows its own symbol
// (steps/construction-common/glyphs.ts).
//
// The extended ways (tangent, normal to a curve, through two lines, along a path, normal to a face, through two planes, at a centre, through
// two curves, three planes, a curve and a plane) are listed here too, but a way is left out of the menu until it is switched on in ready.ts
// (steps/construction-common/ready-planes.ts, ready-axes.ts, ready-points.ts): the engine answers unsupported_feature for it before.
import { isDatumStepUi } from "../../../steps/construction-common/use-datum-step.tsx";
import { DATUM_GLYPH } from "../../../steps/construction-common/glyphs.ts";
import type { DatumMethod } from "../../../steps/construction-common/methods.ts";
import { isMethodReady } from "../../../steps/construction-common/ready.ts";
import type { MessageKey } from "../../../i18n/types.ts";
import { defineToolbarTools, type ToolbarContext, type ToolbarTool, type ToolState } from "../toolbar-types.ts";

type ConstructionType = "constructionPlane" | "constructionAxis" | "constructionPoint";

function stateOf(context: ToolbarContext, type: ConstructionType, method: DatumMethod): ToolState {
  const command = context.commands.list.find((c) => c.type === type);
  if (!isDatumStepUi(command)) return { unavailable: context.t("main.toolbar.notYet") };
  const running = context.commands.active;
  // Another function holds the model preview: this one waits (its own tool ends it again, see startAs).
  if (running && running !== command) return { unavailable: context.t("main.toolbar.commandRunning") };
  return { unavailable: command.unavailableFor(method) ?? undefined, active: command.active && command.method === method, run: () => command.startAs(method) };
}

/** A tool of a method with the words of its kind; `method` also decides whether the tool is shown at all (ready.ts). */
interface DatumTool {
  readonly method: DatumMethod;
  readonly tool: ToolbarTool;
}

const tool = (id: string, type: ConstructionType, method: DatumMethod, rank: number, button: boolean, label: MessageKey, tip: MessageKey): DatumTool => ({
  method,
  tool: {
    id,
    group: "construct",
    rank,
    button,
    repeatable: true,
    glyph: DATUM_GLYPH[method],
    label: (t) => t(label),
    tip: (t) => t(tip),
    state: (context) => stateOf(context, type, method),
  },
});

const TOOLS: readonly DatumTool[] = [
  tool("constructionPlane-offset", "constructionPlane", "offset", 10, true, "steps.constructionPlane.toolOffset", "steps.constructionPlane.toolOffsetTip"),
  tool("constructionPlane-angle", "constructionPlane", "angle", 20, false, "steps.constructionPlane.toolAngle", "steps.constructionPlane.toolAngleTip"),
  tool("constructionPlane-midplane", "constructionPlane", "midplane", 30, false, "steps.constructionPlane.toolMidplane", "steps.constructionPlane.toolMidplaneTip"),
  tool("constructionPlane-threePoints", "constructionPlane", "threePoints", 35, false, "steps.constructionPlane.toolThreePoints", "steps.constructionPlane.toolThreePointsTip"),
  // Extended planes (ranks between the midplane and the axes): hidden until listed in ready-planes.ts.
  tool("constructionPlane-tangent", "constructionPlane", "tangent", 31, false, "steps.constructionPlane.toolTangent", "steps.constructionPlane.toolTangentTip"),
  tool("constructionPlane-tangentAngle", "constructionPlane", "tangentAngle", 32, false, "steps.constructionPlane.toolTangentAngle", "steps.constructionPlane.toolTangentAngleTip"),
  tool("constructionPlane-normalToCurve", "constructionPlane", "normalToCurve", 33, false, "steps.constructionPlane.toolNormalToCurve", "steps.constructionPlane.toolNormalToCurveTip"),
  tool("constructionPlane-twoLines", "constructionPlane", "twoLines", 34, false, "steps.constructionPlane.toolTwoLines", "steps.constructionPlane.toolTwoLinesTip"),
  tool("constructionPlane-alongPath", "constructionPlane", "planeAlongPath", 36, false, "steps.constructionPlane.toolAlongPath", "steps.constructionPlane.toolAlongPathTip"),
  tool("constructionAxis-faceAxis", "constructionAxis", "faceAxis", 40, false, "steps.constructionAxis.toolFaceAxis", "steps.constructionAxis.toolFaceAxisTip"),
  tool("constructionAxis-edge", "constructionAxis", "edge", 50, false, "steps.constructionAxis.toolEdge", "steps.constructionAxis.toolEdgeTip"),
  tool("constructionAxis-twoPoints", "constructionAxis", "twoPoints", 55, false, "steps.constructionAxis.toolTwoPoints", "steps.constructionAxis.toolTwoPointsTip"),
  // Extended axes: hidden until listed in ready-axes.ts.
  tool("constructionAxis-normalToFace", "constructionAxis", "normalToFace", 56, false, "steps.constructionAxis.toolNormalToFace", "steps.constructionAxis.toolNormalToFaceTip"),
  tool("constructionAxis-twoPlanes", "constructionAxis", "twoPlanes", 57, false, "steps.constructionAxis.toolTwoPlanes", "steps.constructionAxis.toolTwoPlanesTip"),
  tool("constructionPoint-vertex", "constructionPoint", "vertex", 60, false, "steps.constructionPoint.toolVertex", "steps.constructionPoint.toolVertexTip"),
  // Extended points: hidden until listed in ready-points.ts.
  tool("constructionPoint-at", "constructionPoint", "at", 61, false, "steps.constructionPoint.toolAt", "steps.constructionPoint.toolAtTip"),
  tool("constructionPoint-twoCurves", "constructionPoint", "twoCurves", 62, false, "steps.constructionPoint.toolTwoCurves", "steps.constructionPoint.toolTwoCurvesTip"),
  tool("constructionPoint-threePlanes", "constructionPoint", "threePlanes", 63, false, "steps.constructionPoint.toolThreePlanes", "steps.constructionPoint.toolThreePlanesTip"),
  tool("constructionPoint-curvePlane", "constructionPoint", "curvePlane", 64, false, "steps.constructionPoint.toolCurvePlane", "steps.constructionPoint.toolCurvePlaneTip"),
  tool("constructionPoint-alongPath", "constructionPoint", "pointAlongPath", 65, false, "steps.constructionPoint.toolAlongPath", "steps.constructionPoint.toolAlongPathTip"),
];

/** The tools the user may see: every basic way, and an extended way only once it is switched on in ready.ts. */
export const shownConstructionTools = (): ToolbarTool[] => TOOLS.filter((t) => isMethodReady(t.method)).map((t) => t.tool);

export default defineToolbarTools(shownConstructionTools());
