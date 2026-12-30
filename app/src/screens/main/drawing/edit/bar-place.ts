// Where a small bar stands on the table: beside the thing it changes, on the side where it covers least. Pure functions, in pixels of the table.
import type { SceneBox } from "../../../../drawing/types.ts";
import type { SheetPlacement, Size } from "../sheet-view.ts";

const GAP = 10;
/** The bar keeps this distance from the edges of the table. */
const MARGIN = 8;
/** At the upper edge are the messages, at the lower one, in the middle, the buttons for moving and zooming the sheet. */
const HEAD = 44;
const NAVIGATION: Size = { width: 150, height: 60 };

export type BarSide = "above" | "below" | "right" | "left";

export interface BarSpot {
  readonly left: number;
  readonly top: number;
}

interface Area {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

const shared = (a: Area, b: Area): number => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

/**
 * Of the sides in `sides`, the best first, the one where the bar covers nothing of the thing. Where the table has no room for that it covers as little of it as it can. `box`: the
 * thing, in mm of the sheet. `others`: what should stay in sight too when there is a choice.
 */
export function placeBar(box: SceneBox, place: SheetPlacement, size: Size, bar: Size, sides: readonly BarSide[], others: readonly SceneBox[] = []): BarSpot {
  const areaOf = (b: SceneBox): Area => ({ x0: place.x + b.x * place.k, y0: place.y + b.y * place.k, x1: place.x + (b.x + b.width) * place.k, y1: place.y + (b.y + b.height) * place.k });
  const within = (value: number, most: number): number => Math.min(Math.max(value, MARGIN), Math.max(MARGIN, most));
  const own = areaOf(box), rest = others.map(areaOf);
  const furniture: Area[] = [
    { x0: 0, y0: 0, x1: size.width, y1: HEAD },
    { x0: (size.width - NAVIGATION.width) / 2, y0: size.height - NAVIGATION.height, x1: (size.width + NAVIGATION.width) / 2, y1: size.height },
  ];
  const middle = { left: (own.x0 + own.x1 - bar.width) / 2, top: (own.y0 + own.y1 - bar.height) / 2 };
  const wanted: Record<BarSide, BarSpot> = {
    above: { left: middle.left, top: own.y0 - GAP - bar.height },
    below: { left: middle.left, top: own.y1 + GAP },
    right: { left: own.x1 + GAP, top: middle.top },
    left: { left: own.x0 - GAP - bar.width, top: middle.top },
  };
  let best: { spot: BarSpot; cost: readonly number[] } | undefined;
  for (const side of sides) {
    const spot = { left: within(wanted[side].left, size.width - bar.width - MARGIN), top: within(wanted[side].top, size.height - bar.height - MARGIN) };
    const area = { x0: spot.left, y0: spot.top, x1: spot.left + bar.width, y1: spot.top + bar.height };
    const sum = (areas: readonly Area[]): number => areas.reduce((n, a) => n + shared(area, a), 0);
    // First the thing itself, then the messages and buttons, then the rest of the sheet.
    const cost = [shared(area, own), sum(furniture), sum(rest)];
    const at = best ? cost.findIndex((c, i) => Math.abs(c - best!.cost[i]!) > 0.5) : 0;
    if (!best || (at >= 0 && cost[at]! < best.cost[at]!)) best = { spot, cost };
  }
  return best?.spot ?? { left: MARGIN, top: MARGIN };
}
