// Where the labels at the origin-axis ends go on the screen: pure placement, no DOM and no three.js (tested in Node). The component
// that draws them is viewport/OriginAxisLabels.tsx.

export type AxisName = "x" | "y" | "z";
export const axisNames: readonly AxisName[] = ["x", "y", "z"];
export type OriginLabelMode = "views" | "xyz";

/** How far from the origin the label sits, as a share of the view's zoom distance: where the axis line is still mostly solid (axis-style.ts fades it out between 0.1 and 0.4). */
export const LABEL_REACH = 0.2;
/** An axis shorter than this on the screen has no label: it points (almost) at the camera. */
export const MIN_AXIS_PX = 18;
export const TAG_HEIGHT = 20;
export const RING_SIZE = 22;
/** Estimated width of a tag for a word of `chars` letters at 12 px semi-bold (the layout needs it before the tag exists). */
export const tagWidth = (chars: number): number => Math.ceil(chars * 7 + 16);

export interface ScreenPoint {
  x: number;
  y: number;
}

export interface TagBox {
  /** Centre, in the layer's own coordinates. */
  cx: number;
  cy: number;
  w: number;
  h: number;
}

/**
 * Where the tag of one axis goes: a word tag is pushed out along the axis' screen direction until its edge touches the axis end,
 * a ring (X, Y, Z) is centred on it. Null when the axis is too short on the screen to read its direction.
 */
export function placeTag(origin: ScreenPoint, tip: ScreenPoint, kind: "tag" | "ring", chars: number): TagBox | null {
  const dx = tip.x - origin.x;
  const dy = tip.y - origin.y;
  const length = Math.hypot(dx, dy);
  if (!(length >= MIN_AXIS_PX)) return null;
  if (kind === "ring") return { cx: tip.x, cy: tip.y, w: RING_SIZE, h: RING_SIZE };
  const ux = dx / length;
  const uy = dy / length;
  const w = tagWidth(chars);
  const h = TAG_HEIGHT;
  const push = Math.min(Math.abs(ux) > 1e-6 ? w / 2 / Math.abs(ux) : Infinity, Math.abs(uy) > 1e-6 ? h / 2 / Math.abs(uy) : Infinity);
  return { cx: tip.x + ux * push, cy: tip.y + uy * push, w, h };
}

export const boxesOverlap = (a: { x: number; y: number; w: number; h: number }, b: { left: number; top: number; right: number; bottom: number }): boolean =>
  a.x < b.right && a.x + a.w > b.left && a.y < b.bottom && a.y + a.h > b.top;

/** Whether a tag lies completely inside a layer of this size. */
export const insideLayer = (box: TagBox, width: number, height: number): boolean => box.cx - box.w / 2 >= 0 && box.cy - box.h / 2 >= 0 && box.cx + box.w / 2 <= width && box.cy + box.h / 2 <= height;
