// The hole operated like a user does: the toolbar's button, the circle of a sketch or a face and two of its edges clicked in the 3D view, the type
// (counterbore, countersink) and the sizes typed, OK pressed; then the step, the body and its volume against a value calculated by hand, a pick through
// the hole where it has to be, one undo, and the project saved and opened again. The plate and its sketch are made through the program's own commands.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/files.ts";
import { box, bodyShown, clickWorld, must, openMain } from "../support/block4.ts";
import { clientNow, faceUnder } from "../support/faces.ts";
import { confirm, expectBodies, expectVolume, frameAll, lastStep, saveAndReopen, undoStep } from "../support/mouse-ways.ts";

const PLATE = 60 * 40 * 10;

/** A plate of 60 x 40 x 10 mm, its centre at (30, 20), and a finished sketch on its top face with a circle of 16 mm at (30, 20): the place of the hole. */
async function plateWithCircle(page: Page): Promise<{ body: string; feature: string }> {
  const plate = await box(page, { w: 60, d: 40, h: 10, x: 30, y: 20 });
  await bodyShown(page, plate.body);
  await must(page, "sketch.create", { face: { body: plate.body, face: `${plate.feature}:top` } });
  await must(page, "sketch.circle.add", { center: { x: 30, y: 20 }, diameter: "16 mm" });
  const done = await must(page, "sketch.finish", {});
  await expect(page.getByTestId(`timeline-step-${done.sketch as string}`)).toHaveAttribute("data-state", "ok", { timeout: 30_000 });
  return plate;
}

/** Starts the hole function with its toolbar button and clicks the sketch circle by its rim. */
async function startOnCircle(page: Page): Promise<void> {
  await page.getByTestId("tool-hole").click();
  await expect(page.getByTestId("hole-dialog")).toBeVisible({ timeout: 30_000 });
  await frameAll(page, [[38, 20, 10], [30, 28, 10], [30, 12, 10]]);
  await expect(page.getByTestId("hole-points")).not.toHaveAttribute("data-chosen", "true");
  await clickWorld(page, [38, 20, 10], "sketch");
  await expect(page.getByTestId("hole-points")).toHaveAttribute("data-chosen", "true");
}

test("counterbore: the circle is clicked, the type and the sizes typed; the volume is the bore and the wider seat taken out; undo, save and open", async ({ app, files }) => {
  test.setTimeout(180_000);
  const page = await openMain(app, "en");
  const plate = await plateWithCircle(page);
  await startOnCircle(page);
  await page.getByTestId("hole-type-counterbore").click();
  await expect(page.getByTestId("hole-type-counterbore")).toHaveAttribute("aria-checked", "true");
  await page.getByTestId("hole-diameter").fill("6");
  await page.getByTestId("hole-counterboreDiameter").fill("11");
  await page.getByTestId("hole-counterboreDepth").fill("4");
  await page.getByTestId("hole-end-through").click();
  await confirm(page, "hole");

  const step = (await lastStep(page)) as { type: string; holeType: string; throughAll: boolean; counterboreDiameter: { value: number }; counterboreDepth: { value: number } };
  expect(step).toMatchObject({ type: "hole", holeType: "counterbore", throughAll: true, counterboreDiameter: { value: 11 }, counterboreDepth: { value: 4 } });
  await expectBodies(page, 1);
  // A bore of 6 mm through 10 mm, and above it a seat of 11 mm over 4 mm: pi/4 * (6^2 * (10 - 4) + 11^2 * 4).
  await expectVolume(page, plate.body, PLATE - (Math.PI / 4) * (36 * 6 + 121 * 4));

  await undoStep(page);
  await expectVolume(page, plate.body, PLATE);
  await page.getByTestId("redo").click();
  await expectVolume(page, plate.body, PLATE - (Math.PI / 4) * (36 * 6 + 121 * 4));
  await saveAndReopen(page, files, "counterbore.hcube", 1);
  await expectVolume(page, plate.body, PLATE - (Math.PI / 4) * (36 * 6 + 121 * 4));
  expect(app.errors).toEqual([]);
});

test("countersink: the circle is clicked, the type chosen, the cone typed; the volume is the bore and the cone of 90 degrees taken out", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await openMain(app, "en");
  const plate = await plateWithCircle(page);
  await startOnCircle(page);
  await page.getByTestId("hole-type-countersink").click();
  await page.getByTestId("hole-diameter").fill("6");
  await page.getByTestId("hole-countersinkDiameter").fill("13.4");
  await expect(page.getByTestId("hole-countersinkAngle")).toHaveValue("90");
  await page.getByTestId("hole-end-through").click();
  await confirm(page, "hole");

  const step = (await lastStep(page)) as { holeType: string; countersinkDiameter: { value: number }; countersinkAngle: { value: number } };
  expect(step).toMatchObject({ holeType: "countersink", countersinkDiameter: { value: 13.4 }, countersinkAngle: { value: 90 } });
  // The cone is as deep as its radius grows beyond the bore's (45 degrees to the axis): (13.4 - 6) / 2 = 3.7 mm; below it the bore.
  const d = 6;
  const wide = 13.4;
  const cone = (wide - d) / 2;
  const removed = (Math.PI / 4) * d * d * (10 - cone) + (Math.PI * cone / 12) * (wide * wide + wide * d + d * d);
  await expectBodies(page, 1);
  await expectVolume(page, plate.body, PLATE - removed, 1e-5);
  expect(app.errors).toEqual([]);
});

test("a hole on a face: the face and two of its edges are clicked, the distances typed; the hole is where the distances put it", async ({ app, files }) => {
  test.setTimeout(180_000);
  const page = await openMain(app, "en");
  const plate = await box(page, { w: 60, d: 40, h: 10, x: 30, y: 20 });
  await bodyShown(page, plate.body);
  await page.getByTestId("tool-hole").click();
  await expect(page.getByTestId("hole-dialog")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("hole-mode-face").click();
  await expect(page.getByTestId("hole-mode-face")).toHaveAttribute("aria-checked", "true");
  await frameAll(page, [[30, 20, 10], [0, 30, 10], [45, 0, 10]]);
  await expect(page.getByTestId("hole-ok")).toBeDisabled();
  await clickWorld(page, [30, 20, 10], "face");
  await expect(page.getByTestId("hole-face")).toHaveAttribute("data-chosen", "true");
  // The first edge is the one at the left end, the second the one at the front: both are edges of the face that was clicked.
  await clickWorld(page, [0, 30, 10], "edge");
  await expect(page.getByTestId("hole-edge1")).toHaveAttribute("data-chosen", "true");
  await clickWorld(page, [45, 0, 10], "edge");
  await expect(page.getByTestId("hole-edge2")).toHaveAttribute("data-chosen", "true");
  await page.getByTestId("hole-distance1").fill("20");
  await page.getByTestId("hole-distance2").fill("15");
  await page.getByTestId("hole-diameter").fill("8");
  await page.getByTestId("hole-end-through").click();
  await confirm(page, "hole");

  const step = (await lastStep(page)) as { type: string; placement: { kind: string; distance1: { value: number }; distance2: { value: number } } };
  expect(step.type).toBe("hole");
  expect(step.placement).toMatchObject({ kind: "face", distance1: { value: 20 }, distance2: { value: 15 } });
  await expectBodies(page, 1);
  await expectVolume(page, plate.body, PLATE - Math.PI * 16 * 10);
  // The hole is where the distances put it: at 20 mm from the left end and 15 mm from the front the view looks into it (the wall of the bore, not the top
  // face), and 6 mm from its middle, beyond the radius of 4 mm, in every direction it is the top face.
  await frameAll(page, [[20, 15, 10], [26, 15, 10], [14, 15, 10], [20, 21, 10], [20, 9, 10]]);
  await expect.poll(async () => (await faceUnder(page, await clientNow(page, [20, 15, 10]))).surface ?? "none", { message: "the middle of the hole" }).not.toBe("plane");
  for (const [x, y] of [[26, 15], [14, 15], [20, 21], [20, 9]] as const) {
    await expect.poll(async () => (await faceUnder(page, await clientNow(page, [x, y, 10]))).surface, { message: `beside the hole at ${x}, ${y}` }).toBe("plane");
  }

  await undoStep(page);
  await expectVolume(page, plate.body, PLATE);
  await page.getByTestId("redo").click();
  await saveAndReopen(page, files, "hole-face.hcube", 1);
  await expectVolume(page, plate.body, PLATE - Math.PI * 16 * 10);
  expect(app.errors).toEqual([]);
});

/** Chooses an entry of a list field: the field is opened, then the entry clicked. */
async function choose(page: Page, field: string, option: string): Promise<void> {
  await page.getByTestId(field).click();
  await page.getByTestId(option).click();
}

test("a blind hole: the depth is typed; the hole has the flat bottom and the volume of its cylinder; undo, save and open", async ({ app, files }) => {
  test.setTimeout(180_000);
  const page = await openMain(app, "en");
  const plate = await plateWithCircle(page);
  await startOnCircle(page);
  await page.getByTestId("hole-diameter").fill("8");
  // A new hole is blind with a flat bottom: the depth field is there, the drill point is not ticked.
  await expect(page.getByTestId("hole-end-blind")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("hole-tip")).not.toBeChecked();
  await page.getByTestId("hole-depth").fill("6");
  await confirm(page, "hole");

  // A blind hole has a depth and is not marked as going through.
  const step = (await lastStep(page)) as { type: string; throughAll?: boolean; depth: { value: number } };
  expect(step).toMatchObject({ type: "hole", depth: { value: 6 } });
  expect(step.throughAll ?? false).toBe(false);
  await expectBodies(page, 1);
  await expectVolume(page, plate.body, PLATE - Math.PI * 16 * 6);

  await undoStep(page);
  await expectVolume(page, plate.body, PLATE);
  await page.getByTestId("redo").click();
  await expectVolume(page, plate.body, PLATE - Math.PI * 16 * 6);
  await saveAndReopen(page, files, "hole-blind.hcube", 1);
  await expectVolume(page, plate.body, PLATE - Math.PI * 16 * 6);
  expect(app.errors).toEqual([]);
});

test("a blind hole with a drill point: the angle starts at 118 degrees; the point adds a cone below the depth", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await openMain(app, "en");
  const plate = await plateWithCircle(page);
  await startOnCircle(page);
  await page.getByTestId("hole-diameter").fill("8");
  await page.getByTestId("hole-depth").fill("6");
  await page.getByTestId("hole-tip").click();
  await expect(page.getByTestId("hole-tip")).toBeChecked();
  await expect(page.getByTestId("hole-tipAngle")).toHaveValue("118");
  await confirm(page, "hole");

  const step = (await lastStep(page)) as { tip?: unknown; tipAngle?: { value: number } };
  expect(JSON.stringify(step)).toContain("118");
  // The cylinder of 6 mm and below it the cone of the point: its height is the radius over the tangent of half the point angle.
  const cone = (Math.PI * 16 * (4 / Math.tan((59 * Math.PI) / 180))) / 3;
  await expectVolume(page, plate.body, PLATE - Math.PI * 16 * 6 - cone, 1e-5);
  expect(app.errors).toEqual([]);
});

test("a fit of the clearance hole: the size M6 is typed, the three fits give 6.4, 6.6 and 7 mm; the coarse one is made", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await openMain(app, "en");
  const plate = await plateWithCircle(page);
  await startOnCircle(page);
  await page.getByTestId("hole-size").fill("M6");
  // The medium fit is the one a new hole takes; each fit changes the diameter at once.
  await expect(page.getByTestId("hole-diameter")).toHaveValue("6.6");
  await page.getByTestId("hole-fit-fine").click();
  await expect(page.getByTestId("hole-diameter")).toHaveValue("6.4");
  await page.getByTestId("hole-fit-coarse").click();
  await expect(page.getByTestId("hole-diameter")).toHaveValue("7");
  await expect(page.getByTestId("hole-fit-coarse")).toHaveAttribute("aria-checked", "true");
  await page.getByTestId("hole-end-through").click();
  await confirm(page, "hole");

  const step = (await lastStep(page)) as { standard?: { size: string; fit: string } };
  expect(step.standard).toMatchObject({ size: "M6", fit: "coarse" });
  await expectBodies(page, 1);
  await expectVolume(page, plate.body, PLATE - (Math.PI / 4) * 49 * 10);
  expect(app.errors).toEqual([]);
});

test("a hole on a face with the edges on the other sides: the right end and the back are clicked, so the distances run the other way", async ({ app, files }) => {
  test.setTimeout(180_000);
  const page = await openMain(app, "en");
  const plate = await box(page, { w: 60, d: 40, h: 10, x: 30, y: 20 });
  await bodyShown(page, plate.body);
  await page.getByTestId("tool-hole").click();
  await expect(page.getByTestId("hole-dialog")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("hole-mode-face").click();
  await frameAll(page, [[30, 20, 10], [60, 10, 10], [20, 40, 10]]);
  await clickWorld(page, [30, 20, 10], "face");
  await expect(page.getByTestId("hole-face")).toHaveAttribute("data-chosen", "true");
  await clickWorld(page, [60, 10, 10], "edge");
  await expect(page.getByTestId("hole-edge1")).toHaveAttribute("data-chosen", "true");
  await clickWorld(page, [20, 40, 10], "edge");
  await expect(page.getByTestId("hole-edge2")).toHaveAttribute("data-chosen", "true");
  await page.getByTestId("hole-distance1").fill("20");
  await page.getByTestId("hole-distance2").fill("15");
  await page.getByTestId("hole-diameter").fill("8");
  await page.getByTestId("hole-end-through").click();
  await confirm(page, "hole");

  await expectBodies(page, 1);
  await expectVolume(page, plate.body, PLATE - Math.PI * 16 * 10);
  // 20 mm from the right end (x = 60) and 15 mm from the back (y = 40): the hole is at (40, 25), not at (20, 15).
  await frameAll(page, [[40, 25, 10], [46, 25, 10], [34, 25, 10], [40, 31, 10], [40, 19, 10], [20, 15, 10]]);
  await expect.poll(async () => (await faceUnder(page, await clientNow(page, [40, 25, 10]))).surface ?? "none", { message: "the middle of the hole" }).not.toBe("plane");
  for (const [x, y] of [[46, 25], [34, 25], [40, 31], [40, 19], [20, 15]] as const) {
    await expect.poll(async () => (await faceUnder(page, await clientNow(page, [x, y, 10]))).surface, { message: `beside the hole at ${x}, ${y}` }).toBe("plane");
  }
  await undoStep(page);
  await expectVolume(page, plate.body, PLATE);
  await page.getByTestId("redo").click();
  await saveAndReopen(page, files, "hole-face-other.hcube", 1);
  await expectVolume(page, plate.body, PLATE - Math.PI * 16 * 10);
  expect(app.errors).toEqual([]);
});

test("a hole for a thread: M10 with the fine pitch 1.25 is chosen in the list; the hole is the tap size, undo, save and open", async ({ app, files }) => {
  test.setTimeout(180_000);
  const page = await openMain(app, "en");
  const plate = await plateWithCircle(page);
  await startOnCircle(page);
  await page.getByTestId("hole-size").fill("M10");
  // The fit belongs to a clearance hole only; the thread has the pitch list instead.
  await expect(page.getByTestId("hole-pitch")).toHaveCount(0);
  await page.getByTestId("hole-threaded").click();
  await expect(page.getByTestId("hole-fit-coarse")).toHaveCount(0);
  await expect(page.getByTestId("hole-diameter")).toHaveValue("8.5");
  await choose(page, "hole-pitch", "hole-pitch-1.25");
  await expect(page.getByTestId("hole-diameter")).toHaveValue("8.75");
  await page.getByTestId("hole-end-through").click();
  await confirm(page, "hole");

  const step = (await lastStep(page)) as { thread?: { size: string; pitch: { value: number } } };
  expect(step.thread).toMatchObject({ size: "M10", pitch: { value: 1.25 } });
  await expectBodies(page, 1);
  // The hole is drilled to the nominal diameter less the pitch.
  const bore = (Math.PI / 4) * 8.75 ** 2 * 10;
  await expectVolume(page, plate.body, PLATE - bore, 1e-5);

  await undoStep(page);
  await expectVolume(page, plate.body, PLATE);
  await page.getByTestId("redo").click();
  await saveAndReopen(page, files, "hole-thread.hcube", 1);
  await expectVolume(page, plate.body, PLATE - bore, 1e-5);
  expect(((await lastStep(page)) as { thread?: { pitch: { value: number } } }).thread?.pitch.value).toBe(1.25);
  expect(app.errors).toEqual([]);
});
