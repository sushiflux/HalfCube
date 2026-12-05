// The two point circle tool: the two ends of a diameter. The diameter can be typed while the rubber band follows the pointer (the second
// point is then that far from the first one, towards the pointer); it becomes the driving dimension of the circle.
import type { Quantity } from "../../../document/types.ts";
import type { SketchPreview } from "../../../viewport/sketch/types.ts";
import { liveCircle } from "../field-layout.ts";
import { distance, length, mid, sub, type P } from "../geometry.ts";
import { MultiPointTool } from "../multi-point-tool.ts";
import type { Anchor } from "../snap.ts";
import type { DrawToolModule, LiveField, PromptId } from "../tool.ts";
import { EPSILON_MM } from "../two-point-tool.ts";
import { TypedFields } from "../typed-fields.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    circle2p: true;
  }
  interface DrawPromptIds {
    circle2pFirst: true;
    circle2pSecond: true;
  }
}

export class Circle2pTool extends MultiPointTool {
  readonly id = "circle2p" as const;
  protected readonly clicks = 2;
  override readonly typed = new TypedFields([{ id: "diameter", kind: "length", sign: "positive" }], () => this.ctx.settings?.(), () => this.ctx.scope?.());

  prompt(): PromptId {
    return this.anchors.length === 0 ? "circle2pFirst" : "circle2pSecond";
  }

  /** The second end of the diameter: the pointer, or, with a typed diameter, the point that far from the first one towards the pointer. */
  private second(): { anchor: Anchor; typed?: Quantity } | null {
    const first = this.anchors[0];
    const raw = this.anchorAt(1);
    if (!first || !raw) return null;
    const typed = this.typed.value("diameter");
    if (!typed) return distance(first.at, raw.at) > EPSILON_MM ? { anchor: raw } : null;
    if (!(typed.value > EPSILON_MM)) return null;
    const dir = sub(raw.at, first.at);
    const len = length(dir);
    const unit: P = len > EPSILON_MM ? [dir[0] / len, dir[1] / len] : [1, 0];
    const at: P = [first.at[0] + unit[0] * typed.value, first.at[1] + unit[1] * typed.value];
    return { anchor: { kind: "free", input: { x: at[0], y: at[1] }, at }, typed };
  }

  override preview(): SketchPreview | null {
    const first = this.anchors[0];
    if (!first) return null;
    const hints = this.anchorHints();
    const A: [number, number] = [first.at[0], first.at[1]];
    const second = this.second();
    if (!second) return { points: [A], hints };
    const to = second.anchor.at;
    const c = mid(first.at, to);
    if (second.anchor.kind === "point" || second.anchor.kind === "origin") hints.push({ kind: "coincident", at: [to[0], to[1]] });
    if (second.anchor.kind === "curve") hints.push({ kind: "onCurve", at: [to[0], to[1]] });
    return { circles: [{ c: [c[0], c[1]], r: distance(first.at, to) / 2 }], points: [A, [to[0], to[1]]], hints };
  }

  override liveFields(): LiveField[] {
    const first = this.anchors[0];
    if (!first) return [];
    const to = this.second()?.anchor.at ?? this.pointerAt() ?? first.at;
    const d = distance(first.at, to);
    const v = sub(to, first.at);
    const dir: P = d > EPSILON_MM ? [v[0] / d, v[1] / d] : [1, 0];
    const c = mid(first.at, to);
    const dim = liveCircle(c, d, dir);
    return [{ id: "diameter", value: d, dim, at: [c[0] + (dir[0] * d) / 2, c[1] + (dir[1] * d) / 2], away: dir }];
  }

  protected async commit(): Promise<void> {
    const first = this.anchors[0];
    const second = this.second();
    if (!first || !second) {
      this.anchors = this.anchors.slice(0, 1);
      return;
    }
    const outcome = await this.ctx.run({ kind: "circle2p" }, () =>
      this.ctx.editor.addShape("circle2p", { p1: first.input, p2: second.anchor.input, ...(second.typed ? { diameter: second.typed } : {}) }),
    );
    this.typed.close();
    this.reset();
    if (outcome.ok) this.ctx.done();
  }
}

const circle2p: DrawToolModule<"circle2p"> = {
  id: "circle2p",
  glyph: "toolCircle2P",
  draws: true,
  order: 31,
  repeatable: true,
  toolbar: { group: "create", family: "circle" },
  create: (ctx) => new Circle2pTool(ctx),
};

export default circle2p;
