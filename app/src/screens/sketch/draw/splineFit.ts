// The fit point spline tool: click the points the curve is to pass through; a double click on the last one or Enter finishes the spline,
// Esc (or the right mouse button) drops it. The ends are natural (no bending there) until another curve holds them tangent.
import { fitPolyline, SplinePointsTool } from "../spline-points-tool.ts";
import type { P } from "../geometry.ts";
import type { DrawToolModule, PromptId } from "../tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    splineFit: true;
  }
  interface DrawPromptIds {
    splineFitFirst: true;
    splineFitNext: true;
  }
}

export class SplineFitTool extends SplinePointsTool {
  readonly id = "splineFit" as const;
  protected readonly minPoints = 2;

  prompt(): PromptId {
    return this.anchors.length === 0 ? "splineFitFirst" : "splineFitNext";
  }

  protected curve(points: readonly P[]): [number, number][] | null {
    return fitPolyline(points);
  }

  protected async commit(): Promise<void> {
    const points = this.anchors.map((a) => a.input);
    const outcome = await this.ctx.run({ kind: "splineFit" }, () => this.ctx.editor.addShape("spline", { kind: "fit", points }));
    this.reset();
    if (outcome.ok) this.ctx.done();
  }
}

const splineFit: DrawToolModule<"splineFit"> = {
  id: "splineFit",
  glyph: "toolSplineFit",
  draws: true,
  order: 72,
  repeatable: true,
  toolbar: { group: "create", family: "curve" },
  create: (ctx) => new SplineFitTool(ctx),
};

export default splineFit;
