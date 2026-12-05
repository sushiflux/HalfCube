// The scale tool: choose what to scale (select it first, or click it after starting the tool and click empty space), click the base point that stays
// where it is, then the selection follows the pointer: the factor is the distance of the pointer from the base point over the reach of the selection
// (its farthest point from the base point), 1 while the pointer rests. Typed: the factor (a number or a formula, greater than 0, starts at 1). A click
// or Enter makes the change. Dimensions of the selection are scaled with it; one with a formula refuses the scaling and is named; what holds the
// selection back is listed in the dialog of the refused change (screens/sketch/transform-tool.ts).
import type { ScaleInput } from "../../../model/sketch-modify/scale.ts";
import { sourcePoints, type P } from "../../../model/sketch-relations.ts";
import type { Motion } from "../../../model/sketch-transform.ts";
import type { LiveField, PromptId, DrawToolModule, EditAction } from "../tool.ts";
import { length, mid, sub } from "../geometry.ts";
import { TransformTool } from "../transform-tool.ts";
import { TypedFields } from "../typed-fields.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    scale: true;
  }
  interface DrawPromptIds {
    scaleChoose: true;
    scaleBase: true;
    scaleValues: true;
  }
}

/** The factor the pointer makes can be as small as this; smaller would be no scaling at all. */
export const MIN_FACTOR = 0.001;
const EPSILON_MM = 1e-6;

export class ScaleTool extends TransformTool {
  readonly id = "scale" as const;
  protected readonly action: EditAction = { kind: "scale" };
  /** The factor: a plain number or a formula without a unit, greater than 0 (the field is shown as "× 1,5"). */
  override readonly typed = new TypedFields<"scaleFactor">(
    [{ id: "scaleFactor", kind: "factor" }],
    () => this.ctx.settings?.(),
    () => this.ctx.scope?.(),
  );

  prompt(): PromptId {
    if (!this.chosen) return "scaleChoose";
    return this.base ? "scaleValues" : "scaleBase";
  }

  /** The farthest distance of a point of the selection from the base point: what a factor of 1 is as a distance of the pointer. */
  private reach(): number {
    const base = this.base?.at;
    if (!base) return 0;
    const ids = sourcePoints(this.ctx.view(), this.sources);
    return Math.max(0, ...this.ctx.view().points.filter((p) => ids.has(p.id)).map((p) => length(sub([p.x, p.y], base))));
  }

  /** The factor as it stands: typed (wrong text counts as untouched, the field stays where it is), else from the pointer, else 1. */
  private factor(): number {
    const typed = this.typed.factor("scaleFactor");
    if (typed) return typed.value;
    const base = this.base?.at;
    const pointer = this.pointerAt();
    const reach = this.reach();
    if (!base || !pointer || !(reach > EPSILON_MM)) return 1;
    const d = length(sub(pointer, base));
    return d > EPSILON_MM ? Math.max(MIN_FACTOR, d / reach) : 1;
  }

  protected motion(): Motion | null {
    const base = this.base?.at;
    const factor = this.factor();
    return base ? { center: base, angle: 0, factor, shift: [0, 0] } : null;
  }

  protected override radiusFactor(): number {
    return this.factor();
  }

  override liveFields(): LiveField[] {
    const base = this.base?.at;
    const factor = this.factor();
    if (!this.chosen || !base) return [];
    const pointer = this.pointerAt() ?? base;
    const to: P = length(sub(pointer, base)) > EPSILON_MM ? pointer : [base[0] + Math.max(this.reach(), 1), base[1]];
    const v = sub(to, base);
    const l = length(v);
    const dir: P = [v[0] / l, v[1] / l];
    return [{ id: "scaleFactor", value: factor, dim: { shape: "linear", a: [base[0], base[1]], b: [to[0], to[1]], n: [-dir[1], dir[0]], offsetPx: 34 }, at: mid(base, to), away: [-dir[1], dir[0]], either: true }];
  }

  protected request(): { id: "scale"; input: ScaleInput } | null {
    const base = this.base?.at;
    const factor = this.factor();
    if (!base) return null;
    return { id: "scale", input: { ids: [...this.sources], factor, center: { x: base[0], y: base[1] } } };
  }
}

const scale: DrawToolModule<"scale"> = {
  id: "scale",
  glyph: "toolSketchScale",
  draws: false,
  order: 231,
  repeatable: true,
  toolbar: { group: "modify", family: "transform" },
  create: (ctx) => new ScaleTool(ctx),
};

export default scale;
