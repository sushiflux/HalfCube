// The mirror tool: choose what to mirror (select it first, or click it after starting the tool and click empty space), then click the
// line to mirror at. The editor makes the copies and ties each to its source with the symmetric constraint; the copies are laid at the
// exact mirror image already, so they do not jump. What lies on its own mirror image (a line across the mirror line, a circle centred on
// it, a symmetric arc or spline ...) gets no copy and no dependency, and what is a copy of a pattern is refused with a message that says
// so (mirror the source instead). Text cannot be mirrored (the editor says so).
import type { SketchPreview } from "../../../viewport/sketch/types.ts";
import type { Transform } from "../../../model/sketch-relations.ts";
import { previewCopies, RelationTool } from "../relation-tool.ts";
import type { DrawToolModule, Pointer, PromptId } from "../tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    mirror: true;
  }
  interface DrawPromptIds {
    mirrorChoose: true;
    mirrorLine: true;
  }
}

export class MirrorTool extends RelationTool {
  readonly id = "mirror" as const;

  prompt(): PromptId {
    return this.chosen ? "mirrorLine" : "mirrorChoose";
  }

  /** The line under the pointer that can be the mirror line: a line of the sketch that is not itself mirrored. */
  private axisUnder(pointer: Pointer | null): string | null {
    const hit = pointer?.hit;
    if (hit?.kind !== "line" || this.sources.includes(hit.id)) return null;
    return this.ctx.view().lines.some((l) => l.id === hit.id) ? hit.id : null;
  }

  override preview(): SketchPreview | null {
    if (!this.chosen) return null;
    const axis = this.axisUnder(this.cursor);
    if (axis === null) return null;
    const view = this.ctx.view();
    const line = view.lines.find((l) => l.id === axis)!;
    const a = view.points.find((p) => p.id === line.p1);
    const b = view.points.find((p) => p.id === line.p2);
    if (!a || !b || Math.hypot(b.x - a.x, b.y - a.y) < 1e-6) return null;
    const t: Transform = { kind: "mirror", a: [a.x, a.y], b: [b.x, b.y] };
    return { ...previewCopies(view, this.sources, [t], true), guides: [{ a: [a.x, a.y], b: [b.x, b.y] }] };
  }

  protected async pick(pointer: Pointer): Promise<void> {
    const axis = this.axisUnder(pointer);
    if (axis === null) return;
    const sources = [...this.sources];
    await this.applyAndLeave(() => this.ctx.run({ kind: "mirror" }, () => this.ctx.editor.addShape("mirror", { sources, axis })));
  }
}

const mirror: DrawToolModule<"mirror"> = {
  id: "mirror",
  glyph: "toolSketchMirror",
  draws: true,
  order: 90,
  repeatable: true,
  toolbar: { group: "create", family: "relation" },
  create: (ctx) => new MirrorTool(ctx),
};

export default mirror;
