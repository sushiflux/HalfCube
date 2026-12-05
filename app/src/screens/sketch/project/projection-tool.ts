// The two projection tools of the sketch toolbar: "Projizieren" (tool project) and "Schnittmenge" (tool intersect). A click on a body
// edge or face in the 3D view (with the switch "Ganzer Körper": on a body) adds it as a source of the sketch's projections, at once and
// as ONE undo step per click; the tool stays active for the next pick (Esc or "select" ends it). Nothing is half made, so a right-click
// has nothing to cancel (E101) and Esc leaves the tool. The engine works out what each source gives (model/sketch-projections.ts).
import type { ProjectionTool as ProjectionToolId } from "../../../model/sketch-projections.ts";
import { BaseTool, type Pointer, type PromptId, type ToolContext, type ToolOption } from "../tool.ts";
import type { BodyPick } from "./body-pick.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    project: true;
    intersect: true;
  }
  interface DrawPromptIds {
    projectPick: true;
    projectPickBody: true;
    intersectPick: true;
    intersectPickBody: true;
    projectNoView: true;
  }
}

export class ProjectionPickTool extends BaseTool {
  readonly id: ProjectionToolId;
  private whole = false;
  private hovered: BodyPick | null = null;
  private working = false;

  constructor(ctx: ToolContext, id: ProjectionToolId) {
    super(ctx);
    this.id = id;
  }

  /** Every pick is made at once: nothing is ever half made. */
  inProgress(): boolean {
    return false;
  }

  prompt(): PromptId {
    if (!this.ctx.bodies || !this.ctx.editor.project) return "projectNoView";
    if (this.id === "project") return this.whole ? "projectPickBody" : "projectPick";
    return this.whole ? "intersectPickBody" : "intersectPick";
  }

  override options(): readonly ToolOption[] {
    return [
      {
        id: "wholeBody",
        checked: this.whole,
        set: (on) => {
          this.whole = on;
          this.setHovered(null);
        },
      },
    ];
  }

  reset(): void {
    this.setHovered(null);
  }

  override hover(pointer: Pointer): void {
    this.setHovered(this.ctx.bodies?.pick(pointer.x, pointer.y, this.whole ? "body" : "edgeOrFace") ?? null);
  }

  override async down(pointer: Pointer): Promise<void> {
    const project = this.ctx.editor.project?.bind(this.ctx.editor);
    if (this.working || this.ctx.editor.grouping || !project) return;
    const pick = this.ctx.bodies?.pick(pointer.x, pointer.y, this.whole ? "body" : "edgeOrFace") ?? null;
    if (!pick) return;
    this.working = true;
    try {
      await this.ctx.run({ kind: this.id }, () => project(this.id, [pick.source]));
    } finally {
      this.working = false;
    }
  }

  private setHovered(pick: BodyPick | null): void {
    if (sameRef(pick, this.hovered)) return;
    this.hovered = pick;
    this.ctx.bodies?.hover(pick);
  }
}

function sameRef(a: BodyPick | null, b: BodyPick | null): boolean {
  if (a === null || b === null) return a === b;
  return JSON.stringify(a.ref) === JSON.stringify(b.ref);
}
