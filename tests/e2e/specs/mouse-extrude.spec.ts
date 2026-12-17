// Extrude beyond "a new body from one area": cut, intersect, up to an object, with a start offset, several areas picked one after another, and several cells
// of a grid of crossing lines. The tool is started from the toolbar, the areas and the object are clicked in the 3D view, the values are typed, OK is
// pressed; then the step, the bodies and the volume against a value calculated by hand, one undo, and the project saved and opened again. The bodies
// and sketches before the tool under test are made through the program's own commands.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/files.ts";
import { box, bodyShown, clickWorld, must, openMain } from "../support/block4.ts";
import { scanFor } from "../support/block5.ts";
import { chosenCount, confirm, clickWorldWith, expectBodies, expectVolume, frameAll, lastStep, levelPlane, saveAndReopen, sketchOf, undoStep, type Shape } from "../support/mouse-ways.ts";
import type { V3 } from "../support/block4.ts";

/** Starts the tool from the toolbar; when it asks for an area (the sketch is not the one selected), the area at `point` is clicked. */
async function startExtrude(page: Page, point: V3): Promise<void> {
  await page.getByTestId("tool-extrude").click();
  const dialog = page.getByTestId("extrude-dialog");
  const hint = page.getByTestId("pick-profile-hint");
  await expect(dialog.or(hint)).toBeVisible({ timeout: 30_000 });
  if (await hint.isVisible()) {
    await clickWorld(page, point, "profile");
    await expect(dialog).toBeVisible({ timeout: 15_000 });
  }
}

/** Ticks the body the operation works on (the list of targets) unless the dialog has already done it. */
async function chooseTarget(page: Page, body: string): Promise<void> {
  const target = page.getByTestId(`extrude-target-${body}`);
  await expect(target).toBeVisible();
  if (!(await target.isChecked())) await target.click();
  await expect(target).toBeChecked();
}

/** A plate of 60 x 40 x 10 mm, its centre at (30, 20), with a sketch on its top face. */
async function plateWithSketch(page: Page, shapes: readonly Shape[]): Promise<{ body: string; feature: string; sketch: string }> {
  const plate = await box(page, { w: 60, d: 40, h: 10, x: 30, y: 20 });
  await bodyShown(page, plate.body);
  await must(page, "sketch.create", { face: { body: plate.body, face: `${plate.feature}:top` } });
  for (const s of shapes) {
    if ("circle" in s) await must(page, "sketch.circle.add", { center: { x: s.circle[0], y: s.circle[1] }, diameter: `${s.circle[2]} mm` });
    else if ("rect" in s) await must(page, "sketch.rectangle.add", { corner1: { x: s.rect[0], y: s.rect[1] }, corner2: { x: s.rect[2], y: s.rect[3] } });
  }
  const done = await must(page, "sketch.finish", {});
  const sketch = done.sketch as string;
  await expect(page.getByTestId(`timeline-step-${sketch}`)).toHaveAttribute("data-state", "ok", { timeout: 30_000 });
  return { ...plate, sketch };
}

test("extrude as a cut: the circle on the plate is clicked, the opposite direction, 4 mm, cut; the hole has the volume calculated by hand; undo, save and open", async ({ app, files }) => {
  test.setTimeout(180_000);
  const page = await openMain(app, "en");
  const plate = await plateWithSketch(page, [{ circle: [30, 20, 10] }]);
  await frameAll(page, [[30, 22, 10], [8, 8, 10]]);
  await startExtrude(page, [30, 22, 10]);
  await page.getByTestId("extrude-distance").fill("4");
  // The sketch normal points up out of the plate; a cut has to go into it (a reversed distance is stored with a minus sign).
  await page.getByTestId("extrude-flip").click();
  await expect(page.getByTestId("extrude-flip")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("extrude-cut").click();
  await chooseTarget(page, plate.body);
  await confirm(page, "extrude");

  const step = (await lastStep(page)) as { type: string; operation: string; distance: { value: number } };
  expect(step).toMatchObject({ type: "extrude", operation: "cut", distance: { value: -4 } });
  const [plateNow] = await expectBodies(page, 1);
  await expectVolume(page, plate.body, 60 * 40 * 10 - Math.PI * 25 * 4);
  expect(plateNow!.bbox.max.z).toBeCloseTo(10, 4);

  await undoStep(page);
  await expectBodies(page, 1);
  await expectVolume(page, plate.body, 60 * 40 * 10);
  await page.getByTestId("redo").click();
  await expectVolume(page, plate.body, 60 * 40 * 10 - Math.PI * 25 * 4);
  await saveAndReopen(page, files, "extrude-cut.hcube", 1);
  await expectVolume(page, plate.body, 60 * 40 * 10 - Math.PI * 25 * 4);
  expect(app.errors).toEqual([]);
});

test("extrude as an intersection: only the part of the plate inside the tall cylinder is left", async ({ app }) => {
  test.setTimeout(180_000);
  const page = await openMain(app, "en");
  const plate = await box(page, { w: 60, d: 40, h: 10, x: 30, y: 20 });
  await bodyShown(page, plate.body);
  await sketchOf(page, { plane: "xy" }, [{ circle: [30, 20, 30] }]);
  await frameAll(page, [[30, 30, 0], [8, 8, 0]]);
  await startExtrude(page, [30, 30, 0]);
  await page.getByTestId("extrude-distance").fill("20");
  await page.getByTestId("extrude-intersect").click();
  await chooseTarget(page, plate.body);
  await confirm(page, "extrude");

  const [left] = await expectBodies(page, 1);
  // The plate is 10 mm high and the cylinder of 30 mm across stands 20 mm high on the same ground: a disc of radius 15 and height 10.
  await expectVolume(page, left!.id, Math.PI * 15 ** 2 * 10);
  expect(left!.bbox.min.x).toBeCloseTo(15, 3);
  expect(left!.bbox.max.x).toBeCloseTo(45, 3);
  expect(left!.bbox.max.z).toBeCloseTo(10, 4);
  expect(app.errors).toEqual([]);
});

test("extrude up to an object: a face of another body is clicked, the length is the way to it", async ({ app, files }) => {
  test.setTimeout(180_000);
  const page = await openMain(app, "en");
  // A tall block 30 mm high; the round area stands beside it on the ground.
  const block = await box(page, { w: 20, d: 20, h: 30, x: 0, y: 0 });
  await bodyShown(page, block.body);
  await sketchOf(page, { plane: "xy" }, [{ circle: [50, 15, 10] }]);
  await frameAll(page, [[50, 17, 0], [5, 5, 30]]);
  await startExtrude(page, [50, 17, 0]);
  await page.getByTestId("extrude-to-object").click();
  await expect(page.getByTestId("extrude-to-object-field")).toBeVisible();
  await expect(page.getByTestId("extrude-ok")).toBeDisabled();
  await clickWorld(page, [5, 5, 30], "face");
  await expect(page.getByTestId("extrude-to-object-field")).toHaveAttribute("data-chosen", "true");
  await confirm(page, "extrude");

  const step = (await lastStep(page)) as { type: string; extent: string };
  expect(step).toMatchObject({ type: "extrude", extent: "toObject" });
  const all = await expectBodies(page, 2);
  const post = all.find((b) => b.id !== block.body)!;
  await expectVolume(page, post.id, Math.PI * 25 * 30);
  expect(post.bbox.min.z).toBeCloseTo(0, 4);
  expect(post.bbox.max.z).toBeCloseTo(30, 4);

  await undoStep(page);
  await expectBodies(page, 1);
  await page.getByTestId("redo").click();
  await expectBodies(page, 2);
  await saveAndReopen(page, files, "extrude-to-object.hcube", 2);
  const reopened = (await expectBodies(page, 2)).find((b) => b.id !== block.body)!;
  await expectVolume(page, reopened.id, Math.PI * 25 * 30);
  expect(app.errors).toEqual([]);
});

test("extrude up to a construction plane: the plane is clicked in the view", async ({ app }) => {
  test.setTimeout(180_000);
  const page = await openMain(app, "en");
  await sketchOf(page, { plane: "xy" }, [{ rect: [30, 30, 50, 40] }]);
  const level = await levelPlane(page, "xy", 25);
  const spots: V3[] = [[40, 35, 25], [20, 20, 25], [5, 5, 25], [35, 33, 25], [45, 38, 25], [60, 50, 25]];
  await frameAll(page, [[40, 35, 0], ...spots.slice(0, 3)]);
  await startExtrude(page, [40, 35, 0]);
  await page.getByTestId("extrude-to-object").click();
  // The plane is drawn as a rectangle: the first of these points where a click finds it is clicked.
  await clickWorld(page, await scanFor(page, "construction", spots), "construction");
  await confirm(page, "extrude");
  const step = (await lastStep(page)) as { toObject: { kind: string; step?: string } };
  expect(step.toObject).toMatchObject({ kind: "construction", step: level });
  const [post] = await expectBodies(page, 1);
  await expectVolume(page, post!.id, 20 * 10 * 25);
  expect(app.errors).toEqual([]);
});

test("extrude with a start offset: the body starts 5 mm above the sketch and is 10 mm long", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await openMain(app, "en");
  await sketchOf(page, { plane: "xy" }, [{ rect: [30, 30, 50, 40] }]);
  await frameAll(page, [[40, 35, 0], [31, 31, 0]]);
  await startExtrude(page, [40, 35, 0]);
  await page.getByTestId("extrude-distance").fill("10");
  await page.getByTestId("extrude-start-offset").fill("5");
  await confirm(page, "extrude");
  const step = (await lastStep(page)) as { startOffset: { value: number } };
  expect(step.startOffset.value).toBe(5);
  const [post] = await expectBodies(page, 1);
  await expectVolume(page, post!.id, 20 * 10 * 10);
  expect(post!.bbox.min.z).toBeCloseTo(5, 4);
  expect(post!.bbox.max.z).toBeCloseTo(15, 4);
  expect(app.errors).toEqual([]);
});

test("extrude of several areas picked one after another: a rectangle and a circle of one sketch become one step; a second click on an area takes it out", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await openMain(app, "en");
  const sketch = await sketchOf(page, { plane: "xy" }, [{ rect: [30, 30, 50, 40] }, { circle: [80, 35, 10] }]);
  await frameAll(page, [[40, 35, 0], [80, 38, 0]]);
  await page.getByTestId("tool-extrude").click();
  await expect(page.getByTestId("pick-profile-hint")).toBeVisible();
  await clickWorld(page, [40, 35, 0], "profile");
  await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
  // Shift or Ctrl adds an area of the same sketch to the choice (without a key the click would switch the profile); the same key on a chosen area takes it out.
  const chosen = () => chosenCount(page, "extrude-profile");
  await expect.poll(chosen).toBe(1);
  await clickWorldWith(page, "Shift", [80, 38, 0], "profile");
  await expect.poll(chosen).toBe(2);
  await page.getByTestId("extrude-distance").fill("6");
  await clickWorldWith(page, "Control", [80, 38, 0], "profile");
  await expect.poll(chosen).toBe(1);
  await clickWorldWith(page, "Control", [80, 38, 0], "profile");
  await expect.poll(chosen).toBe(2);
  await confirm(page, "extrude");
  const step = (await lastStep(page)) as { profile: { sketch: string }; regions?: unknown[] };
  expect(step.profile.sketch).toBe(sketch);
  // Both areas are one step with one result: one body that holds the 6 mm high round post and the 6 mm high block, apart from each other.
  const [one] = await expectBodies(page, 1);
  await expectVolume(page, one!.id, Math.PI * 25 * 6 + 20 * 10 * 6);
  expect(one!.bbox.min.x).toBeCloseTo(30, 4);
  expect(one!.bbox.max.x).toBeCloseTo(85, 4);
  expect(one!.bbox.max.z).toBeCloseTo(6, 4);
  expect(app.errors).toEqual([]);
});

test("extrude of cells of a grid of crossing lines: three of the four cells are clicked one after another and make one L-shaped body", async ({ app, files }) => {
  test.setTimeout(180_000);
  const page = await openMain(app, "en");
  // Three lines each way across each other, 20 mm long: four cells of 10 x 10 mm between the crossings.
  const lines: Shape[] = [];
  for (const offset of [0, 10, 20]) {
    lines.push({ line: [30, 30 + offset, 50, 30 + offset] });
    lines.push({ line: [30 + offset, 30, 30 + offset, 50] });
  }
  await sketchOf(page, { plane: "xy" }, lines);
  const cells: V3[] = [[35, 35, 0], [45, 35, 0], [35, 45, 0]];
  await frameAll(page, [...cells, [45, 45, 0]]);
  await page.getByTestId("tool-extrude").click();
  await expect(page.getByTestId("pick-profile-hint")).toBeVisible();
  await clickWorld(page, cells[0]!, "profile");
  await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
  await clickWorldWith(page, "Shift", cells[1]!, "profile");
  await clickWorldWith(page, "Shift", cells[2]!, "profile");
  await expect.poll(() => chosenCount(page, "extrude-profile")).toBe(3);
  await page.getByTestId("extrude-distance").fill("8");
  await confirm(page, "extrude");

  const [one] = await expectBodies(page, 1);
  await expectVolume(page, one!.id, 3 * 10 * 10 * 8);
  expect(one!.bbox.min.x).toBeCloseTo(30, 4);
  expect(one!.bbox.max.x).toBeCloseTo(50, 4);
  expect(one!.bbox.max.z).toBeCloseTo(8, 4);

  await undoStep(page);
  await expectBodies(page, 0);
  await page.getByTestId("redo").click();
  await expectBodies(page, 1);
  await saveAndReopen(page, files, "extrude-grid.hcube", 1);
  const [again] = await expectBodies(page, 1);
  await expectVolume(page, again!.id, 3 * 10 * 10 * 8);
  expect(app.errors).toEqual([]);
});
