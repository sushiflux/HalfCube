// The fillet tool: click the point where two curves meet (or click one curve and then the other), type the radius (it starts at 10 mm, the field stands at
// the arc that would be made), Enter or a click on empty space rounds all chosen corners as ONE undo step. A radius that does not fit is said at the
// field in red; the rest of the behaviour (choosing, Esc, the right mouse button, the repeat key) is that of every corner tool (corner-tool.ts). The
// maths is model/fillet-math.ts, the edit the modification model/sketch-modify/fillet.ts.
import { mm } from "../../../document/index.ts";
import type { Quantity } from "../../../document/types.ts";
import type { EditOutcome, SketchView } from "../../../model/index.ts";
import { geometryReader, largestFilletRadius, planFillets, type LargestFillet } from "../../../model/fillet-math.ts";
import { Invalid } from "../../../model/sketch-shape.ts";
import { lengthAlong, tup } from "../arc-tool-parts.ts";
import { CornerTool, removingPreview, type CornerOutcome, type PickedCorner } from "../corner-tool.ts";
import { modifyThrough, type DrawToolModule, type EditAction, type LiveField, type PromptId } from "../tool.ts";
import { TypedFields } from "../typed-fields.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    fillet: true;
  }
  interface DrawPromptIds {
    filletPick: true;
    filletSecond: true;
    filletRadius: true;
  }
}

/** The radius a new fillet starts with (lengths of tools start at 10 mm everywhere). */
export const DEFAULT_RADIUS_MM = 10;

/** How close the search for the largest radius gets (mm): finer than the last digit any unit of the document shows, and about 30 plans per search. */
export const LARGEST_RADIUS_TOLERANCE_MM = 1e-4;

type Field = "filletRadius";

export class FilletTool extends CornerTool {
  readonly id = "fillet" as const;
  protected readonly action: EditAction = { kind: "fillet" };
  protected readonly prompts: { pick: PromptId; second: PromptId; values: PromptId } = { pick: "filletPick", second: "filletSecond", values: "filletRadius" };
  protected readonly fieldIds = ["filletRadius"] as const;
  override readonly typed = new TypedFields<Field>([{ id: "filletRadius", kind: "length", sign: "positive" }], () => this.ctx.settings?.(), () => this.ctx.scope?.());

  /** The radius the tool has now: the typed one, else the start value (a wrong text keeps the start value; the field holds its message). */
  private radius(): Quantity {
    return this.typed.value("filletRadius") ?? mm(DEFAULT_RADIUS_MM);
  }

  protected textWrong(): boolean {
    return this.typed.hasError();
  }

  protected override readonly limitField = "filletRadius";

  protected override currentValue(): number {
    return this.radius().value;
  }

  /** The largest radius every chosen corner takes: the plans of the corners one after the other, halved between a radius that works and one that does not. */
  protected override searchLimit(view: SketchView, corners: readonly PickedCorner[]): LargestFillet {
    return largestFilletRadius(geometryReader(view), corners.map((c) => ({ a: c.a, b: c.b, pickA: c.pickA, pickB: c.pickB })), LARGEST_RADIUS_TOLERANCE_MM);
  }

  protected valueKey(): string {
    return String(this.radius().value);
  }

  protected evaluate(view: SketchView, corners: readonly PickedCorner[]): CornerOutcome[] {
    const radius = this.radius().value;
    const plans = planFillets(
      geometryReader(view),
      corners.map((c) => ({ a: c.a, b: c.b, pickA: c.pickA, pickB: c.pickB })),
      radius,
    );
    return plans.map((plan, i): CornerOutcome => {
      const c = corners[i]!;
      if (plan instanceof Invalid) {
        // Nothing to draw: the field stands where the corner is (between the two places pointed at), so the message has a place.
        const at: [number, number] = [(c.pickA[0] + c.pickB[0]) / 2, (c.pickA[1] + c.pickB[1]) / 2];
        const field: LiveField = { id: "filletRadius", value: radius, dim: lengthAlong(at, [at[0] + radius, at[1]]), at, away: [0, 1] };
        return { fields: [field], error: { invalid: plan, field: "filletRadius" } };
      }
      const middle = plan.startAngle + plan.sweep / 2;
      const out: [number, number] = [Math.cos(middle), Math.sin(middle)];
      const rim: [number, number] = [plan.center[0] + out[0] * plan.radius, plan.center[1] + out[1] * plan.radius];
      const field: LiveField = { id: "filletRadius", value: radius, dim: lengthAlong(plan.center, rim), at: rim, away: out };
      return {
        fields: [field],
        preview: {
          arcs: [{ c: tup(plan.center), r: plan.radius, start: plan.startAngle, end: plan.startAngle + plan.sweep }],
          points: [tup(plan.a.at), tup(plan.b.at)],
          // The stretches of the two curves that the rounding takes away.
          ...removingPreview(view, [{ id: c.a, cut: plan.a }, { id: c.b, cut: plan.b }]),
        },
      };
    });
  }

  protected modify(corners: readonly PickedCorner[]): Promise<EditOutcome> {
    const view = this.ctx.view();
    return modifyThrough(this.ctx, "fillet", {
      corners: corners.map((c) => ({ a: c.a, b: c.b, pickA: { x: c.pickA[0], y: c.pickA[1] }, pickB: { x: c.pickB[0], y: c.pickB[1] } })),
      radius: this.radius(),
      ...(view.projected ? { projected: view.projected } : {}),
    });
  }
}

const fillet: DrawToolModule<"fillet"> = {
  id: "fillet",
  glyph: "toolSketchFillet",
  draws: false,
  order: 200,
  repeatable: true,
  toolbar: { group: "modify", button: true, family: "corner" },
  create: (ctx) => new FilletTool(ctx),
};

export default fillet;
