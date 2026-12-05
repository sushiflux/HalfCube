// The made-up demo scenes of the figures and review pictures of the group "Modify": the plate of 60 x 40 x 10 mm with a boss of 24 mm (25 mm high in all) built
// through the program's own commands, a second body beside it, two tool bodies that overlap the plate, and the camera framed in the part of the 3D view that
// no dialog covers. Every name in the document is the program's own in the language of the window.
import type { Page } from "@playwright/test";
import { clientNow } from "./faces.ts";
import { mm, must, type V3 } from "./block4.ts";
import { FRONT_RIGHT, lookFrom, modelSettled } from "./block5.ts";

export interface Demo {
  plate: string;
  /** The second body beside the plate (20 x 20 x 30 mm, centre x = 90, y = 20), when the scene has it. */
  other?: string;
  /** The two tool bodies over the end of the plate, when the scene has them. */
  tools?: [string, string];
}

/** The plate with the boss as one body: a box, then a cylinder joined to it. */
export async function plateWithBoss(page: Page): Promise<Demo> {
  const plate = await must(page, "box.create", { plane: "xy", width: mm(60), depth: mm(40), height: mm(10), centerX: 30, centerY: 20 });
  await must(page, "cylinder.create", { plane: "xy", diameter: mm(24), height: mm(25), centerX: 30, centerY: 20, operation: "join", targets: [plate.body] });
  await modelSettled(page);
  return { plate: plate.body as string };
}

/** The plate with the boss and a second body, a block, beside it. */
export async function withOther(page: Page): Promise<Demo> {
  const demo = await plateWithBoss(page);
  const other = await must(page, "box.create", { plane: "xy", width: mm(20), depth: mm(20), height: mm(30), centerX: 90, centerY: 20 });
  await modelSettled(page);
  return { ...demo, other: other.body as string };
}

/** The plate with the boss and two flat blocks over its right end, to be joined to it. */
export async function withTools(page: Page): Promise<Demo> {
  const demo = await plateWithBoss(page);
  const a = await must(page, "box.create", { plane: "xy", width: mm(20), depth: mm(16), height: mm(15), centerX: 66, centerY: 8 });
  const b = await must(page, "box.create", { plane: "xy", width: mm(20), depth: mm(16), height: mm(15), centerX: 66, centerY: 32 });
  await modelSettled(page);
  return { ...demo, tools: [a.body as string, b.body as string] };
}

/** The corners of the plate and boss, the points the camera frames for a scene with only them. */
export const PLATE_BOX: V3[] = [[0, 0, 0], [60, 0, 0], [0, 40, 0], [60, 40, 0], [0, 0, 25], [60, 40, 25]];
/** The same with the second body. */
export const WITH_OTHER: V3[] = [...PLATE_BOX, [100, 30, 0], [80, 10, 30], [100, 30, 30]];
/** The same with the tool bodies. */
export const WITH_TOOLS: V3[] = [...PLATE_BOX, [76, 0, 15], [76, 40, 15]];

/** The part of the page (CSS px, 1280 x 800) a dialog does not cover and the navigator does not sit in. */
export const FREE = { x0: 700, x1: 1190, y0: 210, y1: 650 } as const;

/**
 * Frames the world points in the free part of the 3D view: the camera looks from the start view's direction, its distance and target are adjusted until the
 * points' bounding box on the screen fills about 90 % of the free part and sits in its middle.
 */
export async function frameIn(page: Page, points: readonly V3[], region: { x0: number; x1: number; y0: number; y1: number } = FREE): Promise<void> {
  const mean = (i: 0 | 1 | 2) => points.reduce((s, p) => s + p[i], 0) / points.length;
  let target: V3 = [mean(0), mean(1), mean(2)];
  let distance = 220;
  const dir = Math.hypot(...FRONT_RIGHT);
  const forward: V3 = [-FRONT_RIGHT[0] / dir, -FRONT_RIGHT[1] / dir, -FRONT_RIGHT[2] / dir];
  const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (a: V3): V3 => {
    const l = Math.hypot(...a);
    return [a[0] / l, a[1] / l, a[2] / l];
  };
  const right = unit(cross(forward, [0, 0, 1]));
  const up = cross(right, forward);
  for (let i = 0; i < 10; i++) {
    await lookFrom(page, target, FRONT_RIGHT, distance);
    const shown = await Promise.all(points.map((p) => clientNow(page, p)));
    const [minX, maxX] = [Math.min(...shown.map((p) => p.x)), Math.max(...shown.map((p) => p.x))];
    const [minY, maxY] = [Math.min(...shown.map((p) => p.y)), Math.max(...shown.map((p) => p.y))];
    const fit = Math.max((maxX - minX) / (region.x1 - region.x0), (maxY - minY) / (region.y1 - region.y0));
    const ex = (region.x0 + region.x1) / 2 - (minX + maxX) / 2;
    const ey = (region.y0 + region.y1) / 2 - (minY + maxY) / 2;
    if (fit <= 0.95 && fit >= 0.8 && Math.abs(ex) < 8 && Math.abs(ey) < 8) return;
    if (fit > 0.95 || fit < 0.8) distance *= fit / 0.88;
    const o = await clientNow(page, target);
    const r = await clientNow(page, [target[0] + right[0], target[1] + right[1], target[2] + right[2]]);
    const ppm = Math.hypot(r.x - o.x, r.y - o.y);
    if (ppm > 0.01) target = [target[0] - (right[0] * ex) / ppm + (up[0] * ey) / ppm, target[1] - (right[1] * ex) / ppm + (up[1] * ey) / ppm, target[2] - (right[2] * ex) / ppm + (up[2] * ey) / ppm];
  }
}

/** Pixels per mm across the line of sight at a world point of the view the camera has now (the direction to the right on the screen). */
export async function pixelsPerMmAcross(page: Page, at: V3): Promise<number> {
  const dir = Math.hypot(...FRONT_RIGHT);
  const forward: V3 = [-FRONT_RIGHT[0] / dir, -FRONT_RIGHT[1] / dir, -FRONT_RIGHT[2] / dir];
  const rx = forward[1] * 1 - forward[2] * 0;
  const ry = forward[2] * 0 - forward[0] * 1;
  const len = Math.hypot(rx, ry);
  const o = await clientNow(page, at);
  const r = await clientNow(page, [at[0] + rx / len, at[1] + ry / len, at[2]]);
  return Math.hypot(r.x - o.x, r.y - o.y);
}
