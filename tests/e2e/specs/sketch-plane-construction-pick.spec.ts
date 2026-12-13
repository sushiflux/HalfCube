// A sketch on an offset construction plane, started the two ways the program offers besides the origin planes: a click on the drawn plane in the
// 3D view while "Sketch" asks for a plane (screens/main/sketch-plane-pick.ts constructionPick), and the plane selected in the browser tree and then
// "Sketch" (choiceFromSelection). The planes of a coordinate system are covered in construction-system.spec.ts. Real engine, real mouse.
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { mm, must, openMain, snapshot, type V3 } from "../support/block4.ts";
import { buildScene, across, clickThe, expectAt, frameOf, SCENE_POINTS } from "../support/construction-more.ts";
import { frameIn } from "../support/block5-scenes.ts";
import { modelSettled } from "../support/block5.ts";

const LEVEL = 40;
const timelineStep = (page: Page, id: string): Locator => page.getByTestId(`timeline-step-${id}`);

/** The scene (a box and a cylinder) and a plane parallel to the XY plane at z = 40, above both. */
async function sceneWithLevel(page: Page): Promise<string> {
  await buildScene(page, { sketch: false });
  const level = await must(page, "constructionPlane.create", { kind: "offset", plane: { kind: "originPlane", plane: "xy" }, distance: mm(LEVEL) });
  const id = level.feature as string;
  await expect(timelineStep(page, id)).toHaveAttribute("data-state", "ok", { timeout: 30_000 });
  await modelSettled(page);
  return id;
}

/** The camera on the scene and on the corners of the plane that was made. */
const frameWithLevel = (page: Page): Promise<void> => frameIn(page, [...SCENE_POINTS, [-30, -55, LEVEL], [60, 60, LEVEL]]);

/** The sketch step the program made last, with the plane it carries and the frame the engine worked out for it. */
async function lastSketch(page: Page): Promise<{ id: string; plane: Record<string, unknown> }> {
  const sketches = (await snapshot(page)).timeline.filter((f) => f.type === "sketch");
  expect(sketches).toHaveLength(1);
  return { id: sketches[0]!.id as string, plane: sketches[0]!.plane as Record<string, unknown> };
}

async function expectOnLevel(page: Page, level: string): Promise<void> {
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("finish-sketch")).toBeVisible();
  const sketch = await lastSketch(page);
  expect(JSON.stringify(sketch.plane), "the sketch names the construction plane").toContain(level);
  await must(page, "sketch.line.add", { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } });
  await page.getByTestId("finish-sketch").click();
  await expect(timelineStep(page, sketch.id)).toHaveAttribute("data-state", "ok", { timeout: 30_000 });
  const frame = await frameOf(page, sketch.id);
  expect(frame.origin[2], "the sketch's origin lies on the plane").toBeCloseTo(LEVEL, 6);
  expect(Math.abs(frame.z[2]), "its normal is the plane's").toBeCloseTo(1, 9);
  expectAt([frame.x[2], frame.y[2], 0], [0, 0, 0], "u and v lie in the plane", 1e-9);
}

test("a click on an offset construction plane in the 3D view starts the sketch on it", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await openMain(app, "en");
  const level = await sceneWithLevel(page);
  expect((await snapshot(page)).timeline.filter((f) => f.type === "sketch")).toHaveLength(0);

  await page.getByTestId("tool-sketch").click();
  await expect(page.getByTestId("pick-plane-hint")).toBeVisible();
  await frameWithLevel(page);
  // Places inside the plane's drawn rectangle; the pick must find the construction step there (a body in front is passed over).
  const spots: V3[] = across([-30, -55, LEVEL], [90, 0, 0], [0, 115, 0], 6);
  await clickThe(page, { kind: "construction", step: level }, spots);
  await expect(page.getByTestId("pick-plane-hint")).toHaveCount(0);
  await expectOnLevel(page, level);
  expect(app.errors).toEqual([]);
});

test("the offset plane selected in the browser tree and then \"Sketch\" starts the sketch on it at once", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await openMain(app, "en");
  const level = await sceneWithLevel(page);
  const folder = page.getByTestId("tree-row-folder:construction");
  await expect(folder).toBeVisible();
  if ((await folder.getAttribute("aria-expanded")) === "false") await folder.click();
  const row = page.getByTestId(`tree-row-datum:${level}`);
  await expect(row).toBeVisible();
  await row.click();
  await expect
    .poll(() => page.evaluate(() => [...(window as unknown as { __halfcube: { viewport: { getSelection(): unknown[] } } }).__halfcube.viewport.getSelection()]))
    .toEqual([{ kind: "construction", stepId: level }]);

  await page.getByTestId("tool-sketch").click();
  await expectOnLevel(page, level);
  await expect(page.getByTestId("pick-plane-hint")).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
