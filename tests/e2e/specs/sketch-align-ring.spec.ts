// The ring menu entry "Auf Skizze ausrichten" / "Align to sketch" (ring-content.ts), executed inside a sketch with a camera that was turned away:
// afterwards the eye lies on the sketch's normal through the target, the camera's up vector is the sketch's v, and on the screen u runs to the right
// and v up. On the origin plane and on a flat face of a body (the front of the box, whose normal is horizontal). ring-menu.spec.ts only covers that
// the entry is shown.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { openMain, type V3 } from "../support/block4.ts";
import { buildScene, clickThe, boxFace, frameScene } from "../support/construction-more.ts";
import { at, openSketch, settled } from "../support/sketch-drive.ts";

interface Pose {
  target: V3;
  eye: V3;
  up: V3;
}
interface View {
  __halfcube: { viewport: { getCameraPose(): Pose; setCameraPose(pose: Pose & Record<string, unknown>, animate: boolean): void } };
}

const ring = (page: Page) => page.getByTestId("ring-menu");
const row = (page: Page, id: string) => page.getByTestId(`ring-row-${id}`);
const poseOf = (page: Page): Promise<Pose> => page.evaluate(() => (window as unknown as View).__halfcube.viewport.getCameraPose());

const unit = (a: V3): V3 => {
  const l = Math.hypot(...a);
  return [a[0] / l, a[1] / l, a[2] / l];
};
const minus = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Turns the camera to look from `direction` (not unit) at the same target and distance, without animation: the view the user left behind. */
async function turnAway(page: Page, direction: V3): Promise<Pose> {
  await page.evaluate((d) => {
    const vp = (window as unknown as View).__halfcube.viewport;
    const pose = vp.getCameraPose();
    const len = Math.hypot(...pose.eye.map((e, i) => e - pose.target[i]!));
    const n = Math.hypot(d[0], d[1], d[2]);
    const eye = pose.target.map((t, i) => t + (d[i]! / n) * len) as V3;
    // A free up vector perpendicular to the new direction (the viewport keeps it perpendicular itself).
    vp.setCameraPose({ ...pose, eye, up: [0, 0, 1] }, false);
  }, direction);
  return poseOf(page);
}

/** Right button held in the sketch, released, then the row "align" clicked. */
async function alignByRing(page: Page): Promise<void> {
  const where = await at(page, 0, 0, 200, -120);
  await page.mouse.move(where.x, where.y, { steps: 2 });
  await page.mouse.down({ button: "right" });
  await expect(ring(page)).toBeVisible({ timeout: 5_000 });
  await page.mouse.up({ button: "right" });
  await expect(row(page, "align")).toBeVisible();
  await expect(row(page, "align")).not.toHaveAttribute("aria-disabled", "true");
  await row(page, "align").click();
  await expect(ring(page)).toHaveCount(0);
}

/** The eye lies on the line through the target along `normal`, and the camera's up vector is `up`. */
function expectLooking(pose: Pose, normal: V3, up: V3, what: string): void {
  const look = unit(minus(pose.eye, pose.target));
  expect(dot(look, normal), `${what}: the eye is on the normal (${JSON.stringify(look)})`).toBeCloseTo(1, 4);
  expect(dot(unit(pose.up), up), `${what}: the camera's up is the sketch's v (${JSON.stringify(pose.up)})`).toBeCloseTo(1, 4);
}

/** On the screen u points to the right and v up (the page's y grows downwards). */
async function expectUpright(page: Page, what: string): Promise<void> {
  const o = await at(page, 0, 0);
  const u = await at(page, 10, 0);
  const v = await at(page, 0, 10);
  expect(u.x - o.x, `${what}: u runs to the right`).toBeGreaterThan(1);
  expect(Math.abs(u.y - o.y), `${what}: u is horizontal`).toBeLessThan(0.5);
  expect(o.y - v.y, `${what}: v runs up`).toBeGreaterThan(1);
  expect(Math.abs(v.x - o.x), `${what}: v is vertical`).toBeLessThan(0.5);
}

test("\"Align to sketch\" in the ring turns a tilted camera onto the origin plane's normal, u right and v up", async ({ app }) => {
  test.setTimeout(120_000);
  const page = await openSketch(app);
  const before = await turnAway(page, [0.5, -0.7, 0.6]);
  expect(dot(unit(minus(before.eye, before.target)), [0, 0, 1]), "precondition: the camera is turned away").toBeLessThan(0.9);
  await alignByRing(page);
  await expect.poll(async () => dot(unit(minus((await poseOf(page)).eye, (await poseOf(page)).target)), [0, 0, 1])).toBeGreaterThan(0.9999);
  await settled(page);
  expectLooking(await poseOf(page), [0, 0, 1], [0, 1, 0], "origin plane XY");
  await expectUpright(page, "origin plane XY");

  // Turned the other way round (looking from below, upside down) it comes back the same way.
  await turnAway(page, [-0.4, 0.5, -0.8]);
  await alignByRing(page);
  await expect.poll(async () => dot(unit(minus((await poseOf(page)).eye, (await poseOf(page)).target)), [0, 0, 1])).toBeGreaterThan(0.9999);
  await settled(page);
  expectLooking(await poseOf(page), [0, 0, 1], [0, 1, 0], "origin plane XY, from below");
  await expectUpright(page, "origin plane XY, from below");
  expect(app.errors).toEqual([]);
});

test("\"Align to sketch\" in the ring on a sketch on the front face of a box: the eye lies on the face's outward normal, u right and v up", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await openMain(app, "en");
  const scene = await buildScene(page, { sketch: false });
  await page.getByTestId("tool-sketch").click();
  await frameScene(page);
  await clickThe(page, { kind: "face", body: scene.box.body }, boxFace.front());
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("tool-line")).toBeEnabled();
  await settled(page);
  // The view turned to the face by itself: the eye is in front of it (towards -y) and the face's up is the world's up.
  expectLooking(await poseOf(page), [0, -1, 0], [0, 0, 1], "after opening the sketch on the front face");

  const before = await turnAway(page, [0.6, 0.5, 0.7]);
  expect(dot(unit(minus(before.eye, before.target)), [0, -1, 0]), "precondition: the camera is turned away").toBeLessThan(0.5);
  await alignByRing(page);
  await expect.poll(async () => dot(unit(minus((await poseOf(page)).eye, (await poseOf(page)).target)), [0, -1, 0])).toBeGreaterThan(0.9999);
  await settled(page);
  expectLooking(await poseOf(page), [0, -1, 0], [0, 0, 1], "front face");
  await expectUpright(page, "front face");
  expect(app.errors).toEqual([]);
});
