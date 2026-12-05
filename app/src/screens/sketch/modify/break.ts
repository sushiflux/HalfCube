// The break tool: the pointer over a curve shows the piece between the two cuts around it (where other curves cross it), with small marks at its
// ends; a click divides the curve at those cuts, as ONE undo step, so the piece (and the rest on either side) are curves of their own. Nothing
// goes. A curve that nothing cuts is refused with its reason (and the hint line says so before the click). The tool stays active. The cuts come
// from the engine once per sketch state (screens/sketch/cut-tool.ts); the modification is model/sketch-modify/break.ts.
import type { CurveCuts } from "../../../engine/generated/protocol.ts";
import { breakPieces, pieceAround } from "../../../model/curve-cuts.ts";
import { parameterRange } from "../../../model/curve-pieces.ts";
import type { SketchView } from "../../../model/index.ts";
import { CutTool, previewWithEnds, type CutPlan, type CutTarget } from "../cut-tool.ts";
import type { P } from "../geometry.ts";
import type { DrawToolModule, PromptId } from "../tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    break: true;
  }
  interface DrawPromptIds {
    breakPick: true;
    breakNothing: true;
  }
}

export class BreakTool extends CutTool {
  readonly id = "break" as const;
  protected readonly modification = "break" as const;
  protected readonly pickPrompt: PromptId = "breakPick";
  protected readonly nothingPrompt: PromptId = "breakNothing";
  protected readonly nothingCode = "breakNoCut" as const;

  protected plan(view: SketchView, entry: CurveCuts | null, target: CutTarget, _at: P): CutPlan | null {
    if (!entry) return null;
    const around = pieceAround(view, entry, target.t);
    const split = breakPieces(view, entry, target.t);
    if (!around || !split) return null;
    const range = parameterRange(target.geometry);
    const at = (e: typeof around.from): number => (e.at === "start" ? range.lo : e.at === "end" ? range.hi : e.t);
    let preview: CutPlan["preview"] = {};
    try {
      preview = previewWithEnds(target.geometry, at(around.from), at(around.to));
    } catch (e) {
      // A piece without length cannot be shown; the click is refused by the modification with its reason.
      if (!(e instanceof RangeError)) throw e;
    }
    return { pieces: split.pieces, keep: split.keep, preview };
  }
}

const breakTool: DrawToolModule<"break"> = {
  id: "break",
  glyph: "toolBreak",
  draws: false,
  order: 212,
  repeatable: true,
  toolbar: { group: "modify", family: "cut" },
  create: (ctx) => new BreakTool(ctx),
};

export default breakTool;
