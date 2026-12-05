// The trim tool: the pointer over a curve shows the piece between the two cuts around it (where other curves cross it) or between a cut and
// the curve's end; a click removes that piece, as ONE undo step, and the curve ends at the cut. A curve that nothing cuts there is refused
// with its reason (and the hint line says so before the click). The tool stays active, so the next piece can be trimmed at once. The cuts come
// from the engine once per sketch state, the piece under the pointer is worked out here (screens/sketch/cut-tool.ts); the rules for the rest
// of the sketch are model/curve-rewrite.ts, the modification is model/sketch-modify/trim.ts.
import type { CurveCuts } from "../../../engine/generated/protocol.ts";
import { pieceAround, trimPieces } from "../../../model/curve-cuts.ts";
import { parameterRange } from "../../../model/curve-pieces.ts";
import type { SketchView } from "../../../model/index.ts";
import { CutTool, previewOfPiece, type CutPlan, type CutTarget } from "../cut-tool.ts";
import type { P } from "../geometry.ts";
import type { DrawToolModule, PromptId } from "../tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    trim: true;
  }
  interface DrawPromptIds {
    trimPick: true;
    trimNothing: true;
  }
}

export class TrimTool extends CutTool {
  readonly id = "trim" as const;
  protected readonly modification = "trim" as const;
  protected readonly pickPrompt: PromptId = "trimPick";
  protected readonly nothingPrompt: PromptId = "trimNothing";
  protected readonly nothingCode = "trimNoCut" as const;

  protected plan(view: SketchView, entry: CurveCuts | null, target: CutTarget, _at: P): CutPlan | null {
    if (!entry) return null;
    const around = pieceAround(view, entry, target.t);
    const pieces = trimPieces(view, entry, target.t);
    if (!around || !pieces) return null;
    const range = parameterRange(target.geometry);
    const at = (e: typeof around.from): number => (e.at === "start" ? range.lo : e.at === "end" ? range.hi : e.t);
    let preview: CutPlan["preview"] = {};
    try {
      // The piece that goes is not drawn as a new shape but as a gap with a dashed error-coloured line (SketchPreview.removing).
      preview = { removing: previewOfPiece(target.geometry, at(around.from), at(around.to)) };
    } catch (e) {
      // A piece without length cannot be shown; the click is refused by the modification with its reason.
      if (!(e instanceof RangeError)) throw e;
    }
    return { pieces, preview };
  }
}

const trim: DrawToolModule<"trim"> = {
  id: "trim",
  glyph: "toolTrim",
  draws: false,
  order: 210,
  repeatable: true,
  toolbar: { group: "modify", button: true, family: "cut" },
  create: (ctx) => new TrimTool(ctx),
};

export default trim;
