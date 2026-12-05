// The circle tool that touches three curves: pick three lines, circles or arcs; the circle that touches them all (the one nearest to the
// places that were clicked) is shown while the pointer moves over the third and made with the third click.
import type { SketchPreview } from "../../../viewport/sketch/types.ts";
import { TangentCircleTool } from "../tangent-circle-tool.ts";
import type { DrawToolModule, PromptId } from "../tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    circleTan3: true;
  }
  interface DrawPromptIds {
    circleTan3First: true;
    circleTan3Second: true;
    circleTan3Third: true;
  }
}

export class CircleTan3Tool extends TangentCircleTool {
  readonly id = "circleTan3" as const;
  protected readonly curves = 3;

  prompt(): PromptId {
    return this.anchors.length === 0 ? "circleTan3First" : this.anchors.length === 1 ? "circleTan3Second" : "circleTan3Third";
  }

  override preview(): SketchPreview | null {
    return this.previewOf(this.candidateFor(this.pickedWithHover()), []);
  }

  protected async commit(): Promise<void> {
    const picks = this.picks.slice(0, 3);
    if (picks.length !== 3) {
      this.reset();
      return;
    }
    const outcome = await this.ctx.run({ kind: "circleTan3" }, () =>
      this.ctx.editor.addShape("circle-tan", { targets: picks.map((p) => p.id), near: picks.map((p) => ({ x: p.at[0], y: p.at[1] })) }),
    );
    this.reset();
    if (outcome.ok) this.ctx.done();
  }
}

const circleTan3: DrawToolModule<"circleTan3"> = {
  id: "circleTan3",
  glyph: "toolCircle3T",
  draws: true,
  order: 34,
  repeatable: true,
  toolbar: { group: "create", family: "circle" },
  create: (ctx) => new CircleTan3Tool(ctx),
};

export default circleTan3;
