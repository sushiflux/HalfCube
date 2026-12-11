// Where the card of the leader look stands. The card is as high as its words are, so its place cannot be worked out before it is drawn: the layer measures it and
// asks here for the place beside the measured line where it covers nothing the user needs to see (the line, its feet and numbers, the bars and panels over
// the view), keeps off the measured bodies where the view has room for that, and stays whole inside the view. Pure functions with no DOM, so they are tested in Node.
import type { Vec3 } from "../../engine/generated/protocol.ts";

export interface Pt {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CardPlaceInput {
  /** The view the card lives in, px. */
  view: { width: number; height: number };
  /** The size of the card, px. */
  size: { w: number; h: number };
  /** The place the card belongs to (the middle of the measured line, or the picked place); the card stands near it. */
  anchor: Pt;
  /** Boxes the card must not cover: bars, panels, the navigator, the marks of the drawing. */
  rects: readonly Rect[];
  /** Lines the card must not cover (the measured line, the legs of an angle). */
  segments: readonly { a: Pt; b: Pt }[];
  /** The screen boxes of the bodies that are picked or measured. The card keeps off them as far as the view has room: a box that cannot be avoided only costs, it never decides. */
  bodies?: readonly Rect[];
  /** The screen boxes of the other bodies: the next pick may be one of them, so the card keeps off them too, but this counts less than the picked ones. */
  others?: readonly Rect[];
  /** The place of the last time; it is kept while it still covers nothing, so the card does not jump about while the view turns. */
  previous?: Pt | undefined;
}

/** The room to the edge of the view and between the card and what it avoids, px. */
export const CARD_MARGIN = 8;
/** How far a line or a box is thought to reach beyond what is drawn, px (the line's width, a foot point's ring). */
export const AVOID_PAD = 8;
/**
 * What covering a whole body box costs, in px of distance from the anchor: a card moves this far to get out of a box that it would cover completely, and
 * the less of the card lies on the box, the less it costs. A box is the bounds of a body, so its corners are empty more often than not; that is why it
 * weighs less than a mark or a bar (10 000 each).
 */
const BODY_COST = 1500;
/** The same for a body that is not picked: the next click may well go there, but the card does not have to run far from its anchor for it. */
const OTHER_COST = 800;
/** How much more of the card may lie on a body than at the best place before the card leaves the place it has (a share of the card's area). */
const KEEP_SLACK = 0.05;
/** The step of the search over the view, px. */
const STEP = 16;
/** How far from its anchor a card is still kept at its old place, px. */
const KEEP_DISTANCE = 280;

const overlaps = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/** Whether the segment touches the box (Liang-Barsky clipping). */
export function segmentTouches(box: Rect, a: Pt, b: Pt): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const clip = (p: number, q: number): boolean => {
    if (p === 0) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  return clip(-dx, a.x - box.x) && clip(dx, box.x + box.w - a.x) && clip(-dy, a.y - box.y) && clip(dy, box.y + box.h - a.y);
}

/** How many things the card at `at` would cover. */
export function coveredBy(at: Pt, size: { w: number; h: number }, rects: readonly Rect[], segments: readonly { a: Pt; b: Pt }[]): number {
  const card: Rect = { x: at.x - AVOID_PAD / 2, y: at.y - AVOID_PAD / 2, w: size.w + AVOID_PAD, h: size.h + AVOID_PAD };
  let n = 0;
  for (const r of rects) if (overlaps(card, r)) n++;
  for (const s of segments) if (segmentTouches(card, s.a, s.b)) n++;
  return n;
}

/**
 * How much of the card lies on the boxes (0..1): for each box the larger of the share of the card on it and the share of the box under the card (a small body
 * that is covered completely counts fully, though it is a small part of the card), the largest of all boxes.
 */
export function bodyShare(at: Pt, size: { w: number; h: number }, boxes: readonly Rect[]): number {
  const area = size.w * size.h;
  if (area <= 0) return 0;
  let share = 0;
  for (const b of boxes) {
    const w = Math.min(at.x + size.w, b.x + b.w) - Math.max(at.x, b.x);
    const h = Math.min(at.y + size.h, b.y + b.h) - Math.max(at.y, b.y);
    if (w > 0 && h > 0) share = Math.max(share, (w * h) / area, (w * h) / (b.w * b.h));
  }
  return share;
}

/** The screen box of a body's bounds: the corners put through `project`, cut to the view; null when a corner cannot be drawn or the box lies outside the view. */
export function projectedBox(project: (p: Vec3) => Pt | null, bounds: { min: Vec3; max: Vec3 }, view: { width: number; height: number }): Rect | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const x of [bounds.min.x, bounds.max.x]) {
    for (const y of [bounds.min.y, bounds.max.y]) {
      for (const z of [bounds.min.z, bounds.max.z]) {
        const at = project({ x, y, z });
        if (!at) return null;
        x0 = Math.min(x0, at.x);
        y0 = Math.min(y0, at.y);
        x1 = Math.max(x1, at.x);
        y1 = Math.max(y1, at.y);
      }
    }
  }
  const left = Math.max(0, x0), top = Math.max(0, y0), right = Math.min(view.width, x1), bottom = Math.min(view.height, y1);
  return right > left && bottom > top ? { x: left, y: top, w: right - left, h: bottom - top } : null;
}

/** The point of the card nearest to `from`: where the leader line ends. */
export function nearestOnCard(at: Pt, size: { w: number; h: number }, from: Pt): Pt {
  return { x: Math.min(at.x + size.w, Math.max(at.x, from.x)), y: Math.min(at.y + size.h, Math.max(at.y, from.y)) };
}

/**
 * The top left of the card. It stands whole inside the view, covers nothing of what is to be avoided when the view has room for that, and is as near the anchor as
 * that allows; below and to the right of it is preferred (the chosen look shows the card there). When nothing is free the least covered place wins.
 */
export function placeCard(input: CardPlaceInput): Pt {
  const { view, size, anchor, rects, segments } = input;
  const bodies = input.bodies ?? [];
  const others = input.others ?? [];
  const minX = CARD_MARGIN;
  const minY = CARD_MARGIN;
  const maxX = Math.max(minX, view.width - size.w - CARD_MARGIN);
  const maxY = Math.max(minY, view.height - size.h - CARD_MARGIN);
  const inside = (p: Pt): Pt => ({ x: Math.min(maxX, Math.max(minX, p.x)), y: Math.min(maxY, Math.max(minY, p.y)) });
  const distance = (p: Pt): number => Math.hypot(nearestOnCard(p, size, anchor).x - anchor.x, nearestOnCard(p, size, anchor).y - anchor.y);

  let best: Pt = inside({ x: anchor.x + 40, y: anchor.y + 24 });
  let bestCost = Number.POSITIVE_INFINITY;
  const consider = (p: Pt) => {
    const at = inside(p);
    // What is covered counts far more than any distance, a body less (and by how much of the card lies on it); among the rest the nearest wins, and below the
    // anchor is slightly better than above it.
    const cost = coveredBy(at, size, rects, segments) * 10_000 + bodyShare(at, size, bodies) * BODY_COST + bodyShare(at, size, others) * OTHER_COST + distance(at) + (at.y + size.h / 2 < anchor.y ? 40 : 0);
    if (cost < bestCost) {
      bestCost = cost;
      best = at;
    }
  };
  // The places on a grid, and the places that touch something to be avoided: just beside every box and just above and below it. Where the free room between two
  // bars is only a few px wider than the card, no place of the grid lies inside it.
  const xs = new Set<number>([minX, maxX]);
  const ys = new Set<number>([minY, maxY]);
  for (let x = minX; x <= maxX; x += STEP) xs.add(x);
  for (let y = minY; y <= maxY; y += STEP) ys.add(y);
  const beside = AVOID_PAD / 2 + 0.5;
  for (const r of [...rects, ...bodies, ...others]) {
    xs.add(r.x + r.w + beside);
    xs.add(r.x - size.w - beside);
    ys.add(r.y + r.h + beside);
    ys.add(r.y - size.h - beside);
  }
  for (const y of ys) for (const x of xs) if (x >= minX && x <= maxX && y >= minY && y <= maxY) consider({ x, y });
  // The old place stays while it covers nothing, is near, and lies on the bodies not much more than the best place does (so the card does not jump about while the view turns).
  const kept = input.previous ? inside(input.previous) : undefined;
  if (kept && coveredBy(kept, size, rects, segments) === 0 && distance(kept) < KEEP_DISTANCE && bodyShare(kept, size, bodies) <= bodyShare(best, size, bodies) + KEEP_SLACK) return kept;
  return best;
}
