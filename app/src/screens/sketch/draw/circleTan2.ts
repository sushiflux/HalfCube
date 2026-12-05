// The circle tool that touches two curves with a given radius: pick two lines, circles or arcs, then set the radius with the pointer (the
// circle shown has the radius that fits the pointer: the mean of its distances to the two curves, so the circle's centre is where the pointer
// is) or type it. Of the circles that fit, the one whose touch points are nearest to the places clicked is made. The radius becomes the
// driving dimension of the circle when it was typed.
import { mm } from "../../../document/index.ts";
import type { Quantity } from "../../../document/types.ts";
import { distanceToTarget } from "../../../model/tangent-circles.ts";
import type { LiveDimension, SketchPreview } from "../../../viewport/sketch/types.ts";
import { length, sub, type P } from "../geometry.ts";
import { TangentCircleTool } from "../tangent-circle-tool.ts";
import type { DrawToolModule, LiveField, PromptId } from "../tool.ts";
import { EPSILON_MM } from "../two-point-tool.ts";
import { TypedFields } from "../typed-fields.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    circleTan2: true;
  }
  interface DrawPromptIds {
    circleTan2First: true;
    circleTan2Second: true;
    circleTan2Radius: true;
  }
}

export class CircleTan2Tool extends TangentCircleTool {
  readonly id = "circleTan2" as const;
  protected readonly curves = 2;
  override readonly typed = new TypedFields([{ id: "circleRadius", kind: "length", sign: "positive" }], () => this.ctx.settings?.(), () => this.ctx.scope?.());

  prompt(): PromptId {
    return this.anchors.length === 0 ? "circleTan2First" : this.anchors.length === 1 ? "circleTan2Second" : "circleTan2Radius";
  }

  /** The radius: the typed one, or the one that fits the pointer (the mean of its distances to the two curves). */
  private radius(): { value: number; typed?: Quantity } | null {
    const typed = this.typed.value("circleRadius");
    if (typed) return typed.value > EPSILON_MM ? { value: typed.value, typed } : null;
    const at = this.anchorAt(2)?.at;
    const targets = this.targetsOf(this.picks.slice(0, 2));
    if (!at || !targets || targets.length !== 2) return null;
    const value = (distanceToTarget(targets[0]!, at) + distanceToTarget(targets[1]!, at)) / 2;
    return value > EPSILON_MM ? { value } : null;
  }

  override preview(): SketchPreview | null {
    if (this.anchors.length < 2) return null;
    const radius = this.radius();
    return this.previewOf(radius ? this.candidateFor(this.picks.slice(0, 2), radius.value) : null, []);
  }

  override liveFields(): LiveField[] {
    if (this.anchors.length < 2) return [];
    const radius = this.radius();
    const candidate = radius ? this.candidateFor(this.picks.slice(0, 2), radius.value) : null;
    const pointer = this.pointerAt();
    const centre: P = candidate?.circle.center ?? pointer ?? [0, 0];
    const r = candidate?.circle.radius ?? radius?.value ?? 0;
    // The radius is measured from the centre towards the pointer (to the right while the pointer is on the centre).
    const v: P = pointer ? sub(pointer, centre) : [1, 0];
    const len = length(v);
    const dir: P = len > EPSILON_MM ? [v[0] / len, v[1] / len] : [1, 0];
    const end: P = [centre[0] + dir[0] * r, centre[1] + dir[1] * r];
    const dim: LiveDimension = { shape: "linear", a: [centre[0], centre[1]], b: [end[0], end[1]], n: [-dir[1], dir[0]], offsetPx: 24 };
    return [{ id: "circleRadius", value: r, dim, at: [centre[0] + (dir[0] * r) / 2, centre[1] + (dir[1] * r) / 2], away: [-dir[1], dir[0]], either: true }];
  }

  protected async commit(): Promise<void> {
    const picks = this.picks.slice(0, 2);
    const radius = this.radius();
    if (picks.length !== 2 || !radius) {
      // The pointer is on a curve (no radius) or a radius was not readable: the two curves stay picked.
      this.anchors = this.anchors.slice(0, 2);
      return;
    }
    const outcome = await this.ctx.run({ kind: "circleTan2" }, () =>
      this.ctx.editor.addShape("circle-tan", {
        targets: picks.map((p) => p.id),
        near: picks.map((p) => ({ x: p.at[0], y: p.at[1] })),
        radius: radius.typed ?? mm(radius.value),
        // Only a typed radius is a dimension; one that comes from the pointer sizes the circle and nothing more.
        dimension: radius.typed !== undefined,
      }),
    );
    this.typed.close();
    this.reset();
    if (outcome.ok) this.ctx.done();
  }
}

const circleTan2: DrawToolModule<"circleTan2"> = {
  id: "circleTan2",
  glyph: "toolCircle2T",
  draws: true,
  order: 33,
  repeatable: true,
  toolbar: { group: "create", family: "circle" },
  create: (ctx) => new CircleTan2Tool(ctx),
};

export default circleTan2;
