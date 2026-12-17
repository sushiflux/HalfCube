// The control point spline tool: click the poles that pull the curve (it starts at the first and ends at the last, cubic); a double click on
// the last one or Enter finishes the spline, a click on the first one closes it, Esc (or the right mouse button) drops it. The control polygon is shown dashed while drawing.
import { closedControlPolyline, controlPolyline, SplinePointsTool } from "../spline-points-tool.ts";
import type { P } from "../geometry.ts";
import type { DrawToolModule, PromptId } from "../tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    splineCtrl: true;
  }
  interface DrawPromptIds {
    splineCtrlFirst: true;
    splineCtrlNext: true;
    splineCtrlClose: true;
    splineCtrlClosing: true;
  }
}

export class SplineCtrlTool extends SplinePointsTool {
  readonly id = "splineCtrl" as const;
  protected readonly minPoints = 3;
  protected override readonly showsGuides = true;

  prompt(): PromptId {
    if (this.anchors.length === 0) return "splineCtrlFirst";
    return ({ next: "splineCtrlNext", close: "splineCtrlClose", closing: "splineCtrlClosing" } as const)[this.stage()];
  }

  protected curve(points: readonly P[]): [number, number][] | null {
    return controlPolyline(points);
  }

  protected closedCurve(points: readonly P[]): [number, number][] | null {
    return closedControlPolyline(points);
  }

  protected async commit(closed: boolean): Promise<void> {
    const points = this.anchors.map((a) => a.input);
    const outcome = await this.ctx.run({ kind: "splineCtrl" }, () => this.ctx.editor.addShape("spline", { kind: "control", points, ...(closed ? { closed: true } : {}) }));
    this.reset();
    if (outcome.ok) this.ctx.done();
  }
}

const splineCtrl: DrawToolModule<"splineCtrl"> = {
  id: "splineCtrl",
  glyph: "toolSplineCtrl",
  draws: true,
  order: 73,
  repeatable: true,
  toolbar: { group: "create", family: "curve" },
  create: (ctx) => new SplineCtrlTool(ctx),
};

export default splineCtrl;
