// The extend tool: the pointer over a line, an arc or an elliptical arc shows how far its nearer end would go on to the next curve it meets (a
// line straight on, an arc on its circle, an elliptical arc on its ellipse); a click lengthens it, as ONE undo step, and the new end lies on the
// curve it meets. An end whose extension meets nothing, and a curve that has no end to go on (a circle, an ellipse, a spline, a conic), is refused
// with its reason, in the hint line before the click. The tool stays active. The hits come from the engine once per sketch state
// (screens/sketch/cut-tool.ts); the modification is model/sketch-modify/extend.ts.
import type { CurveCuts } from "../../../engine/generated/protocol.ts";
import { extendPieces, extensionHit, nearerEnd } from "../../../model/curve-cuts.ts";
import { parameterRange } from "../../../model/curve-pieces.ts";
import type { SketchView } from "../../../model/index.ts";
import { CutTool, previewOfPiece, type CutPlan, type CutTarget } from "../cut-tool.ts";
import type { P } from "../geometry.ts";
import type { DrawToolModule, PromptId } from "../tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    extend: true;
  }
  interface DrawPromptIds {
    extendPick: true;
    extendNothing: true;
  }
}

export class ExtendTool extends CutTool {
  readonly id = "extend" as const;
  protected readonly modification = "extend" as const;
  protected readonly pickPrompt: PromptId = "extendPick";
  protected readonly nothingPrompt: PromptId = "extendNothing";
  protected readonly nothingCode = "extendNoHit" as const;

  protected plan(view: SketchView, entry: CurveCuts | null, target: CutTarget, at: P): CutPlan | null {
    const g = target.geometry;
    if (!entry || (g.kind !== "line" && g.kind !== "arc" && g.kind !== "ellipseArc")) return null;
    const end = nearerEnd(g, at);
    if (!end) return null;
    const hit = extensionHit(entry, end);
    const pieces = extendPieces(view, entry, end);
    if (!hit || !pieces) return null;
    const range = parameterRange(g);
    let preview: CutPlan["preview"] = {};
    try {
      preview = { ...(end === "end" ? previewOfPiece(g, range.hi, hit.t) : previewOfPiece(g, hit.t, range.lo)), points: [[hit.x, hit.y]] };
    } catch (e) {
      // A stretch without length cannot be shown; the click is refused by the modification with its reason.
      if (!(e instanceof RangeError)) throw e;
    }
    return { pieces, preview };
  }
}

const extend: DrawToolModule<"extend"> = {
  id: "extend",
  glyph: "toolExtend",
  draws: false,
  order: 211,
  repeatable: true,
  toolbar: { group: "modify", family: "cut" },
  create: (ctx) => new ExtendTool(ctx),
};

export default extend;
