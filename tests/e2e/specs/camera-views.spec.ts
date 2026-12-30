// The digit keys as saved camera views, in the real program with the real engine: Ctrl + digit saves the camera on a key, the digit
// alone jumps back, the views belong to the document (undo, save, new, open), a digit that is typed into a field or into a running
// sketch tool never moves the camera, and Ctrl + 0 does not reset the page zoom of the window.
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, extrudeWithDialog, fileMenu, makeSketchWithRectangle, openMain, readDocument, saveAs, test } from "../support/files.ts";
import { closeWindowWithEsc, openWindowWithoutFocus } from "../support/window-on-top.ts";

type Vec = [number, number, number];
interface Pose {
  target: Vec;
  eye: Vec;
  up: Vec;
  projection: string;
  orthoHeight: number;
}
interface StoredView {
  id: string;
  name: string;
  key: string | null;
  pose: { target: { x: number; y: number; z: number }; eye: { x: number; y: number; z: number }; up: { x: number; y: number; z: number }; projection: string; orthoHeight: number };
}
interface Hooks {
  __halfcube: {
    viewport: { getCameraPose(): Pose; orbitBy(dx: number, dy: number): void; zoomBy(factor: number): void; whenIdle(): Promise<void> };
    model: { document: { getSnapshot(): { views?: StoredView[] }; canUndo: boolean } };
    layer: { toScreen(u: number, v: number): { x: number; y: number } } | null;
  };
}

const idle = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.whenIdle());
const poseOf = (page: Page): Promise<Pose> => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.getCameraPose());
const storedViews = (page: Page): Promise<StoredView[]> => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot().views ?? []);

/** Turns the camera as a user's mouse would, and waits until it stands still. */
async function orbit(page: Page, dx = 160, dy = 70): Promise<void> {
  await page.evaluate(([x, y]) => (window as unknown as Hooks).__halfcube.viewport.orbitBy(x as number, y as number), [dx, dy]);
  await idle(page);
}

/** Zooms the camera (works in a top view too, where turning the view hardly changes the eye). */
async function zoom(page: Page, factor: number): Promise<void> {
  await page.evaluate((f) => (window as unknown as Hooks).__halfcube.viewport.zoomBy(f), factor);
  await idle(page);
}

const distance = (a: Vec, b: Vec): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function expectSamePose(actual: Pose, wanted: Pose): void {
  expect(distance(actual.eye, wanted.eye)).toBeLessThan(1e-3);
  expect(distance(actual.target, wanted.target)).toBeLessThan(1e-3);
  expect(distance(actual.up, wanted.up)).toBeLessThan(1e-6);
  expect(actual.projection).toBe(wanted.projection);
  expect(actual.orthoHeight).toBeCloseTo(wanted.orthoHeight, 3);
}

function expectOtherPose(actual: Pose, other: Pose): void {
  expect(distance(actual.eye, other.eye)).toBeGreaterThan(1);
}

const viewPose = (v: StoredView): Pose => ({
  target: [v.pose.target.x, v.pose.target.y, v.pose.target.z],
  eye: [v.pose.eye.x, v.pose.eye.y, v.pose.eye.z],
  up: [v.pose.up.x, v.pose.up.y, v.pose.up.z],
  projection: v.pose.projection,
  orthoHeight: v.pose.orthoHeight,
});

const message = (page: Page) => page.getByTestId("status-message");

test("Ctrl + 3 saves the view, the digit alone jumps back to it, an empty key says so, and undo takes the view away", async ({ app }) => {
  const { page } = app;
  await openMain(app, "en");
  await idle(page);
  expect(await storedViews(page)).toEqual([]);
  expect((await readDocument(page)).dirty).toBe(false);
  await expect(message(page)).toHaveText("");

  // Where the status bar's parts stand before a message comes: they must stay put (the message has its own room).
  const unitBox = await page.getByTestId("status-unit").boundingBox();
  const selectionBox = await page.getByTestId("status-selection").boundingBox();

  const home = await poseOf(page);
  await page.keyboard.press("Control+3");
  await expect(message(page)).toHaveText("“View 1” saved on key 3 · press 3 to jump back");
  expect(await page.getByTestId("status-unit").boundingBox()).toEqual(unitBox);
  expect(await page.getByTestId("status-selection").boundingBox()).toEqual(selectionBox);

  const views = await storedViews(page);
  expect(views).toHaveLength(1);
  expect(views[0]).toMatchObject({ name: "View 1", key: "3" });
  expect(distance([views[0]!.pose.eye.x, views[0]!.pose.eye.y, views[0]!.pose.eye.z], home.eye)).toBeLessThan(1e-9);
  // Saving is a change of the document.
  expect((await readDocument(page)).dirty).toBe(true);
  await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "true");

  // Away and back (the digit row).
  await orbit(page);
  const away = await poseOf(page);
  expectOtherPose(away, home);
  await page.keyboard.press("3");
  await idle(page);
  expectSamePose(await poseOf(page), home);

  // The number pad works the same way.
  await orbit(page, -90, 40);
  await page.keyboard.press("Numpad3");
  await idle(page);
  expectSamePose(await poseOf(page), home);

  // Jumping changes nothing in the document: still one view, no new undo step beyond the save.
  expect(await storedViews(page)).toEqual(views);

  // An empty key: the camera stays where it is and the line says how to fill the key.
  await orbit(page);
  const before = await poseOf(page);
  await page.keyboard.press("4");
  await expect(message(page)).toHaveText("No view is saved on key 4 · Ctrl + 4 saves the current one");
  await idle(page);
  expectSamePose(await poseOf(page), before);
  // The line goes by itself.
  await expect(message(page)).toHaveText("", { timeout: 15_000 });

  // Undo takes the saved view away again (one undo step), and the key is empty.
  await page.keyboard.press("Control+z");
  await expect.poll(() => storedViews(page)).toEqual([]);
  await page.keyboard.press("3");
  await expect(message(page)).toHaveText("No view is saved on key 3 · Ctrl + 3 saves the current one");
  expect(app.errors).toEqual([]);
});

test("saving again on the same key replaces the view and keeps its id and name; Ctrl + 0 saves key 0 and leaves the page zoom alone", async ({ app }) => {
  const { page } = app;
  await openMain(app, "en");
  await idle(page);
  await page.keyboard.press("Control+3");
  const first = (await storedViews(page))[0]!;
  await orbit(page);
  const turned = await poseOf(page);
  await page.keyboard.press("Control+3");
  await expect.poll(async () => (await storedViews(page))[0]?.pose.eye.x).not.toBe(first.pose.eye.x);
  const views = await storedViews(page);
  expect(views).toHaveLength(1);
  expect(views[0]).toMatchObject({ id: first.id, name: first.name, key: "3" });
  expect(distance([views[0]!.pose.eye.x, views[0]!.pose.eye.y, views[0]!.pose.eye.z], turned.eye)).toBeLessThan(1e-9);

  // Key 0 is a key like the others, and Chromium's "reset zoom" does not get to it.
  await page.keyboard.press("Control+0");
  await expect(message(page)).toHaveText("“View 2” saved on key 0 · press 0 to jump back");
  expect((await storedViews(page)).map((v) => v.key).sort((a, b) => String(a).localeCompare(String(b)))).toEqual(["0", "3"]);
  const zoom = await app.electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.getZoomFactor());
  expect(zoom).toBe(1);

  // The same pose again changes nothing: no second undo step, the document is not made dirty a second time.
  const sameDocument = await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot());
  await page.keyboard.press("Control+0");
  await expect(message(page)).toHaveText("“View 2” saved on key 0 · press 0 to jump back");
  expect(await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot())).toEqual(sameDocument);
});

test("German texts: the view is called Ansicht 1 and the line says what the key does", async ({ app }) => {
  const { page } = app;
  await openMain(app, "de");
  await idle(page);
  await page.keyboard.press("Control+3");
  await expect(message(page)).toHaveText("„Ansicht 1“ auf Taste 3 gespeichert · 3 drücken springt dorthin");
  expect((await storedViews(page))[0]).toMatchObject({ name: "Ansicht 1", key: "3" });
  await page.keyboard.press("5");
  await expect(message(page)).toHaveText("Auf Taste 5 ist keine Ansicht gespeichert · Strg + 5 speichert die aktuelle");
});

test("the views are saved with the document: after New they are gone, after Open they are back and the digit jumps to them", async ({ app, files }) => {
  const { page } = app;
  await openMain(app, "en");
  await makeSketchWithRectangle(page, 40, 25);
  await extrudeWithDialog(page, "12.5");
  await idle(page);

  const three = await poseOf(page);
  await page.keyboard.press("Control+3");
  await orbit(page, 200, -50);
  const seven = await poseOf(page);
  await page.keyboard.press("Control+7");
  await expect.poll(async () => (await storedViews(page)).length).toBe(2);

  const target = join(files.dir, "views.hcube");
  await saveAs(page, files, target);
  expect((await readDocument(page)).dirty).toBe(false);

  // New: an empty document has no views.
  await fileMenu(page, "new");
  await expect(page.getByTestId("document-name")).toHaveText("Untitled");
  expect(await storedViews(page)).toEqual([]);
  await page.keyboard.press("3");
  await expect(message(page)).toHaveText("No view is saved on key 3 · Ctrl + 3 saves the current one");

  // Open: both views are back, the document is clean, and the digits jump to the saved cameras.
  await files.answerOpen(target);
  await page.keyboard.press("Control+o");
  await expect(page.getByTestId("document-name")).toHaveText("views.hcube");
  await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
  const opened = await storedViews(page);
  expect(opened.map((v) => [v.key, v.name]).sort((a, b) => String(a[0]).localeCompare(String(b[0])))).toEqual([
    ["3", "View 1"],
    ["7", "View 2"],
  ]);
  await orbit(page, -120, 30);
  expectOtherPose(await poseOf(page), three);
  await page.keyboard.press("3");
  await idle(page);
  expectSamePose(await poseOf(page), three);
  expectOtherPose(three, seven);
  await page.keyboard.press("7");
  await idle(page);
  expectSamePose(await poseOf(page), seven);
  // Jumping did not make the document unsaved.
  expect((await readDocument(page)).dirty).toBe(false);
  expect(app.errors).toEqual([]);
});

test("a digit typed into a text field never moves the camera and Ctrl + digit there saves nothing", async ({ app }) => {
  const { page } = app;
  await openMain(app, "en");
  await makeSketchWithRectangle(page, 40, 25);
  await idle(page);
  await page.keyboard.press("Control+3");
  await expect.poll(async () => (await storedViews(page)).length).toBe(1);
  const saved = await storedViews(page);

  await zoom(page, 0.6);
  const turned = await poseOf(page);
  expectOtherPose(turned, viewPose(saved[0]!));
  await page.getByTestId("tool-extrude").click();
  await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
  const field = page.getByTestId("extrude-distance");
  await field.fill("");
  await field.focus();
  await page.keyboard.type("3");
  await expect(field).toHaveValue("3");
  await page.keyboard.press("Control+4");
  await idle(page);
  expectSamePose(await poseOf(page), turned);
  expect(await storedViews(page)).toEqual(saved);
  await expect(message(page)).toHaveText("");

  // The same keys outside the field work again once the dialog is closed.
  await page.getByTestId("extrude-cancel").click();
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
  await page.keyboard.press("3");
  await idle(page);
  expectSamePose(await poseOf(page), viewPose(saved[0]!));
  expectOtherPose(await poseOf(page), turned);
});

// ---- the sketch --------------------------------------------------------------------------------------------------------------

async function toScreen(page: Page, u: number, v: number): Promise<{ x: number; y: number }> {
  return page.evaluate(
    ([a, b]) => {
      const layer = (window as unknown as Hooks).__halfcube.layer;
      const host = document.querySelector("[data-testid='viewport']");
      if (!layer || !host) throw new Error("no sketch layer");
      const s = layer.toScreen(a as number, b as number);
      const r = host.getBoundingClientRect();
      return { x: r.left + s.x, y: r.top + s.y };
    },
    [u, v],
  );
}

test("while a sketch tool runs a digit is a typed value and does not jump to a view; Ctrl + digit still saves; without a tool the digit jumps", async ({ app }) => {
  const { page } = app;
  await openMain(app, "en");
  await idle(page);

  // A view for key 2 from the start view; the sketch then turns the camera to its plane.
  await page.keyboard.press("Control+2");
  await expect(message(page)).toHaveText("“View 1” saved on key 2 · press 2 to jump back");
  const saved = await poseOf(page);
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("tool-line")).toBeEnabled();
  await idle(page);
  const inSketch = await poseOf(page);
  expectOtherPose(inSketch, saved);

  // The line tool has its first point: now digits are the length.
  await page.getByTestId("tool-line").click();
  const start = await toScreen(page, 0, 0);
  await page.mouse.move(start.x, start.y, { steps: 3 });
  await page.mouse.down();
  await page.mouse.up();
  await page.mouse.move(start.x - 80, start.y - 40, { steps: 4 });
  await expect(page.getByTestId("typed-fields")).toBeVisible();

  // Ctrl + digit is free while the tool runs and saves the camera on another key.
  await page.keyboard.press("Control+5");
  await expect(message(page)).toHaveText("“View 2” saved on key 5 · press 5 to jump back");
  expect((await storedViews(page)).map((v) => v.key).sort((a, b) => String(a).localeCompare(String(b)))).toEqual(["2", "5"]);

  // A digit alone is the first character of the typed length: the camera stays and the value box has the keyboard.
  await page.keyboard.press("2");
  await idle(page);
  expectSamePose(await poseOf(page), inSketch);
  await expect(page.getByTestId("typed-fields")).toHaveAttribute("data-typing", /.+/);

  // The value box has the keys now, also Ctrl + digit: typing has priority, nothing is saved.
  await page.keyboard.press("Control+6");
  await idle(page);
  expect((await storedViews(page)).map((v) => v.key).sort((a, b) => String(a).localeCompare(String(b)))).toEqual(["2", "5"]);

  // The tool ends: the digit jumps to the view again.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("typed-fields")).toHaveCount(0);
  await page.keyboard.press("2");
  await idle(page);
  expectSamePose(await poseOf(page), saved);
  expect(app.errors).toEqual([]);
});

test("with a window on top Shift + arrow leaves the view behind it alone; without the window it turns", async ({ app }) => {
  const { page } = app;
  await openMain(app, "en");
  await idle(page);
  await page.evaluate(() => {
    const { viewport } = (window as unknown as { __halfcube: { viewport: { getTargetView(): object; setView(view: object, animate?: boolean): void } } }).__halfcube;
    viewport.setView({ ...viewport.getTargetView(), azimuth: 0, elevation: Math.PI / 2 }, false);
  });
  const eye = () => page.evaluate(() => (window as unknown as { __halfcube: { viewport: { getTargetView(): unknown } } }).__halfcube.viewport.getTargetView());
  const start = await eye();
  await openWindowWithoutFocus(page);
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Control+Shift+ArrowDown");
  expect(await eye()).toEqual(start);
  await closeWindowWithEsc(page);
  await page.keyboard.press("Shift+ArrowRight");
  await expect.poll(eye).not.toEqual(start);
});
