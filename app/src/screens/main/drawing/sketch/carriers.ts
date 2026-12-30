// Where a new sketch goes: on the view under the pointer, or on the paper. Pure functions, in mm of paper.
import { canCarrySketch } from "../../../../drawing/by-hand/sheet-sketch.ts";
import type { DrawingSheet } from "../../../../document/types.ts";
import type { FlatPoint } from "../../../../drawing/curves.ts";
import type { NoSketchReason, SceneBox, SheetScene } from "../../../../drawing/types.ts";

export interface Carrier {
  /** Null: the paper. */
  readonly view: string | null;
  readonly box: SceneBox;
}

/** The room between a view and the frame around it. */
const FRAME_ROOM = 2;

const grown = (b: SceneBox, by: number): SceneBox => ({ x: b.x - by, y: b.y - by, width: b.width + 2 * by, height: b.height + 2 * by });
const holds = (b: SceneBox, p: FlatPoint): boolean => p.x >= b.x && p.y >= b.y && p.x <= b.x + b.width && p.y <= b.y + b.height;
const meets = (a: SceneBox, b: SceneBox): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

export const paperCarrier = (scene: SheetScene): Carrier => ({ view: null, box: { x: 0, y: 0, width: scene.width, height: scene.height } });

/** The paper first, then every view that can carry a sketch, from left to right and from the top down: the order the keyboard goes through. */
export function carriersOf(sheet: DrawingSheet, scene: SheetScene): Carrier[] {
  const views = sheet.views.flatMap((view): Carrier[] => {
    const box = scene.views.get(view.id);
    return box && canCarrySketch(view, sheet.views).ok ? [{ view: view.id, box: grown(box, FRAME_ROOM) }] : [];
  });
  return [paperCarrier(scene), ...views.sort((a, b) => a.box.x - b.box.x || a.box.y - b.box.y)];
}

/** What a click there means. `refused`: the view under the pointer that cannot carry a sketch, so that the paper takes it. */
export function carrierAt(p: FlatPoint, sheet: DrawingSheet, scene: SheetScene): { readonly carrier: Carrier; readonly refused?: { readonly view: string; readonly reason: NoSketchReason } } {
  // Of views that lie over each other the smaller one is meant, such as a detail beside its view.
  const under = sheet.views
    .flatMap((view) => {
      const box = scene.views.get(view.id), room = box && grown(box, FRAME_ROOM);
      return room && holds(room, p) ? [{ view, box: room }] : [];
    })
    .sort((a, b) => a.box.width * a.box.height - b.box.width * b.box.height)[0];
  if (!under) return { carrier: paperCarrier(scene) };
  const can = canCarrySketch(under.view, sheet.views);
  return can.ok ? { carrier: { view: under.view.id, box: under.box } } : { carrier: paperCarrier(scene), refused: { view: under.view.id, reason: can.reason } };
}

/** What the name at the frame must not cover: the numbers and words of the sheet, and the views themselves. */
export const keptClear = (scene: SheetScene): SceneBox[] => [...[...scene.dimensions.values()].map((d) => d.box), ...(scene.clear ?? []), ...scene.fields.values(), ...scene.views.values()];

/**
 * Where the name of the carrier stands: at a corner of its frame, for a view outside of it and for the paper inside. The first corner where it covers nothing of `taken` and
 * stays on the paper; without one, the corner where it covers least.
 */
export function tagSpot(carrier: Carrier, tag: { readonly width: number; readonly height: number }, paper: { readonly width: number; readonly height: number }, taken: readonly SceneBox[]): FlatPoint {
  const { x, y, width, height } = carrier.box, right = x + width - tag.width, bottom = y + height;
  const spots: FlatPoint[] =
    carrier.view === null
      ? [{ x, y }, { x: right, y }, { x: x + (width - tag.width) / 2, y }, { x, y: bottom - tag.height }, { x: right, y: bottom - tag.height }]
      : [{ x, y: y - tag.height }, { x: right, y: y - tag.height }, { x, y: bottom }, { x: right, y: bottom }, { x: x - tag.width, y }, { x: x + width, y }, { x: x - tag.width, y: bottom - tag.height }, { x: x + width, y: bottom - tag.height }, { x, y }, { x: right, y }];
  let best = spots[0]!, least = Infinity;
  for (const spot of spots) {
    const box = { ...spot, ...tag };
    const off = box.x < 0 || box.y < 0 || box.x + box.width > paper.width + 1e-6 || box.y + box.height > paper.height + 1e-6;
    const cost = taken.filter((b) => meets(box, b)).length + (off ? 0.5 : 0);
    if (cost < least) [best, least] = [spot, cost];
    if (cost === 0) break;
  }
  return best;
}
