// The three point rectangle tool: the two ends of the first edge, then the width (how far the opposite edge lies from it). The rectangle may
// be turned to any angle. The length of the first edge and the width can be typed; they become dimensions of the first two sides. Enter with
// a typed length sets the second point that far from the first one (towards the pointer) and waits for the width; with both typed it makes
// the rectangle at once, on the side of the edge the pointer is on.
import type { Quantity } from "../../../document/types.ts";
import type { LiveDimension, SketchPreview } from "../../../viewport/sketch/types.ts";
import { liveLine } from "../field-layout.ts";
import { distance, length, mid, sub, type P } from "../geometry.ts";
import { MultiPointTool } from "../multi-point-tool.ts";
import type { Anchor } from "../snap.ts";
import type { DrawToolModule, LiveField, PromptId } from "../tool.ts";
import { EPSILON_MM } from "../two-point-tool.ts";
import { TypedFields } from "../typed-fields.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    rectangle3p: true;
  }
  interface DrawPromptIds {
    rectangle3pStart: true;
    rectangle3pEdge: true;
    rectangle3pWidth: true;
  }
}

/** The signed distance of the point from the line through a and b: positive on the left of the way from a to b. */
export function sideDistance(a: P, b: P, p: P): number {
  const d = sub(b, a);
  const len = length(d);
  return len > 0 ? (d[0] * (p[1] - a[1]) - d[1] * (p[0] - a[0])) / len : 0;
}

export class Rectangle3pTool extends MultiPointTool {
  readonly id = "rectangle3p" as const;
  protected readonly clicks = 3;
  override readonly typed = new TypedFields(
    [
      { id: "length", kind: "length", sign: "positive" },
      { id: "width", kind: "length", sign: "positive" },
    ],
    () => this.ctx.settings?.(),
    () => this.ctx.scope?.(),
  );

  prompt(): PromptId {
    return this.anchors.length === 0 ? "rectangle3pStart" : this.anchors.length === 1 ? "rectangle3pEdge" : "rectangle3pWidth";
  }

  /** The second point: the one set or the pointer, moved along its direction to the typed length when one is typed. */
  private second(): Anchor | null {
    const first = this.anchors[0];
    const raw = this.anchorAt(1);
    if (!first || !raw) return null;
    const typed = this.typed.value("length");
    if (!typed) return distance(first.at, raw.at) > EPSILON_MM ? raw : null;
    if (!(typed.value > EPSILON_MM)) return null;
    const dir = sub(raw.at, first.at);
    const len = length(dir);
    const unit: P = len > EPSILON_MM ? [dir[0] / len, dir[1] / len] : [1, 0];
    const at: P = [first.at[0] + unit[0] * typed.value, first.at[1] + unit[1] * typed.value];
    return { kind: "free", input: { x: at[0], y: at[1] }, at };
  }

  /** The signed width the pointer (or the typed width) stands for, with the quantity that was typed. */
  private width(): { value: number; typed?: Quantity } | null {
    const first = this.anchors[0];
    const second = this.second();
    const third = this.anchorAt(2) ?? this.pointerAnchor();
    if (!first || !second || !third) return null;
    const side = sideDistance(first.at, second.at, third.at);
    const typed = this.typed.value("width");
    if (typed) return typed.value > EPSILON_MM ? { value: side < 0 ? -typed.value : typed.value, typed } : null;
    return Math.abs(side) > EPSILON_MM ? { value: side } : null;
  }

  override preview(): SketchPreview | null {
    const first = this.anchors[0];
    if (!first) return null;
    const hints = this.anchorHints();
    const A: [number, number] = [first.at[0], first.at[1]];
    const second = this.second();
    if (!second) return { points: [A], hints };
    const B: [number, number] = [second.at[0], second.at[1]];
    const width = this.anchors.length >= 2 ? this.width() : null;
    if (!width) return { lines: [{ a: A, b: B }], points: this.anchors.length >= 2 ? [A, B] : [A], hints };
    const d = sub(B, A);
    const len = length(d);
    const n: P = [(-d[1] / len) * width.value, (d[0] / len) * width.value];
    const C: [number, number] = [B[0] + n[0], B[1] + n[1]];
    const D: [number, number] = [A[0] + n[0], A[1] + n[1]];
    return {
      lines: [
        { a: A, b: B },
        { a: B, b: C },
        { a: C, b: D },
        { a: D, b: A },
      ],
      points: [A, B],
      hints,
    };
  }

  override liveFields(): LiveField[] {
    const first = this.anchors[0];
    if (!first) return [];
    const to = this.second()?.at ?? this.pointerAt() ?? first.at;
    const v = sub(to, first.at);
    const len = length(v);
    const dir: P = len > EPSILON_MM ? [v[0] / len, v[1] / len] : [1, 0];
    const dims = liveLine(first.at, to, this.ctx.pxPerMm());
    const fields: LiveField[] = [{ id: "length", value: len, dim: dims.length, at: mid(first.at, to), away: [-dir[1], dir[0]], either: true }];
    if (this.anchors.length < 2) return fields;
    // The width beside the second edge, outside the rectangle.
    const side = this.width()?.value ?? sideDistance(first.at, to, this.pointerAt() ?? to);
    const end: P = [to[0] - dir[1] * side, to[1] + dir[0] * side];
    const dim: LiveDimension = { shape: "linear", a: [to[0], to[1]], b: [end[0], end[1]], n: [dir[0], dir[1]], offsetPx: 32 };
    fields.push({ id: "width", value: Math.abs(side), dim, at: mid(to, end), away: [dir[0], dir[1]] });
    return fields;
  }

  /** Enter with a typed length sets the second point; with the width typed as well (or on the second step) it makes the rectangle. */
  override async commitTyped(): Promise<void> {
    if (!this.typed.hasValues) return;
    if (this.anchors.length === 1) {
      if (!this.typed.value("length")) return;
      const second = this.second();
      if (!second) return;
      // The second point is now set; the typed length stays in its field and keeps applying to it.
      this.anchors = [...this.anchors, second];
      if (!this.typed.value("width")) return;
    }
    await super.commitTyped();
  }

  protected async commit(): Promise<void> {
    const first = this.anchors[0];
    const second = this.second();
    const width = this.width();
    if (!first || !second || !width) {
      // The pointer stands on the line of the first edge: no rectangle yet. The first edge stays.
      this.anchors = this.anchors.slice(0, 2);
      return;
    }
    const lengthValue = this.typed.value("length");
    const outcome = await this.ctx.run({ kind: "rectangle3p" }, () =>
      this.ctx.editor.addShape("rectangle3p", {
        a: first.input,
        b: second.input,
        width: width.value,
        ...(lengthValue ? { lengthValue } : {}),
        ...(width.typed ? { widthValue: width.typed } : {}),
      }),
    );
    this.typed.close();
    this.reset();
    if (outcome.ok) this.ctx.done();
  }
}

const rectangle3p: DrawToolModule<"rectangle3p"> = {
  id: "rectangle3p",
  glyph: "toolRect3P",
  draws: true,
  order: 21,
  repeatable: true,
  toolbar: { group: "create", family: "rectangle" },
  create: (ctx) => new Rectangle3pTool(ctx),
};

export default rectangle3p;
