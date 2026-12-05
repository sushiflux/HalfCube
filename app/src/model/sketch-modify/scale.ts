// Scales what is selected about a point by a factor greater than 0 (the Scale tool). Points move to c + factor * (p - c); a circle keeps its
// radius times the factor; a text gets its height times the factor and its outlines are made again at that height; a pattern selected whole has
// its spacings times the factor. The dimensions that the scaling carries along (a length of the selection, a radius, a distance to the base point)
// get their value times the factor; a dimension with a formula would not follow it, so it refuses the scaling and is named (scaleFormula), as does
// a spacing with a formula. Constraints and dimensions to the rest of the sketch stay: one that the scaling would break refuses it and is named
// (moveBound), see model/sketch-transform.ts. Scaling is no step of its own.
//
// A dimension that other values use by name and that is scaled changes those values with it (the formulas are calculated again in the same undo step);
// that is what the formulas are for, and it is not refused.
import { array, number, object, optional, string, vec2 } from "../../commands/params.ts";
import { dimensionName } from "../../document/parameter-names.ts";
import { patternFieldName } from "../../document/expression-bindings.ts";
import { isDimension, type SketchData, type SketchText, type Vec2 } from "../../document/types.ts";
// Importing the loader starts reading the two font files at program start, so a script that scales a text finds them in.
import "../../fonts/load.ts";
import { OutlineError, textOutline } from "../../fonts/outline.ts";
import type { ModifyDraft, ModifyModule } from "../sketch-modify.ts";
import { defineModifyCommand } from "../sketch-modify.ts";
import { Invalid } from "../sketch-shape.ts";
import { checkMotion, chooseElements, isStill, missedArrival, movePoints, type Chosen, type Motion, type Verdicts } from "../sketch-transform.ts";
import { arrivalRefusal, heldBack } from "./move.ts";

export interface ScaleInput {
  /** Points, curves and patterns of the sketch to scale. */
  ids: readonly string[];
  /** Greater than 0. */
  factor: number;
  /** The point that stays where it is, mm. Default the origin; the tools pass the base point they asked for. */
  center?: Vec2;
}

declare module "../sketch-modify.ts" {
  interface ModifyInputs {
    scale: ScaleInput;
  }
}

/** The circles and texts that scale their own size: the selected ones, and the copies of them that the patterns of the selection lay. */
function scaledCurves(draft: ModifyDraft, chosen: Chosen): { circles: Set<string>; texts: Set<string> } {
  const own = new Set([...chosen.curves, ...chosen.followers]);
  return {
    circles: new Set(draft.sketch.circles.filter((c) => own.has(c.id)).map((c) => c.id)),
    texts: new Set((draft.sketch.texts ?? []).filter((t) => own.has(t.id)).map((t) => t.id)),
  };
}

function scaledText(t: SketchText, factor: number): SketchText {
  try {
    const outline = textOutline({ text: t.text, font: t.font, weight: t.weight, height: t.height.value * factor });
    return { ...t, height: { value: t.height.value * factor, unit: "mm" }, advance: outline.advance, contours: outline.contours };
  } catch (e) {
    if (e instanceof OutlineError) throw new Invalid(e.message, "textOutline");
    throw e;
  }
}

/**
 * The refusal for a scaling that a formula would not follow: a dimension that the scaling carries along, or a spacing of a pattern selected whole,
 * that is a formula. Null when none is. It comes before the refusal of what holds the selection (moveBound), in the module and in the tool alike.
 */
export function scaleFormulaRefusal(sketch: SketchData, chosen: Chosen, verdicts: Pick<Verdicts, "scaled">): Invalid | null {
  const dimensions = new Map(sketch.constraints.filter(isDimension).map((d) => [d.id, d] as const));
  for (const id of verdicts.scaled.keys()) {
    const d = dimensions.get(id)!;
    if (d.value.expression !== undefined) return new Invalid(`The dimension ${dimensionName(d)} is a formula and would not follow the scaling.`, "scaleFormula", { name: dimensionName(d) });
  }
  for (const p of chosen.patterns) {
    for (const field of ["spacing1", "spacing2"] as const) {
      if (p.kind === "rectangular" && p[field]?.expression !== undefined) return new Invalid(`The ${field} of the pattern is a formula and would not follow the scaling.`, "scaleFormula", { name: patternFieldName(field) });
    }
  }
  return null;
}

const scale: ModifyModule<"scale"> = {
  id: "scale",
  apply(draft, input) {
    const sketch = draft.sketch;
    const chosen = chooseElements(sketch, input.ids, "scale");
    if (!(input.factor > 0) || !Number.isFinite(input.factor)) throw new Invalid("The factor must be a number greater than 0.", "dimensionNotPositive");
    const motion: Motion = { center: [input.center?.x ?? 0, input.center?.y ?? 0], angle: 0, factor: input.factor, shift: [0, 0] };
    if (isStill(motion)) return;
    const verdicts = checkMotion(sketch, chosen, motion);
    const dimensions = new Map(sketch.constraints.filter(isDimension).map((d) => [d.id, d] as const));
    // The formulas first, then what holds the selection: the tool asks in the same order (heldAtScaling).
    const formula = scaleFormulaRefusal(sketch, chosen, verdicts);
    if (formula) throw formula;
    if (verdicts.bound.length > 0) throw heldBack(verdicts.bound);

    const { circles, texts } = scaledCurves(draft, chosen);
    // The texts first: their outlines can fail, and nothing is changed then.
    const newTexts = (sketch.texts ?? []).filter((t) => texts.has(t.id)).map((t) => scaledText(t, input.factor));
    movePoints(sketch, chosen, motion);
    for (const c of sketch.circles.filter((x) => circles.has(x.id))) draft.replace({ ...c, radius: c.radius * input.factor });
    for (const t of newTexts) {
      draft.replace(t);
      // The end of the baseline lies one advance from the anchor, along the text (the points have been scaled already, so the direction is the
      // old one at the new size). The engine keeps that distance, so the end point is set exactly and not scaled.
      if (!chosen.curves.has(t.id)) continue;
      const a = draft.position(t.anchor);
      const e = draft.position(t.direction);
      const len = Math.hypot(e.x - a.x, e.y - a.y);
      const u: [number, number] = len > 1e-12 ? [(e.x - a.x) / len, (e.y - a.y) / len] : [1, 0];
      draft.replace({ ...e, x: a.x + u[0] * t.advance, y: a.y + u[1] * t.advance });
    }
    for (const [id, value] of verdicts.scaled) {
      const d = dimensions.get(id)!;
      draft.replace({ ...d, value: { ...d.value, value } });
    }
    for (const p of chosen.patterns) {
      if (p.kind !== "rectangular") continue;
      draft.replace({
        ...p,
        ...(p.spacing1 ? { spacing1: { ...p.spacing1, value: p.spacing1.value * input.factor } } : {}),
        ...(p.spacing2 ? { spacing2: { ...p.spacing2, value: p.spacing2.value * input.factor } } : {}),
      });
    }
  },
  // The solver is the last judge: when it did not leave the selection where the scaling put it, something held it back, and nothing is committed.
  verify({ before, asked, solved }, input) {
    const missed = missedArrival(before, asked, solved, input.ids, "scale");
    if (missed.off.length > 0) throw arrivalRefusal(missed.bound);
  },
  command: defineModifyCommand({
    params: object(
      {
        ids: array(string({ minLength: 1 }), { minItems: 1, description: "Ids of the points, curves and patterns of the open sketch to scale. A copy of a pattern and projected geometry cannot be scaled." }),
        factor: number({ description: "The scale factor, greater than 0 (2 doubles every length, 0.5 halves it)." }),
        center: optional(vec2({ description: "The point that stays where it is, mm. Default the origin." })),
      },
      { description: "Scales points, curves and patterns of the open sketch about a point. Dimensions of the selection are scaled with it (one with a formula refuses the scaling); constraints and dimensions to the rest of the sketch stay, and one that the scaling would break refuses it and is named." },
    ),
    input: (p) => ({ ids: p.ids, factor: p.factor, ...(p.center ? { center: p.center } : {}) }),
  }),
};

export default scale;
