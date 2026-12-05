// The tools of the group "Konstruktion": a construction plane at an offset (the group's button), at an angle, midway between two planes and
// through three points, a construction axis through a round face, along a straight edge and through two points, and a construction point at a
// corner (entries of the group's menu). Each starts the command of its kind with its own method
// (steps/construction-common/use-datum-step.tsx), so the repeat key starts the same method again. Each method shows its own symbol
// (steps/construction-common/glyphs.ts).
import { isDatumStepUi } from "../../../steps/construction-common/use-datum-step.tsx";
import { DATUM_GLYPH } from "../../../steps/construction-common/glyphs.ts";
import type { DatumMethod } from "../../../steps/construction-common/methods.ts";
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

const tool = (id: string, type: ConstructionType, method: DatumMethod, rank: number, button: boolean, label: MessageKey, tip: MessageKey): ToolbarTool => ({
  id,
  group: "construct",
  rank,
  button,
  repeatable: true,
  glyph: DATUM_GLYPH[method],
  label: (t) => t(label),
  tip: (t) => t(tip),
  state: (context) => stateOf(context, type, method),
});

export default defineToolbarTools([
  tool("constructionPlane-offset", "constructionPlane", "offset", 10, true, "steps.constructionPlane.toolOffset", "steps.constructionPlane.toolOffsetTip"),
  tool("constructionPlane-angle", "constructionPlane", "angle", 20, false, "steps.constructionPlane.toolAngle", "steps.constructionPlane.toolAngleTip"),
  tool("constructionPlane-midplane", "constructionPlane", "midplane", 30, false, "steps.constructionPlane.toolMidplane", "steps.constructionPlane.toolMidplaneTip"),
  tool("constructionPlane-threePoints", "constructionPlane", "threePoints", 35, false, "steps.constructionPlane.toolThreePoints", "steps.constructionPlane.toolThreePointsTip"),
  tool("constructionAxis-faceAxis", "constructionAxis", "faceAxis", 40, false, "steps.constructionAxis.toolFaceAxis", "steps.constructionAxis.toolFaceAxisTip"),
  tool("constructionAxis-edge", "constructionAxis", "edge", 50, false, "steps.constructionAxis.toolEdge", "steps.constructionAxis.toolEdgeTip"),
  tool("constructionAxis-twoPoints", "constructionAxis", "twoPoints", 55, false, "steps.constructionAxis.toolTwoPoints", "steps.constructionAxis.toolTwoPointsTip"),
  tool("constructionPoint-vertex", "constructionPoint", "vertex", 60, false, "steps.constructionPoint.toolVertex", "steps.constructionPoint.toolVertexTip"),
]);
