// The centre rectangle tool: the centre first, then one corner; the rectangle spreads evenly round the centre. The width and the height
// (of the whole rectangle) can be typed while the rubber band follows the pointer; they become dimensions of the first two sides.
import type { Quantity } from "../../../document/types.ts";
import type { SketchPreview } from "../../../viewport/sketch/types.ts";
import { liveRectangle } from "../field-layout.ts";
import type { P } from "../geometry.ts";
import { MultiPointTool } from "../multi-point-tool.ts";
import type { Anchor } from "../snap.ts";
import type { DrawToolModule, LiveField, PromptId } from "../tool.ts";
import { EPSILON_MM } from "../two-point-tool.ts";
import { TypedFields } from "../typed-fields.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    rectangleCenter: true;
  }
  interface DrawPromptIds {
    rectangleCenterStart: true;
    rectangleCenterCorner: true;
  }
}

/** The corner the pointer and the typed sizes stand for, and what was typed. */
interface Corner {
  anchor: Anchor;
  width?: Quantity;
  height?: Quantity;
}

export class RectangleCenterTool extends MultiPointTool {
  readonly id = "rectangleCenter" as const;
  protected readonly clicks = 2;
  override readonly typed = new TypedFields(
    [
      { id: "width", kind: "length", sign: "positive" },
      { id: "height", kind: "length", sign: "positive" },
    ],
    () => this.ctx.settings?.(),
    () => this.ctx.scope?.(),
  );

  prompt(): PromptId {
    return this.anchors.length > 0 ? "rectangleCenterCorner" : "rectangleCenterStart";
  }

  /** The corner: the set or hovered point, or, with typed sizes, the point those sizes make in the quadrant the pointer is in. */
  private corner(): Corner | null {
    const centre = this.anchors[0];
    const set = this.anchorAt(1);
    if (!centre || !set) return null;
    const c = centre.at;
    const width = this.typed.value("width");
    const height = this.typed.value("height");
    const du = set.at[0] - c[0];
    const dv = set.at[1] - c[1];
    if (width || height) {
      // The typed value is the whole size: the corner lies half of it from the centre; the other size comes from the pointer.
      const w = width ? width.value : 2 * Math.abs(du);
      const h = height ? height.value : 2 * Math.abs(dv);
      if (!(w > EPSILON_MM) || !(h > EPSILON_MM)) return null;
      const at: P = [c[0] + (du < 0 ? -w / 2 : w / 2), c[1] + (dv < 0 ? -h / 2 : h / 2)];
      return { anchor: { kind: "free", input: { x: at[0], y: at[1] }, at }, ...(width ? { width } : {}), ...(height ? { height } : {}) };
    }
    if (Math.abs(du) < EPSILON_MM || Math.abs(dv) < EPSILON_MM) return null;
    return { anchor: set };
  }

  override preview(): SketchPreview | null {
    const centre = this.anchors[0];
    if (!centre) return null;
    const hints = this.anchorHints();
    const c: [number, number] = [centre.at[0], centre.at[1]];
    const corner = this.corner();
    if (!corner) return { points: [c], hints };
    const to = corner.anchor.at;
    const a: [number, number] = [2 * c[0] - to[0], 2 * c[1] - to[1]];
    const C: [number, number] = [to[0], to[1]];
    const b: [number, number] = [C[0], a[1]];
    const d: [number, number] = [a[0], C[1]];
    if (corner.anchor.kind === "point" || corner.anchor.kind === "origin") hints.push({ kind: "coincident", at: C });
    if (corner.anchor.kind === "curve") hints.push({ kind: "onCurve", at: C });
    return {
      lines: [
        { a, b },
        { a: b, b: C },
        { a: C, b: d },
        { a: d, b: a },
        { a, b: C, construction: true },
      ],
      points: [c],
      hints,
    };
  }

  override liveFields(): LiveField[] {
    const centre = this.anchors[0];
    if (!centre) return [];
    const to = this.corner()?.anchor.at ?? this.pointerAt() ?? centre.at;
    const from: P = [2 * centre.at[0] - to[0], 2 * centre.at[1] - to[1]];
    const du = to[0] - from[0];
    const dv = to[1] - from[1];
    const dims = liveRectangle(from, to);
    const middle: P = [centre.at[0], centre.at[1]];
    return [
      { id: "width", value: Math.abs(du), dim: dims.width, at: [middle[0], from[1]], away: [0, dv >= 0 ? -1 : 1] },
      { id: "height", value: Math.abs(dv), dim: dims.height, at: [to[0], middle[1]], away: [du >= 0 ? 1 : -1, 0] },
    ];
  }

  protected async commit(): Promise<void> {
    const centre = this.anchors[0];
    const corner = this.corner();
    if (!centre || !corner) {
      // The pointer stands on the centre's row or column: no rectangle. The centre stays set.
      this.anchors = this.anchors.slice(0, 1);
      return;
    }
    const outcome = await this.ctx.run({ kind: "rectangleCenter" }, () =>
      this.ctx.editor.addShape("rectangle-center", { center: centre.input, corner: corner.anchor.input, ...(corner.width ? { width: corner.width } : {}), ...(corner.height ? { height: corner.height } : {}) }),
    );
    this.typed.close();
    this.reset();
    if (outcome.ok) this.ctx.done();
  }
}

const rectangleCenter: DrawToolModule<"rectangleCenter"> = {
  id: "rectangleCenter",
  glyph: "toolRectCenter",
  draws: true,
  order: 22,
  repeatable: true,
  toolbar: { group: "create", family: "rectangle" },
  create: (ctx) => new RectangleCenterTool(ctx),
};

export default rectangleCenter;
