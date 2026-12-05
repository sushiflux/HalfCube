// The blend curve tool: click the first curve near the end that is to be joined, then the second curve near its end; a smooth curve (tangent to both) is
// made between the two ends at once, as ONE undo step. The end the click is nearer to is the one that is joined; it is marked while the pointer is on a
// curve. There is no value to type: the shape is set by the two tangents and the distance of the ends (two degrees of freedom stay, the user drags them).
// Esc and the right mouse button take back the first click and never leave the tool. The maths is model/fillet-math.ts, the edit the modification
// model/sketch-modify/blend.ts.
import { nearerEnd } from "../../../model/curve-cuts.ts";
import { curveGeometry } from "../../../model/curve-pieces.ts";
import { modifyRefusal } from "../../../model/curve-rewrite.ts";
import { blendSamples, endOutward, planBlend } from "../../../model/fillet-math.ts";
import { Invalid } from "../../../model/sketch-shape.ts";
import type { SketchHit, SketchPreview } from "../../../viewport/sketch/types.ts";
import { refusedOutcome } from "../corner-tool.ts";
import { sketchOfView } from "../transform-tool.ts";
import { BaseTool, modifyThrough, type DrawToolModule, type Pointer, type PromptId } from "../tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    blend: true;
  }
  interface DrawPromptIds {
    blendFirst: true;
    blendSecond: true;
  }
}

type End = "start" | "end";
interface Picked {
  curve: string;
  end: End;
}

/** The kinds of hit that are a curve (a closed one or a text is refused with its reason when the second click makes the blend). */
const BLEND_HITS: ReadonlySet<string> = new Set(["line", "arc", "ellipseArc", "spline", "conic", "circle", "ellipse", "text"]);

export class BlendTool extends BaseTool {
  readonly id = "blend" as const;
  private first: Picked | null = null;
  private hovered: Picked | null = null;
  private working = false;

  inProgress(): boolean {
    return this.first !== null;
  }

  prompt(): PromptId {
    return this.first ? "blendSecond" : "blendFirst";
  }

  reset(): void {
    this.first = null;
    this.hovered = null;
  }

  override highlight(): string[] {
    return [...new Set([...(this.first ? [this.first.curve] : []), ...(this.hovered ? [this.hovered.curve] : [])])];
  }

  /** The curve under the hit and the end of it the hit is nearer to; null for a hit that is no curve or a curve without ends. */
  private pickOf(hit: SketchHit | null): Picked | null {
    if (!hit || !BLEND_HITS.has(hit.kind) || !("id" in hit) || !("u" in hit)) return null;
    const g = curveGeometry(this.ctx.view(), hit.id);
    const end = g ? nearerEnd(g, [hit.u, hit.v]) : null;
    return end ? { curve: hit.id, end } : null;
  }

  /** The two picked ends as a plan, or null while the pair is no blend (the click that makes it says why). */
  private plan(a: Picked, b: Picked) {
    const view = this.ctx.view();
    const ga = curveGeometry(view, a.curve);
    const gb = curveGeometry(view, b.curve);
    if (!ga || !gb) return null;
    try {
      return planBlend({ geom: ga, end: a.end }, { geom: gb, end: b.end });
    } catch (e) {
      if (e instanceof Invalid) return null;
      throw e;
    }
  }

  override hover(pointer: Pointer): void {
    const p = this.pickOf(pointer.hit);
    this.hovered = p && !(this.first && p.curve === this.first.curve && p.end === this.first.end) ? p : null;
  }

  override preview(): SketchPreview | null {
    const view = this.ctx.view();
    const marks: [number, number][] = [];
    for (const p of [this.first, this.hovered]) {
      const g = p ? curveGeometry(view, p.curve) : null;
      if (p && g) {
        const at = endOutward(g, p.end).at;
        marks.push([at[0], at[1]]);
      }
    }
    const plan = this.first && this.hovered ? this.plan(this.first, this.hovered) : null;
    if (!plan) return marks.length > 0 ? { points: marks } : null;
    return { points: marks, polylines: [{ points: blendSamples(plan).map((q): [number, number] => [q[0], q[1]]) }] };
  }

  override async down(pointer: Pointer): Promise<void> {
    if (this.working) return;
    const view = this.ctx.view();
    const picked = this.pickOf(pointer.hit);
    const hit = pointer.hit;
    if (!picked) {
      // A click on a curve the tool cannot join (a text, a circle ...) says why; on empty space nothing happens.
      if (hit && BLEND_HITS.has(hit.kind) && "id" in hit) {
        const refusal = modifyRefusal(sketchOfView(view), hit.id) ?? new Invalid("A blend curve joins the ends of two open curves.", "blendNoEnds");
        await this.ctx.run({ kind: "blend" }, () => Promise.resolve(refusedOutcome(refusal)));
      }
      return;
    }
    if (!this.first) {
      this.first = picked;
      this.hovered = null;
      return;
    }
    if (picked.curve === this.first.curve && picked.end === this.first.end) return;
    const first = this.first;
    this.working = true;
    try {
      const outcome = await this.ctx.run({ kind: "blend" }, () =>
        modifyThrough(this.ctx, "blend", { a: first.curve, endA: first.end, b: picked.curve, endB: picked.end, ...(view.projected ? { projected: view.projected } : {}) }),
      );
      if (outcome.ok) {
        this.reset();
        this.ctx.done();
      }
    } finally {
      this.working = false;
    }
  }
}

const blend: DrawToolModule<"blend"> = {
  id: "blend",
  glyph: "toolBlend",
  draws: false,
  order: 225,
  repeatable: true,
  toolbar: { group: "modify", family: "offset" },
  create: (ctx) => new BlendTool(ctx),
};

export default blend;

