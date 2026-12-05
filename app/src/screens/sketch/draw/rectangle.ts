// The rectangle tool: two opposite corners; the editor adds the four lines with horizontal and vertical constraints. The width
// and the height can be typed while the rubber band follows the pointer; they become dimensions of the first two edges.
import type { mm } from "../../../document/index.ts";
import type { SketchPreview } from "../../../viewport/sketch/types.ts";
import { liveRectangle } from "../field-layout.ts";
import { mid, type P } from "../geometry.ts";
import { anchorOf, type Anchor } from "../snap.ts";
import type { DrawToolModule, LiveField, PromptId } from "../tool.ts";
import { EPSILON_MM, TwoPointTool } from "../two-point-tool.ts";
import { TypedFields } from "../typed-fields.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    rectangle: true;
  }
  interface DrawPromptIds {
    rectangleStart: true;
    rectangleEnd: true;
  }
}

interface RectEnd {
  anchor: Anchor;
  width?: ReturnType<typeof mm>;
  height?: ReturnType<typeof mm>;
}

/** Two opposite corners; the editor adds the four lines with horizontal and vertical constraints. */
export class RectangleTool extends TwoPointTool {
  readonly id = "rectangle" as const;
  override readonly typed = new TypedFields(
    [
      { id: "width", kind: "length", sign: "positive" },
      { id: "height", kind: "length", sign: "positive" },
    ],
    () => this.ctx.settings?.(),
    () => this.ctx.scope?.(),
  );

  prompt(): PromptId {
    return this.start ? "rectangleEnd" : "rectangleStart";
  }

  private end(): RectEnd | null {
    const start = this.start;
    const cursor = this.cursor;
    if (!start || !cursor) return null;
    const s = start.at;
    const under = anchorOf(cursor, this.ctx.view());
    const width = this.typed.value("width");
    const height = this.typed.value("height");
    if (width || height) {
      const du = under.at[0] - s[0];
      const dv = under.at[1] - s[1];
      const w = width ? width.value : Math.abs(du);
      const h = height ? height.value : Math.abs(dv);
      if (!(w > EPSILON_MM) || !(h > EPSILON_MM)) return null;
      const at: P = [s[0] + (du < 0 ? -w : w), s[1] + (dv < 0 ? -h : h)];
      return { anchor: { kind: "free", input: { x: at[0], y: at[1] }, at }, ...(width ? { width } : {}), ...(height ? { height } : {}) };
    }
    if (Math.abs(under.at[0] - s[0]) < EPSILON_MM || Math.abs(under.at[1] - s[1]) < EPSILON_MM) return null;
    return { anchor: under };
  }

  override preview(): SketchPreview | null {
    const start = this.start;
    if (!start) return null;
    const end = this.end();
    const hints: NonNullable<SketchPreview["hints"]> = this.startHints();
    if (!end) return { points: [[start.at[0], start.at[1]]], hints };
    const [a, c] = [start.at, end.anchor.at];
    const b: [number, number] = [c[0], a[1]];
    const d: [number, number] = [a[0], c[1]];
    const A: [number, number] = [a[0], a[1]];
    const C: [number, number] = [c[0], c[1]];
    if (end.anchor.kind === "point" || end.anchor.kind === "origin") hints.push({ kind: "coincident", at: C });
    if (end.anchor.kind === "curve") hints.push({ kind: "onCurve", at: C });
    return {
      lines: [
        { a: A, b },
        { a: b, b: C },
        { a: C, b: d },
        { a: d, b: A },
      ],
      points: [A],
      hints,
    };
  }

  override liveFields(): LiveField[] {
    const start = this.start;
    if (!start) return [];
    const to = this.end()?.anchor.at ?? this.pointerAt() ?? start.at;
    const du = to[0] - start.at[0];
    const dv = to[1] - start.at[1];
    const centre = mid(start.at, to);
    // The width sits outside the edge through the start point, the height outside the edge through the opposite corner
    // (the same sides the dimensions of a typed rectangle get).
    const dims = liveRectangle(start.at, to);
    return [
      { id: "width", value: Math.abs(du), dim: dims.width, at: [centre[0], start.at[1]], away: [0, dv >= 0 ? -1 : 1] },
      { id: "height", value: Math.abs(dv), dim: dims.height, at: [to[0], centre[1]], away: [du >= 0 ? 1 : -1, 0] },
    ];
  }

  protected async commit(): Promise<void> {
    const start = this.start;
    const end = this.end();
    if (!start || !end) return;
    // The rectangle and the dimensions typed with it are ONE undo step: one group around the three edits. A
    // refused dimension leaves the rectangle (and the other dimension) standing; the step covers what went through.
    const ok = await this.ctx.editor.group(async () => {
      const outcome = await this.ctx.run({ kind: "rectangle" }, () => this.ctx.editor.addRectangle(start.input, end.anchor.input));
      this.typed.close();
      if (!outcome.ok) return false;
      // Typed sizes become dimensions of the first two edges (the editor adds the four lines last, in the order bottom
      // or top edge, right or left side, ...).
      const lines = this.ctx.view().lines;
      const base = lines.length - 4;
      const first = lines[base];
      const second = lines[base + 1];
      const offset = 24 / this.ctx.pxPerMm();
      if (end.width && first) {
        const above = end.anchor.at[1] < start.at[1] ? -1 : 1;
        const label = { x: (start.at[0] + end.anchor.at[0]) / 2, y: start.at[1] - above * offset };
        await this.ctx.run({ kind: "dimension", dimension: { dimKind: "distance", refs: [first.id], label, value: end.width } }, () =>
          this.ctx.editor.addDimension("distance", [first.id], end.width!, label),
        );
      }
      if (end.height && second) {
        const right = end.anchor.at[0] < start.at[0] ? -1 : 1;
        const label = { x: end.anchor.at[0] + right * offset, y: (start.at[1] + end.anchor.at[1]) / 2 };
        await this.ctx.run({ kind: "dimension", dimension: { dimKind: "distance", refs: [second.id], label, value: end.height } }, () =>
          this.ctx.editor.addDimension("distance", [second.id], end.height!, label),
        );
      }
      return true;
    });
    this.reset();
    if (ok) this.ctx.done();
  }
}

const rectangle: DrawToolModule<"rectangle"> = {
  id: "rectangle",
  key: "R",
  glyph: "toolRect",
  draws: true,
  order: 20,
  repeatable: true,
  toolbar: { group: "create", button: true },
  create: (ctx) => new RectangleTool(ctx),
};

export default rectangle;
