// Sketch drawing never snaps to the grid (app/src/screens/sketch/snap.ts: "the grid is only a display aid"): a click a few pixels off a grid crossing, with no
// geometry nearby, is stored where the pointer is, not on the crossing. Checked with the line tool (both ends) and the circle tool (the centre) at two
// zoom levels, which have different grid spacings (app/src/viewport/grid-math.ts). The real mouse, the real sketch layer, the real engine.
import type { Page } from "@playwright/test";
import { gridLevels } from "../../../app/src/viewport/grid-math.ts";
import { expect, test } from "../support/fixtures.ts";
import { at, chooseTool, click, openSketch, pxPerMm, readView, settled } from "../support/sketch-drive.ts";

interface Pose {
  target: [number, number, number];
  eye: [number, number, number];
}
interface View {
  __halfcube: { viewport: { getCameraPose(): Pose; setCameraPose(pose: Pose & Record<string, unknown>, animate: boolean): void } };
}

/** Zooms by moving the eye along the line of sight (factor < 1 is closer), without animation. */
async function zoomBy(page: Page, factor: number): Promise<void> {
  await page.evaluate((f) => {
    const vp = (window as unknown as View).__halfcube.viewport;
    const pose = vp.getCameraPose();
    const eye = pose.eye.map((e, i) => pose.target[i]! + (e - pose.target[i]!) * f) as Pose["eye"];
    vp.setCameraPose({ ...pose, eye }, false);
  }, factor);
  await settled(page);
}

/** The spacing of the finest grid level that is drawn fully (its lines at least 36 px apart) at this zoom, and its pixels. */
function gridAt(ppm: number): { spacing: number; px: number } {
  const level = gridLevels(ppm).find((l) => l.opacity >= 0.99)!;
  return { spacing: level.spacing, px: level.spacing * ppm };
}

const OFFSET_PX = { dx: 4, dy: -3 };

/** Where the stored point must be: the grid crossing plus the pointer's offset, in mm (u right, v up). */
const expected = (crossing: [number, number], ppm: number): [number, number] => [crossing[0] + OFFSET_PX.dx / ppm, crossing[1] - OFFSET_PX.dy / ppm];

const REAL_ZOOMS = [1, 0.2] as const;

for (const factor of REAL_ZOOMS) {
  test(`the line tool and the circle tool store the clicked place and not the nearest grid crossing (view distance x ${factor})`, async ({ app }) => {
    test.setTimeout(120_000);
    const page = await openSketch(app);
    if (factor !== 1) await zoomBy(page, factor);
    const ppm = await pxPerMm(page);
    const grid = gridAt(ppm);
    expect(grid.px, "precondition: the grid's crossings are far enough apart for a click 5 px off to be nearest to one").toBeGreaterThan(30);
    const dist = Math.hypot(OFFSET_PX.dx, OFFSET_PX.dy);
    expect(dist, "the click is off the crossing").toBeGreaterThan(4.5);

    const s = grid.spacing;
    const a: [number, number] = [s, s];
    const b: [number, number] = [3 * s, 2 * s];
    await chooseTool(page, "line");
    for (const crossing of [a, b]) {
      const p = await at(page, crossing[0], crossing[1], OFFSET_PX.dx, OFFSET_PX.dy);
      await click(page, p);
    }
    await expect.poll(async () => (await readView(page)).lines.length).toBe(1);
    // Esc ends the chain (the line tool goes on from the last end otherwise).
    await page.keyboard.press("Escape");

    const c: [number, number] = [-2 * s, 2 * s];
    await chooseTool(page, "circle");
    await click(page, await at(page, c[0], c[1], OFFSET_PX.dx, OFFSET_PX.dy));
    await click(page, await at(page, c[0], c[1], 90, 0));
    await expect.poll(async () => (await readView(page)).circles.length).toBe(1);

    const view = await readView(page);
    const line = view.lines[0]!;
    const pts = [view.points.find((p) => p.id === line.p1)!, view.points.find((p) => p.id === line.p2)!];
    const tolerance = 1 / ppm;
    const wanted = [expected(a, ppm), expected(b, ppm)];
    // The line's ends are in the order of the clicks (the first one is p1); both must be where the pointer was.
    for (const [i, p] of pts.entries()) {
      expect(Math.hypot(p.x - wanted[i]![0], p.y - wanted[i]![1]), `end ${i + 1} of the line is where the pointer was (within 1 px = ${tolerance.toFixed(4)} mm)`).toBeLessThan(tolerance);
      const crossing = i === 0 ? a : b;
      expect(Math.hypot(p.x - crossing[0], p.y - crossing[1]) * ppm, `end ${i + 1} is not on the grid crossing`).toBeGreaterThan(3);
    }
    const centre = view.points.find((p) => p.id === view.circles[0]!.center)!;
    const want = expected(c, ppm);
    expect(Math.hypot(centre.x - want[0], centre.y - want[1]), "the circle's centre is where the pointer was").toBeLessThan(tolerance);
    expect(Math.hypot(centre.x - c[0], centre.y - c[1]) * ppm, "the centre is not on the grid crossing").toBeGreaterThan(3);
    // None of the stored coordinates is a multiple of the finest visible grid step (the offsets are not).
    for (const p of [...pts, centre]) {
      const off = (v: number) => Math.abs(v / s - Math.round(v / s)) * s * ppm;
      expect(Math.max(off(p.x), off(p.y)), "at least one coordinate is off the grid lines by pixels").toBeGreaterThan(2.5);
    }
    expect(app.errors).toEqual([]);
  });
}
