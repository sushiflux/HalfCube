// Shared building blocks of the specs that operate the body functions with the real mouse and keyboard (loft, sweep, solids, extrude, hole, revolve,
// appearance, components, dimensions): the scene before the tool under test is made through the program's own commands, the tool itself is only ever
// driven through its dialog and the clicks in the 3D view. What this file holds: sketches made by commands, opening a dialog from its menu, the camera
// framed on the points a test clicks, confirming a dialog, the committed bodies, undo by the button, and saving and opening the project again.
import type { Page } from "@playwright/test";
import { expect, fileMenu, readDocument, saveAs, type FilesHarness } from "./files.ts";
import { bodyShown, lookAt, must, openFromMenu, pickAt, snapshot, type V3 } from "./block4.ts";
import { bodies, modelSettled, type BodyFacts } from "./block5.ts";
import { clickAt, clientNow } from "./faces.ts";

export { bodies, modelSettled, type BodyFacts };

/** A shape of a sketch made by commands: a rectangle by two corners, a circle by centre and diameter, a line by its ends (a construction line when `construction`). */
export type Shape =
  | { rect: readonly [number, number, number, number] }
  | { circle: readonly [number, number, number] }
  | { line: readonly [number, number, number, number]; construction?: boolean };

/** Where a sketch lies: an origin plane or a construction plane (its step id). */
export type Where = { plane: "xy" | "xz" | "yz" } | { constructionPlane: string };

/** The frame of a sketch in the world: its origin and the directions of its two axes and of its normal. */
export interface Frame {
  origin: V3;
  u: V3;
  v: V3;
  normal: V3;
}

/** The world point of the sketch point `(u, v)`, lifted `lift` mm along the sketch's normal. */
export const worldOf = (frame: Frame, u: number, v: number, lift = 0): V3 => [0, 1, 2].map((i) => frame.origin[i]! + frame.u[i]! * u + frame.v[i]! * v + frame.normal[i]! * lift) as V3;

/** A finished sketch with the given shapes, made through the commands; returns its step id and its frame. Waits until the step is built. */
export async function sketchWith(page: Page, where: Where, shapes: readonly Shape[]): Promise<{ id: string; frame: Frame }> {
  await must(page, "sketch.create", where);
  const frame = await sketchFrame(page);
  for (const s of shapes) {
    if ("rect" in s) await must(page, "sketch.rectangle.add", { corner1: { x: s.rect[0], y: s.rect[1] }, corner2: { x: s.rect[2], y: s.rect[3] } });
    else if ("circle" in s) await must(page, "sketch.circle.add", { center: { x: s.circle[0], y: s.circle[1] }, diameter: `${s.circle[2]} mm` });
    else await must(page, "sketch.line.add", { start: { x: s.line[0], y: s.line[1] }, end: { x: s.line[2], y: s.line[3] }, ...(s.construction ? { construction: true } : {}) });
  }
  const done = await must(page, "sketch.finish", {});
  const id = done.sketch as string;
  await expect(page.getByTestId(`timeline-step-${id}`)).toHaveAttribute("data-state", "ok", { timeout: 30_000 });
  return { id, frame };
}

/** The same, for a test that only needs the id. */
export async function sketchOf(page: Page, where: Where, shapes: readonly Shape[]): Promise<string> {
  return (await sketchWith(page, where, shapes)).id;
}

/** A construction plane parallel to an origin plane, `distance` mm away; returns its step id once it is built. */
export async function levelPlane(page: Page, plane: "xy" | "xz" | "yz", distance: number): Promise<string> {
  const made = await must(page, "constructionPlane.create", { kind: "offset", plane: { kind: "originPlane", plane }, distance: { value: distance, unit: "mm" } });
  const id = made.feature as string;
  await expect(page.getByTestId(`timeline-step-${id}`)).toHaveAttribute("data-state", "ok", { timeout: 30_000 });
  return id;
}

/** The frame the open sketch reports: a test that clicks on what it drew needs where it is. */
export async function sketchFrame(page: Page): Promise<Frame> {
  return page.evaluate(() => {
    type Vec = { x: number; y: number; z: number };
    const view = (window as unknown as { __halfcube: { editor: { getView(): { frame: { origin: Vec; u: Vec; v: Vec; normal: Vec } } } } }).__halfcube.editor.getView();
    const a = (p: Vec): [number, number, number] => [p.x, p.y, p.z];
    return { origin: a(view.frame.origin), u: a(view.frame.u), v: a(view.frame.v), normal: a(view.frame.normal) };
  });
}

/**
 * Opens a function the way the toolbar offers it (the entry of a group's menu) and waits for its dialog. The click is repeated until the dialog stands
 * there: while the engine has not yet answered for a sketch just finished, the entry has no area to start from and the first click does nothing.
 */
export async function openDialog(page: Page, group: string, tool: string, dialog: string): Promise<void> {
  const shown = page.getByTestId(`${dialog}-dialog`);
  await expect(async () => {
    if ((await shown.count()) === 0) await openFromMenu(page, group, tool);
    await expect(shown).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 45_000 });
}

/** The free part of the 3D view: right of the dialog, left of the navigator, above the bottom bar. */
async function freeArea(page: Page): Promise<{ left: number; right: number; top: number; bottom: number }> {
  const rect = (await page.getByTestId("viewport").boundingBox())!;
  const width = await page.evaluate(() => document.documentElement.clientWidth);
  return { left: Math.max(rect.x + 24, 720), right: Math.min(1380, width - 70), top: rect.y + 70, bottom: rect.y + rect.height - 90 };
}

/**
 * Frames the world points the test is going to click in the free part of the view (the camera looks from the direction of the start view), so no click
 * lands under the dialog, the navigator or the bar. Fails when the points do not fit: a wrong precondition is found here, not in the product.
 */
export async function frameAll(page: Page, points: readonly V3[]): Promise<void> {
  const free = await freeArea(page);
  const right: V3 = [0.894, 0.447, 0];
  const up: V3 = [-0.267, 0.534, 0.8];
  let target: V3 = [0, 1, 2].map((i) => points.reduce((sum, p) => sum + p[i]!, 0) / points.length) as V3;
  let distance = 150;
  for (let i = 0; i < 10; i++) {
    await lookAt(page, target, distance);
    const at = await Promise.all(points.map((p) => clientNow(page, p)));
    const [x0, x1] = [Math.min(...at.map((p) => p.x)), Math.max(...at.map((p) => p.x))];
    const [y0, y1] = [Math.min(...at.map((p) => p.y)), Math.max(...at.map((p) => p.y))];
    const fit = Math.max((x1 - x0) / ((free.right - free.left) * 0.7), (y1 - y0) / ((free.bottom - free.top) * 0.7), 0.05);
    const dx = (free.left + free.right) / 2 - (x0 + x1) / 2;
    const dy = (free.top + free.bottom) / 2 - (y0 + y1) / 2;
    if (Math.abs(fit - 1) < 0.15 && Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
    // One millimetre along the camera's right vector, in pixels: how far the picture moves for a move of the target.
    const probe = await clientNow(page, [target[0] + right[0] * 10, target[1] + right[1] * 10, target[2]]);
    const centre = await clientNow(page, target);
    const pxPerMm = Math.max(Math.hypot(probe.x - centre.x, probe.y - centre.y) / 10, 0.01);
    distance = Math.min(Math.max(distance * Math.min(Math.max(fit, 0.5), 2), 20), 2000);
    target = [0, 1, 2].map((k) => target[k]! - (right[k]! * dx) / pxPerMm + (up[k]! * dy) / pxPerMm) as V3;
  }
  await lookAt(page, target, distance);
  for (const p of points) {
    const at = await clientNow(page, p);
    expect(at.x, `the point ${p.join(", ")} is left of the free part of the view`).toBeGreaterThan(free.left);
    expect(at.x, `the point ${p.join(", ")} is right of the free part of the view`).toBeLessThan(free.right);
    expect(at.y, `the point ${p.join(", ")} is above the free part of the view`).toBeGreaterThan(free.top);
    expect(at.y, `the point ${p.join(", ")} is below the free part of the view`).toBeLessThan(free.bottom);
  }
}

/** OK of a dialog: waits until it is enabled (the engine has answered for the preview), clicks it, waits until the dialog is gone. */
export async function confirm(page: Page, dialog: string): Promise<void> {
  try {
    await expect(page.getByTestId(`${dialog}-ok`)).toBeEnabled({ timeout: 30_000 });
  } catch (error) {
    // The text of the dialog says why it cannot be confirmed; it goes into the report.
    const said = await page.getByTestId(`${dialog}-dialog`).innerText().catch(() => "(the dialog is gone)");
    throw new Error(`OK of "${dialog}" stays disabled. The dialog says: ${said.replace(/\s+/g, " ")}\n${String(error)}`);
  }
  await page.getByTestId(`${dialog}-ok`).click();
  try {
    await expect(page.getByTestId(`${dialog}-dialog`)).toHaveCount(0, { timeout: 30_000 });
  } catch (error) {
    // The card of the failure (or the text of the dialog) says why the step was not made; it goes into the report.
    const card = await page.getByTestId(`${dialog}-failure`).innerText().catch(() => "(no failure card)");
    const said = await page.getByTestId(`${dialog}-dialog`).innerText().catch(() => "(the dialog is gone)");
    throw new Error(`The dialog "${dialog}" stays open after OK. Failure card: ${card.replace(/\s+/g, " ")}. Dialog: ${said.replace(/\s+/g, " ")}\n${String(error)}`);
  }
}

/** Waits for exactly `count` committed bodies of the shown model and returns them (sorted by id). */
export async function expectBodies(page: Page, count: number): Promise<BodyFacts[]> {
  await expect.poll(async () => (await bodies(page)).length, { message: `${count} committed bodies`, timeout: 30_000 }).toBe(count);
  await modelSettled(page);
  return bodies(page);
}

/** The volume of a body is the value calculated by hand: compared to 8 digits relative (the kernel's own float error is far below). */
export async function expectVolume(page: Page, id: string, expected: number, relative = 1e-6): Promise<void> {
  await expect
    .poll(async () => {
      const found = (await bodies(page)).find((b) => b.id === id);
      return found ? Math.abs(found.volume / expected - 1) : Number.POSITIVE_INFINITY;
    }, { message: `the volume of ${id} is ${expected}`, timeout: 30_000 })
    .toBeLessThan(relative);
}

/** The step of the timeline with this id, as the document stores it. */
export async function stepOf(page: Page, id: string): Promise<Record<string, unknown>> {
  const found = (await snapshot(page)).timeline.find((f) => f.id === id);
  expect(found, `the step ${id} is in the timeline`).toBeDefined();
  return found!;
}

/** The last step of the timeline. */
export async function lastStep(page: Page): Promise<Record<string, unknown>> {
  return (await snapshot(page)).timeline.at(-1)!;
}

/** One undo through the button of the window; the step count of the timeline drops by one. */
export async function undoStep(page: Page): Promise<void> {
  const before = (await snapshot(page)).timeline.length;
  await page.getByTestId("undo").click();
  await expect.poll(async () => (await snapshot(page)).timeline.length, { message: "the step is taken back" }).toBe(before - 1);
}

/** Saves the project, starts a new one, opens the file again with the menu, and waits until the bodies are built again. */
export async function saveAndReopen(page: Page, files: FilesHarness, name: string, bodyCount: number): Promise<void> {
  const target = files.path(name);
  await saveAs(page, files, target);
  await fileMenu(page, "new");
  await expect.poll(async () => (await readDocument(page)).timeline).toEqual([]);
  await files.answerOpen(target);
  await fileMenu(page, "open");
  await expect(page.getByTestId("document-name")).toHaveText(name);
  await expect.poll(async () => (await bodies(page)).length, { timeout: 60_000 }).toBe(bodyCount);
  await modelSettled(page);
}

/** Waits until the body of this id is in the shown model (its faces and edges are known to the pick). */
export const bodyBuilt = bodyShown;

/** A click on a world point with a key held (Shift or Control add to a choice or take from it); the pick under it must be `kind`. */
export async function clickWorldWith(page: Page, key: "Shift" | "Control", p: V3, kind: string): Promise<void> {
  const at = await clientNow(page, p);
  await expect.poll(async () => (await pickAt(page, at))?.kind, { message: `the pick at ${JSON.stringify(p)}` }).toBe(kind);
  await page.keyboard.down(key);
  try {
    await clickAt(page, at);
  } finally {
    await page.keyboard.up(key);
  }
}

/** How many areas the pick field of a dialog shows as chosen: one shows its name ("Area 2 · Sketch1"), several show "3 selected". */
export async function chosenCount(page: Page, field: string): Promise<number> {
  const text = (await page.getByTestId(field).innerText()).trim();
  const several = /^(\d+) selected/.exec(text);
  if (several) return Number(several[1]);
  return /Area \d/.test(text) ? 1 : 0;
}
