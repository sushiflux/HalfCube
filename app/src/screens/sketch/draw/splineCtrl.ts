// The control point spline tool: click the poles that pull the curve (it starts at the first and ends at the last, cubic); a double click on
// the last one or Enter finishes the spline, Esc (or the right mouse button) drops it. The control polygon is shown dashed while drawing.
import { controlPolyline, SplinePointsTool } from "../spline-points-tool.ts";
import type { P } from "../geometry.ts";
import type { DrawToolModule, PromptId } from "../tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    splineCtrl: true;
  }
  interface DrawPromptIds {
    splineCtrlFirst: true;
    splineCtrlNext: true;
  }
}

export class SplineCtrlTool extends SplinePointsTool {
  readonly id = "splineCtrl" as const;
  protected readonly minPoints = 3;
  protected override readonly showsGuides = true;

  prompt(): PromptId {
    return this.anchors.length === 0 ? "splineCtrlFirst" : "splineCtrlNext";
  }

  protected curve(points: readonly P[]): [number, number][] | null {
    return controlPolyline(points);
  }

  protected async commit(): Promise<void> {
    const points = this.anchors.map((a) => a.input);
    const outcome = await this.ctx.run({ kind: "splineCtrl" }, () => this.ctx.editor.addShape("spline", { kind: "control", points }));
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
