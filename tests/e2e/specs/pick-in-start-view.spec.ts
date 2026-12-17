// Three commands that take their objects from clicks in the 3D view (rib, coordinate system, split by silhouette), used as a person does right after a first
// start: the program's own start view (orthographic), the real mouse, at 1440 x 900 and in the smallest window the program allows (960 x 600). The dialog,
// the axis navigator and the bars lie over the view; what they cover is brought out with a drag of the middle button, nothing else. Each command has to end
// with its step in the timeline. The test hooks only tell where a thing is on the screen, they never move the camera. The scenes with a sketch are seen
// straight onto the sketch plane (the view a sketch leaves behind): there every edge of a box covers the one behind it exactly, and the one in front counts.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { mm, must, openFromMenu, snapshot, type V3 } from "../support/block4.ts";
import { modelSettled, openModify } from "../support/block5.ts";
import { plateWithBoss } from "../support/block5-scenes.ts";
import { along, boxEdge, buildScene, clickThe, cylinderRim, edgeOf, foundAt, rimOf, startSystem, type Target } from "../support/construction-more.ts";
import { cameraSettled, clientNow } from "../support/faces.ts";

const SIZES = [
  { width: 1440, height: 900 },
  { width: 960, height: 600 },
] as const;

/** The step types of the timeline, in order. */
const types = async (page: Page): Promise<string[]> => (await snapshot(page)).timeline.map((f) => f.type as string);

/** The place of the 3D view farthest away from everything that lies over it (dialog, hint, navigator, bars): where a person would bring the thing. */
const freePlace = (page: Page): Promise<{ x: number; y: number; room: number }> =>
  page.evaluate(() => {
    const STEP = 10;
    const view = document.querySelector("[data-testid='viewport-host']")!.getBoundingClientRect();
    const free: { x: number; y: number }[] = [];
    const covered: { x: number; y: number }[] = [];
    for (let x = view.left - STEP / 2; x < view.right + STEP; x += STEP) {
      for (let y = view.top - STEP / 2; y < view.bottom + STEP; y += STEP) (document.elementFromPoint(x, y) instanceof HTMLCanvasElement ? free : covered).push({ x, y });
    }
    let best = { x: 0, y: 0, room: 0 };
    for (const f of free) {
      const room = Math.min(...covered.map((c) => Math.hypot(c.x - f.x, c.y - f.y)));
      if (room > best.room) best = { ...f, room };
    }
    return best;
  });

/**
 * Clicks the thing, after bringing it into the free part of the view with a drag of the middle button when the dialog or another control covers it. A
 * few tries, like a person; then it fails with what was found at every place.
 */
async function reachAndClick(page: Page, want: Target, candidates: readonly V3[]): Promise<void> {
  const wanted = async (): Promise<boolean> => {
    for (const p of candidates) {
      const found = await foundAt(page, await clientNow(page, p));
      if (found?.kind === want.kind && (want.name === undefined || found.name === want.name) && (want.step === undefined || found.step === want.step)) return true;
    }
    return false;
  };
  for (let attempt = 0; attempt < 4 && !(await wanted()); attempt++) {
    const free = await freePlace(page);
    expect(free.room, "the 3D view has a free place to aim at (px to the nearest control)").toBeGreaterThan(25);
    const thing = await clientNow(page, candidates[(attempt * 2) % candidates.length]!);
    await page.mouse.move(free.x, free.y);
    await page.mouse.down({ button: "middle" });
    await page.mouse.move(2 * free.x - thing.x, 2 * free.y - thing.y, { steps: 8 });
    await page.mouse.up({ button: "middle" });
    await cameraSettled(page);
  }
  await clickThe(page, want, candidates);
}

for (const size of SIZES) {
  test.describe(`start view, ${size.width} x ${size.height}`, () => {
    test.beforeEach(async ({ app }) => {
      const { page } = app;
      await page.setViewportSize(size);
      // No projection is asked for: the program starts with its default.
      await app.open("?screen=main&lang=de");
      await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
      await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
      await expect.poll(() => page.evaluate(() => Boolean((window as unknown as { __halfcube?: { viewport?: unknown } }).__halfcube?.viewport)), { timeout: 30_000 }).toBe(true);
      expect(await page.evaluate(() => (window as unknown as { __halfcube: { viewport: { getCameraPose(): { projection: string } } } }).__halfcube.viewport.getCameraPose().projection)).toBe("orthographic");
    });
    test.afterEach(({ app }) => expect(app.errors).toEqual([]));

    test("a rib from a sketch line", async ({ app }) => {
      const { page } = app;
      // The plate with an upright block at its left end, and an upright sketch through the middle of both: a slanted line from the block down to the plate.
      const plate = await must(page, "box.create", { plane: "xy", width: mm(60), depth: mm(40), height: mm(10), centerX: 30, centerY: 20 });
      await must(page, "box.create", { plane: "xy", width: mm(10), depth: mm(40), height: mm(40), centerX: 5, centerY: 20, operation: "join", targets: [plate.body] });
      const level = await must(page, "constructionPlane.create", { kind: "offset", plane: { kind: "originPlane", plane: "xz" }, distance: mm(-20) });
      await must(page, "sketch.create", { constructionPlane: level.feature });
      await must(page, "sketch.line.add", { start: { x: 10, y: 35 }, end: { x: 50, y: 10 } });
      await must(page, "sketch.finish", {});
      await modelSettled(page);
      await page.getByTestId("nav-fit").click();
      await cameraSettled(page);
      await openFromMenu(page, "create", "rib");
      await expect(page.getByTestId("rib-dialog")).toBeVisible();
      await reachAndClick(page, { kind: "sketch" }, along([10, 20, 35], [50, 20, 10]));
      await expect(page.getByTestId("rib-curves")).not.toContainText("Keine");
      await expect(page.getByTestId("rib-ok")).toBeEnabled({ timeout: 30_000 });
      await page.getByTestId("rib-ok").click();
      await expect(page.getByTestId("rib-dialog")).toHaveCount(0);
      expect((await types(page)).at(-1)).toBe("rib");
    });

    test("a coordinate system from a circle and two edges", async ({ app }) => {
      const { page } = app;
      const scene = await buildScene(page);
      await page.getByTestId("nav-fit").click();
      await cameraSettled(page);
      await startSystem(page);
      await reachAndClick(page, rimOf(scene), cylinderRim());
      await reachAndClick(page, edgeOf(scene, "top-front"), boxEdge.topFront());
      await reachAndClick(page, edgeOf(scene, "top-left"), boxEdge.topLeft());
      for (const key of ["origin", "xAxis", "secondAxis"]) await expect(page.getByTestId(`coordinate-system-${key}`), key).toHaveAttribute("data-chosen", "true");
      await expect(page.getByTestId("coordinate-system-ok")).toBeEnabled({ timeout: 30_000 });
      await page.getByTestId("coordinate-system-ok").click();
      await expect(page.getByTestId("coordinate-system-dialog")).toHaveCount(0);
      expect((await types(page)).at(-1)).toBe("coordinateSystem");
    });

    test("a face split along its silhouette, seen along the X axis", async ({ app }) => {
      const { page } = app;
      await plateWithBoss(page);
      await page.getByTestId("nav-fit").click();
      await cameraSettled(page);
      await openModify(page, "splitSilhouette");
      await expect(page.getByTestId("splitSilhouette-dialog")).toBeVisible();
      const side = [-60, -45, -75, -30].flatMap((a) => [17, 21, 13].map((z): V3 => [30 + 12 * Math.cos((a * Math.PI) / 180), 20 + 12 * Math.sin((a * Math.PI) / 180), z]));
      await reachAndClick(page, { kind: "face" }, side);
      await page.getByTestId("splitSilhouette-direction").click();
      await reachAndClick(page, { kind: "construction", step: "origin:x" }, [-4, -6, -8, -10, -3].map((x): V3 => [x, 0, 0]));
      await expect(page.getByTestId("splitSilhouette-ok")).toBeEnabled({ timeout: 30_000 });
      await page.getByTestId("splitSilhouette-ok").click();
      await expect(page.getByTestId("splitSilhouette-dialog")).toHaveCount(0);
      expect((await types(page)).at(-1)).toBe("splitSilhouette");
    });
  });
}
