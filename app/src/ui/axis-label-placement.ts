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

/** A tag may move outward along its axis, from LABEL_REACH to this multiple of it (0.4 of the zoom distance: where axis-style.ts has faded the axis out). */
export const LABEL_SEARCH_END = 2;
/** The positions tried between the start and the end of the search (the start included). */
export const LABEL_SEARCH_STEPS = 8;
/** Pixels a tag keeps clear of a body, and the largest gap between two points where a body is looked for inside the tag's box. */
export const BODY_CLEARANCE = 3;
export const BODY_SAMPLE_SPACING = 18;

/** The distance from the origin of step `step` (0 is LABEL_REACH, LABEL_SEARCH_STEPS is LABEL_SEARCH_END times it), as a share of the zoom distance. */
export const reachAtStep = (step: number): number => LABEL_REACH * (1 + ((LABEL_SEARCH_END - 1) * step) / LABEL_SEARCH_STEPS);

/** Points over a box grown by `pad` on every side, at most `spacing` apart, corners and edges included: where a body must not be for the tag to clear it. */
export function boxSamples(box: TagBox, pad = BODY_CLEARANCE, spacing = BODY_SAMPLE_SPACING): ScreenPoint[] {
  const left = box.cx - box.w / 2 - pad;
  const top = box.cy - box.h / 2 - pad;
  const width = box.w + pad * 2;
  const height = box.h + pad * 2;
  const columns = Math.max(1, Math.ceil(width / spacing));
  const rows = Math.max(1, Math.ceil(height / spacing));
  const points: ScreenPoint[] = [];
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= columns; c++) points.push({ x: left + (width * c) / columns, y: top + (height * r) / rows });
  return points;
}

/**
 * The tag of an axis moved outward, step by step, until it lies over no body: the first position (`candidate(step)`, a tag box or null when the
 * axis cannot carry one there) for which `covered` says no. Null when every position is over a body, or a position has no tag at all.
 */
export function firstClearTag(candidate: (step: number) => TagBox | null, covered: (box: TagBox) => boolean): TagBox | null {
  for (let step = 0; step <= LABEL_SEARCH_STEPS; step++) {
    const box = candidate(step);
    if (!box) return null;
    if (!covered(box)) return box;
  }
  return null;
}
