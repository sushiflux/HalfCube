// Small builders for the marks of a scene. Pure functions.
import type { FlatCurve, FlatPoint } from "./curves.ts";
import { TEXT_HEIGHT } from "./paper.ts";
import { LINE_WIDTHS, type SceneBox, type SceneFill, type SceneOwner, type SceneStroke, type SceneText } from "./types.ts";

export const FRAME_OWNER: SceneOwner = { kind: "frame" };

export const lineCurve = (x1: number, y1: number, x2: number, y2: number): FlatCurve => ({ kind: "line", start: { x: x1, y: y1 }, end: { x: x2, y: y2 } });

export function boxCurves({ x, y, width, height }: SceneBox): FlatCurve[] {
  return [lineCurve(x, y, x + width, y), lineCurve(x + width, y, x + width, y + height), lineCurve(x + width, y + height, x, y + height), lineCurve(x, y + height, x, y)];
}

export const stroke = (owner: SceneOwner, curves: readonly FlatCurve[], width: number = LINE_WIDTHS.thin, dash?: readonly number[]): SceneStroke => ({
  kind: "stroke",
  owner,
  curves,
  width,
  ...(dash ? { dash } : {}),
});

export const fill = (owner: SceneOwner, points: readonly FlatPoint[]): SceneFill => ({ kind: "fill", owner, points });

export interface TextStyle {
  readonly height?: number;
  readonly anchor?: SceneText["anchor"];
  readonly bold?: boolean;
  readonly upright?: true | undefined;
}

export const text = (owner: SceneOwner, value: string, x: number, y: number, style: TextStyle = {}): SceneText => ({
  kind: "text",
  owner,
  text: value,
  at: { x, y },
  height: style.height ?? TEXT_HEIGHT,
  anchor: style.anchor ?? "start",
  bold: style.bold ?? false,
  ...(style.upright ? { upright: true } : {}),
});

/** A line with an arrowhead at each end, as the grain of a material is marked. */
export function doubleArrow(from: FlatPoint, to: FlatPoint): FlatCurve[] {
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  const d = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
  const head = (tip: FlatPoint, way: number): FlatCurve[] =>
    [1, -1].map((side) => lineCurve(tip.x, tip.y, tip.x + way * d.x * 2.2 - side * d.y * 1.2, tip.y + way * d.y * 2.2 + side * d.x * 1.2));
  return [lineCurve(from.x, from.y, to.x, to.y), ...head(from, 1), ...head(to, -1)];
}

export const SIGHT_DASH = [6, 1.3, 0.6, 1.3] as const;
