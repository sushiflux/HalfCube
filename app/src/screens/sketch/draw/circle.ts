// The circle tool: the centre first, then the size (the diameter can be typed while the rubber band follows the pointer).
import { mm } from "../../../document/index.ts";
import type { Quantity } from "../../../document/types.ts";
import type { SketchPreview } from "../../../viewport/sketch/types.ts";
import { liveCircle } from "../field-layout.ts";
import { distance, sub, type P } from "../geometry.ts";
import { anchorOf } from "../snap.ts";
import type { DrawToolModule, LiveField, PromptId } from "../tool.ts";
import { EPSILON_MM, TwoPointTool } from "../two-point-tool.ts";
import { TypedFields } from "../typed-fields.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    circle: true;
  }
  interface DrawPromptIds {
    circleCentre: true;
    circleSize: true;
  }
}

/** Centre first, then the size. The editor adds the diameter as a dimension. */
export class CircleTool extends TwoPointTool {
  readonly id = "circle" as const;
  override readonly typed = new TypedFields([{ id: "diameter", kind: "length", sign: "positive" }], () => this.ctx.settings?.(), () => this.ctx.scope?.());

  prompt(): PromptId {
    return this.start ? "circleSize" : "circleCentre";
  }

  private diameter(): { value: number; typed: boolean; quantity?: Quantity } | null {
    const start = this.start;
    const cursor = this.cursor;
    if (!start || !cursor) return null;
    const typed = this.typed.value("diameter");
    if (typed) return { value: typed.value, typed: true, quantity: typed };
    const d = 2 * distance(start.at, anchorOf(cursor, this.ctx.view()).at);
    return d > EPSILON_MM ? { value: d, typed: false } : null;
  }

  override preview(): SketchPreview | null {
    const start = this.start;
    if (!start) return null;
    const d = this.diameter();
    const c: [number, number] = [start.at[0], start.at[1]];
    const hints = this.startHints();
    if (!d) return { points: [c], hints };
    return { circles: [{ c, r: d.value / 2 }], points: [c], hints };
  }

  override liveFields(): LiveField[] {
    const start = this.start;
    if (!start) return [];
    const d = this.diameter()?.value ?? 0;
    // Along the diameter towards the pointer (to the right while the pointer is on the centre), beyond the rim.
    const pointer = this.pointerAt();
    const towards: P = pointer ? sub(pointer, start.at) : [1, 0];
    const dim = liveCircle(start.at, d, towards);
    const dir = dim.shape === "diameter" ? dim.dir : ([1, 0] as const);
    return [{ id: "diameter", value: d, dim, at: [start.at[0] + (dir[0] * d) / 2, start.at[1] + (dir[1] * d) / 2], away: dir }];
  }

  protected async commit(): Promise<void> {
    const start = this.start;
    const d = this.diameter();
    if (!start || !d) return;
    // A typed formula goes on with the number (the dimension keeps the formula).
    await this.ctx.run({ kind: "circle" }, () => this.ctx.editor.addCircle(start.input, d.quantity ?? mm(d.value)));
    this.typed.close();
    this.reset();
    this.ctx.done();
  }
}

const circle: DrawToolModule<"circle"> = {
  id: "circle",
  key: "C",
  glyph: "toolCircle",
  draws: true,
  order: 30,
  repeatable: true,
  toolbar: { group: "create", button: true },
  create: (ctx) => new CircleTool(ctx),
};

export default circle;
