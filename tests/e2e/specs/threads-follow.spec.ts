// The cosmetic threads of tapped holes in the main window, with the real engine: the holes of a pattern, a mirror image and a moved copy have theirs, and
// they lie where the holes are after the body was moved. The view is compared with itself without threads, so every changed pixel is one of a thread: each
// has to lie on the open circle of a hole, and no hole may be without. Then a body that is moved or faded out for the moment takes its threads along.
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { computed, troubledSteps } from "../support/components.ts";
import { changedPixels, paneTarget, type CanvasShot } from "../support/edge-lines.ts";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { boxOn, documentWith } from "../support/inspect.ts";
import { reopenWithStored } from "../support/stored-document.ts";

type P = [number, number, number];
const mm = (value: number) => ({ value, unit: "mm" as const });
const common = { component: "root", name: "Schritt" };
const move = (id: string, body: string, to: P, copy: boolean) => ({
  ...common, id, type: "move", objects: [body], copy, transform: { kind: "translate", vector: { x: mm(to[0]), y: mm(to[1]), z: mm(to[2]) } },
});
/** A block with a tapped hole, the row of three made from it, its mirror image, a copy beside it; then the block itself is raised, twice. */
const threaded = () => documentWith([
  boxOn("f2", "Block", [50, 30], [100, 60, 30], { body: "b1" }),
  { ...common, id: "f5", type: "sketch", visible: false, plane: { kind: "bodyFace", face: { body: "b1", face: "f2:top" }, up: { x: 0, y: 1, z: 0 } }, sketch: { points: [{ id: "p1", x: 20, y: 20 }], lines: [], circles: [], constraints: [] } },
  {
    ...common, id: "f6", type: "hole", body: "b1", holeType: "simple", diameter: mm(6.75), depth: mm(20), placement: { kind: "points", points: [{ kind: "sketchPoint", sketch: "f5", point: "p1" }] },
    thread: { standard: "ISO metric", size: "M8", pitch: mm(1.25), diameter: mm(8), fit: "6H", length: mm(16) },
  },
  { ...common, id: "f7", type: "pattern", source: "steps", objects: ["f6"], layout: "rectangular", direction1: { kind: "originAxis", axis: "x" }, count1: { value: 3 }, distribution: "spacing", spacing1: mm(25), operation: "cut", body: "b1" },
  { ...common, id: "f8", type: "mirror", source: "bodies", objects: ["b1"], plane: { kind: "originPlane", plane: "xz" }, operation: "newBody", body: "b2" },
  move("f9", "b1", [120, 0, 0], true),
  move("f10", "b1", [0, 20, 15], false),
  move("f11", "b1", [-10, 0, 0], false),
], [{ id: "b1", name: "Block", createdBy: "f2" }, { id: "b2", name: "Spiegelbild", createdBy: "f8" }, { id: "b3", name: "Kopie", createdBy: "f9" }]);

const ROW = [20, 45, 70];
const HOLES: Record<string, P[]> = {
  moved: ROW.map((x): P => [x - 10, 40, 45]),
  mirrored: ROW.map((x): P => [x, -20, 30]),
  copied: ROW.map((x): P => [x + 120, 20, 30]),
};
const ring = ([x, y, z]: P): P[] => Array.from({ length: 72 }, (_, i): P => [x + 4 * Math.cos((i * Math.PI) / 36), y + 4 * Math.sin((i * Math.PI) / 36), z]);

type Hooks = { __halfcube: { viewport: {
  setCosmeticThreads(t: null): void; whenIdle(): Promise<void>; setView(v: unknown, animate: boolean): void; setGridVisible(on: boolean): void;
  setLivePlacements(p: ReadonlyMap<string, unknown> | null): void; setLiveFades(f: ReadonlyMap<string, number> | null): void;
} } };
const idle = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.whenIdle());

async function open(app: AppUnderTest): Promise<Page> {
  const page = await reopenWithStored(app, threaded(), "/index.html?screen=main&lang=en&theme=praezision&mode=light");
  await computed(page);
  expect(await troubledSteps(page)).toEqual([]);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __halfcube: { viewport: unknown } }).__halfcube.viewport !== null)).toBe(true);
  return page;
}

/** How much of each ring has changed, and the changed pixels that lie on none. */
async function compare(page: Page, without: CanvasShot, shown: CanvasShot, holes: P[]): Promise<{ seen: number[]; elsewhere: number }> {
  const { width, height, data } = shown.image;
  const changed = new Uint8Array(width * height);
  for (let i = 0; i < changed.length; i++) if ([0, 1, 2].some((c) => Math.abs(data[i * 4 + c]! - without.image.data[i * 4 + c]!) > 12)) changed[i] = 1;
  const near = new Uint8Array(changed.length);
  const seen: number[] = [];
  for (const at of holes) {
    const places = await paneTarget(page, 0).project(ring(at));
    let hit = 0;
    for (const p of places) {
      const x = Math.round((p!.x - shown.rect.left) * shown.scale), y = Math.round((p!.y - shown.rect.top) * shown.scale);
      let any = false;
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const k = (y + dy) * width + x + dx;
        near[k] = 1;
        if (Math.abs(dx) <= 2 && Math.abs(dy) <= 2 && changed[k]) any = true;
      }
      if (any) hit++;
    }
    seen.push(hit / places.length);
  }
  return { seen, elsewhere: changed.reduce((n, c, i) => n + (c && !near[i] ? 1 : 0), 0) };
}

test("the threads of a pattern, a mirror image, a copy and a moved body lie on their holes", async ({ app }) => {
  test.setTimeout(120_000);
  const page = await open(app);
  const look = async (change?: () => Promise<void>) => {
    await page.evaluate(() => {
      const v = (window as unknown as Hooks).__halfcube.viewport;
      v.setGridVisible(false);
      v.setView({ target: [95, 20, 30], azimuth: -1.2, elevation: 0.95, distance: 330, projection: "perspective" }, false);
    });
    await change?.();
    await idle(page);
    return paneTarget(page, 0).capture();
  };
  const shown = await look();
  await page.screenshot({ path: fileURLToPath(new URL("../../../_build/test-results/threads-follow.png", import.meta.url)) });

  // Raised for the moment by a drag, a joint or an animation; and faded out.
  const lifted = await look(() => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.setLivePlacements(new Map([["b3", { move: [0, -15, 10], turn: [0, 0, 0, 1] }]]))));
  const liftedWithout = await look(() => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.setCosmeticThreads(null)));
  const without = await look(() => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.setLivePlacements(null)));

  const all = Object.values(HOLES).flat();
  const still = await compare(page, without, shown, all);
  expect(changedPixels(without.image, shown.image, 12), "the threads are drawn").toBeGreaterThan(200);
  // Three quarters of a circle are drawn; what stands in front may hide a little.
  expect(still.seen.filter((s) => s < 0.65), `the share of each circle that is drawn: ${still.seen.map((s) => s.toFixed(2)).join(" ")}`).toEqual([]);
  expect(still.elsewhere, "pixels of threads that lie on no hole").toBe(0);

  const raised = await compare(page, liftedWithout, lifted, [...HOLES.moved!, ...HOLES.mirrored!, ...HOLES.copied!.map(([x, y, z]): P => [x, y - 15, z + 10])]);
  expect(raised.seen.filter((s) => s < 0.65)).toEqual([]);
  expect(raised.elsewhere, "pixels of threads left behind by the body that was raised").toBe(0);
  expect(app.errors).toEqual([]);
});

test("a body that is faded out takes its threads with it", async ({ app }) => {
  test.setTimeout(120_000);
  const page = await open(app);
  const shoot = async (threads: boolean) => {
    if (!threads) await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.setCosmeticThreads(null));
    await idle(page);
    return paneTarget(page, 0).capture();
  };
  await page.evaluate(() => {
    const v = (window as unknown as Hooks).__halfcube.viewport;
    v.setGridVisible(false);
    v.setView({ target: [95, 20, 30], azimuth: -1.2, elevation: 0.95, distance: 330, projection: "perspective" }, false);
    v.setLiveFades(new Map([["b1", 0], ["b3", 0]]));
  });
  const { seen, elsewhere } = await compare(page, ...await (async (): Promise<[CanvasShot, CanvasShot]> => {
    const shown = await shoot(true);
    return [await shoot(false), shown];
  })(), HOLES.mirrored!);
  expect(seen.filter((s) => s < 0.65)).toEqual([]);
  expect(elsewhere, "pixels of threads whose body is not seen").toBe(0);
  expect(app.errors).toEqual([]);
});
