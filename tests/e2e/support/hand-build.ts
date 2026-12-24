// Building blocks for a test that builds a whole part the way a person does: only the mouse and the keyboard, no command interface and no hook that changes the
// document. What is here: the parameter dialog, the offset plane, a sketch on a plane (rectangles and circles by clicks, dimensions from the origin by clicking the
// origin and a line and typing the formula), the extrude and fillet dialogs, renaming in the browser tree, the appearance of a body, and the camera moved the
// way a person turns the view. Reading the program's state (the sketch view, the bodies, the document) is allowed and is how the checks look.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect } from "./fixtures.ts";
import { clientNow } from "./faces.ts";
import { pickAt, snapshot, type V3 } from "./block4.ts";
import { bodies, modelSettled } from "./block5.ts";
import { assignAppearance, selectBody } from "./materials.ts";
import { at, chooseTool, click, clickAt, pxPerMm, readView, sessionState, settled } from "./sketch-drive.ts";
import { openTool } from "./tools.ts";

/** One picture per step of a hand-built part, when the environment names a folder for them (the file name is the step number and its name). */
export async function stepShot(page: Page, number: number, name: string): Promise<void> {
  const folder = process.env.HALFCUBE_E2E_STEP_SHOTS;
  if (!folder) return;
  mkdirSync(folder, { recursive: true });
  await page.screenshot({ path: join(folder, `${String(number).padStart(2, "0")}-${name}.png`) });
}

// --- parameters ----------------------------------------------------------------------------------------------------------------------------------------

/** Opens the dialog "Parameters" from the menu "Modify", adds the rows by hand (name, then the text of the formula) and closes it. */
export async function addParameters(page: Page, rows: readonly (readonly [string, string])[]): Promise<void> {
  await page.getByTestId("toolgroup-modify-menu").click();
  await page.getByTestId("toolmenu-parameters").click();
  await expect(page.getByTestId("parameters-dialog")).toBeVisible();
  for (const [name, expression] of rows) {
    await page.getByTestId("param-add").click();
    await page.getByTestId("param-new-name").fill(name);
    await page.getByTestId("param-new-expression").fill(expression);
    await page.getByTestId("param-create").click();
    await expect(page.getByTestId("param-new")).toHaveCount(0);
  }
  await page.getByTestId("param-close").click();
  await expect(page.getByTestId("parameters-dialog")).toHaveCount(0);
}

/** Changes the formula of a parameter in the dialog: the cell is typed into and Enter is pressed. */
export async function setParameter(page: Page, name: string, expression: string): Promise<void> {
  await page.getByTestId("toolgroup-modify-menu").click();
  await page.getByTestId("toolmenu-parameters").click();
  await expect(page.getByTestId("parameters-dialog")).toBeVisible();
  const id = await page.evaluate((n) => {
    const field = Array.from(document.querySelectorAll<HTMLInputElement>('[data-testid^="param-name-"]')).find((i) => i.value === n)!;
    return field.getAttribute("data-testid")!.slice("param-name-".length);
  }, name);
  const cell = page.getByTestId(`param-expression-${id}`);
  await cell.fill(expression);
  await cell.press("Enter");
  await expect(cell).toHaveValue(expression);
  await page.getByTestId("param-close").click();
  await expect(page.getByTestId("parameters-dialog")).toHaveCount(0);
}

// --- the view ------------------------------------------------------------------------------------------------------------------------------------------

type Pose = { target: V3; eye: V3; up: V3; orthoHeight: number; projection: string };

/** Turns the camera of the 3D view onto `target`, looking from the direction `dir` (towards the target), `distance` mm away, with Z up. */
export async function viewFrom(page: Page, target: V3, dir: V3, distance: number): Promise<void> {
  await page.evaluate(
    ([t, d, dist]) => {
      const vp = (window as unknown as { __halfcube: { viewport: { getCameraPose(): Pose; setCameraPose(p: unknown, animate: boolean): void } } }).__halfcube.viewport;
      const pose = vp.getCameraPose();
      const n = Math.hypot(...d);
      const e = d.map((c) => c / n);
      const eye = [t[0] + e[0]! * dist, t[1] + e[1]! * dist, t[2] + e[2]! * dist];
      const dot = e[2]!;
      // Straight from above or below the world Z axis cannot be the screen up: the world Y axis is.
      const raw = Math.abs(dot) > 0.9999 ? [0, 1, 0] : [-dot * e[0]!, -dot * e[1]!, 1 - dot * e[2]!];
      const len = Math.hypot(...raw);
      const up = raw.map((c) => c / len);
      const orthoHeight = (pose.orthoHeight * dist) / Math.hypot(...pose.eye.map((v, i) => v - pose.target[i]!));
      vp.setCameraPose({ ...pose, target: t, eye, up, orthoHeight }, false);
    },
    [target, dir, distance] as const,
  );
  await cameraStill(page, target);
}

/** Waits until a world point stays on the same pixel (the camera has come to rest). */
export async function cameraStill(page: Page, p: V3): Promise<void> {
  let last = "";
  let still = 0;
  await expect
    .poll(
      async () => {
        const a = await clientNow(page, p);
        const now = `${a.x.toFixed(1)},${a.y.toFixed(1)}`;
        still = now === last ? still + 1 : 0;
        last = now;
        return still;
      },
      { message: "the camera kept moving", intervals: [100], timeout: 15_000 },
    )
    .toBeGreaterThanOrEqual(3);
}

/**
 * Looks at the world points from `dir` so that they lie in the free right part of the window (right of the dialogs, left of the navigator): the target is moved
 * until the middle of the points is in the middle of that part. `distance` sets the scale.
 */
export async function frameFrom(page: Page, points: readonly V3[], dir: V3, distance: number): Promise<void> {
  const centre: V3 = [0, 1, 2].map((i) => points.reduce((s, p) => s + p[i]!, 0) / points.length) as V3;
  const n = Math.hypot(...dir);
  const e = dir.map((c) => c / n) as V3;
  // The screen axes in the world: right = view direction x up, up = right x view direction (the view direction is -e).
  const dot = e[2];
  const upRaw: V3 = Math.abs(dot) > 0.9999 ? [0, 1, 0] : [-dot * e[0], -dot * e[1], 1 - dot * e[2]];
  const ul = Math.hypot(...upRaw);
  const up = upRaw.map((c) => c / ul) as V3;
  const view: V3 = [-e[0], -e[1], -e[2]];
  const right: V3 = [view[1] * up[2] - view[2] * up[1], view[2] * up[0] - view[0] * up[2], view[0] * up[1] - view[1] * up[0]];
  let target = centre;
  for (let i = 0; i < 4; i++) {
    await viewFrom(page, target, dir, distance);
    const probe = await clientNow(page, [target[0] + right[0] * 10, target[1] + right[1] * 10, target[2] + right[2] * 10]);
    const here = await clientNow(page, target);
    const pxPerMm = Math.max(Math.hypot(probe.x - here.x, probe.y - here.y) / 10, 0.01);
    const mid = await clientNow(page, centre);
    const wantX = 960;
    const wantY = 470;
    const dx = wantX - mid.x;
    const dy = wantY - mid.y;
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
    target = [0, 1, 2].map((k) => target[k]! - (right[k]! * dx) / pxPerMm + (up[k]! * dy) / pxPerMm) as V3;
  }
  await viewFrom(page, target, dir, distance);
}

/** The ids of the committed bodies. */
export async function bodyIds(page: Page): Promise<string[]> {
  return (await bodies(page)).map((b) => b.id);
}

// --- planes ---------------------------------------------------------------------------------------------------------------------------------------------

/** The step id of the last step of the document. */
export async function lastStepId(page: Page): Promise<string> {
  return (await snapshot(page)).timeline.at(-1)!.id as string;
}

/** Renames a construction step in the browser tree: its row, F2, the new name, Enter. */
export async function renameDatum(page: Page, id: string, name: string): Promise<void> {
  await page.getByTestId(`tree-row-datum:${id}`).click();
  await page.keyboard.press("F2");
  const field = page.getByTestId("tree-rename");
  await expect(field).toBeFocused();
  await field.fill(name);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await snapshot(page)).timeline.find((f) => f.id === id)?.name).toBe(name);
}

/** The tool "Offset plane": the origin plane is clicked in the browser tree, the distance typed, OK; the new step gets its name. Returns its id. */
export async function offsetPlane(page: Page, plane: "xy" | "xz" | "yz", distance: string, name: string): Promise<string> {
  await page.getByTestId("tool-constructionPlane-offset").click();
  await expect(page.getByTestId("construction-dialog")).toBeVisible();
  await page.getByTestId(`tree-row-plane:${plane}`).click();
  await page.getByTestId("construction-distance").fill(distance);
  await expect(page.getByTestId("construction-ok")).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId("construction-ok").click();
  await expect(page.getByTestId("construction-dialog")).toHaveCount(0);
  const id = await lastStepId(page);
  await renameDatum(page, id, name);
  return id;
}

// --- sketches -------------------------------------------------------------------------------------------------------------------------------------------

/** Starts a sketch: the tool "Sketch", then the row of the origin plane or of the construction plane in the browser tree. */
export async function startSketch(page: Page, where: { plane: "xy" | "xz" | "yz" } | { datum: string }): Promise<void> {
  const hint = page.getByTestId("pick-plane-hint");
  const palette = page.getByTestId("sketch-palette");
  await page.getByTestId("tool-sketch").click();
  await expect(hint.or(palette)).toBeVisible({ timeout: 30_000 });
  // A construction plane that is still selected carries the sketch at once; otherwise the tool asks for the plane.
  if (await hint.isVisible()) await page.getByTestId("datum" in where ? `tree-row-datum:${where.datum}` : `tree-row-plane:${where.plane}`).click();
  await expect(palette).toBeVisible({ timeout: 30_000 });
  await settled(page);
}

/** The free part of the sketch view (pixels): right of the hint, left of the palette, above the bar at the bottom. */
const FREE = { x0: 320, x1: 1150, y0: 215, y1: 725 };

/** Zooms with the wheel and pans with the middle button until the box (sketch units) fills the free part of the view. */
export async function viewBox(page: Page, u0: number, v0: number, u1: number, v1: number): Promise<void> {
  const { x0, x1, y0, y1 } = FREE;
  const want = Math.min((x1 - x0) / (u1 - u0), (y1 - y0) / (v1 - v0)) * 0.92;
  await page.mouse.move((x0 + x1) / 2, (y0 + y1) / 2);
  await expect
    .poll(
      async () => {
        const ratio = want / (await pxPerMm(page));
        if (Math.abs(ratio - 1) < 0.08) return true;
        await page.mouse.wheel(0, ratio > 1 ? -100 : 100);
        return false;
      },
      { message: "the zoom of the sketch view", intervals: [150], timeout: 30_000 },
    )
    .toBe(true);
  const here = await at(page, (u0 + u1) / 2, (v0 + v1) / 2);
  const dx = (x0 + x1) / 2 - here.x;
  const dy = (y0 + y1) / 2 - here.y;
  if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
    await page.mouse.move(700, 400);
    await page.mouse.down({ button: "middle" });
    await page.mouse.move(700 + dx / 2, 400 + dy / 2, { steps: 4 });
    await page.mouse.move(700 + dx, 400 + dy, { steps: 4 });
    await page.mouse.up({ button: "middle" });
  }
  await settled(page);
}

/** What the sketch layer picks at a page pixel (the thing a click there would hit), or null. */
export async function sketchPick(page: Page, x: number, y: number): Promise<{ kind: string; id?: string; axis?: string } | null> {
  return page.evaluate(
    ([px, py]) => {
      const host = document.querySelector("[data-testid='viewport']")!.getBoundingClientRect();
      const layer = (window as unknown as { __halfcube: { layer: { pick(x: number, y: number): { kind: string; id?: string; axis?: string } | null } } }).__halfcube.layer;
      return layer.pick(px - host.left, py - host.top);
    },
    [x, y] as const,
  );
}

/** Draws a rectangle with the tool "Rectangle": two clicks at the corners (sketch units). Waits for its four lines. */
export async function drawRectangle(page: Page, a: readonly [number, number], b: readonly [number, number]): Promise<void> {
  const before = (await readView(page)).lines.length;
  await chooseTool(page, "rectangle");
  await clickAt(page, [a[0], a[1]], [b[0], b[1]]);
  await expect.poll(async () => (await readView(page)).lines.length).toBe(before + 4);
}

/** Draws a circle with the tool "Circle": a click at the centre, a click on the rim. Returns the id of the circle. */
export async function drawCircle(page: Page, centre: readonly [number, number], radius: number): Promise<string> {
  const before = (await readView(page)).circles.map((c) => c.id);
  await chooseTool(page, "circle");
  await clickAt(page, [centre[0], centre[1]], [centre[0] + radius, centre[1]]);
  await expect.poll(async () => (await readView(page)).circles.length).toBe(before.length + 1);
  return (await readView(page)).circles.find((c) => !before.includes(c.id))!.id;
}

interface LineBox {
  id: string;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** The lines of the open sketch with the extent of each (sketch units). */
export async function lineBoxes(page: Page): Promise<LineBox[]> {
  const v = await readView(page);
  return v.lines.map((l) => {
    const a = v.points.find((p) => p.id === l.p1)!;
    const b = v.points.find((p) => p.id === l.p2)!;
    return { id: l.id, x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), y0: Math.min(a.y, b.y), y1: Math.max(a.y, b.y) };
  });
}

/** The line on one side of a rectangle that lies inside `box` (u0, v0, u1, v1): the leftmost or rightmost upright line, the lowest or highest level line. */
export async function sideOf(page: Page, which: "left" | "right" | "bottom" | "top", box: readonly [number, number, number, number]): Promise<string> {
  const inside = (await lineBoxes(page)).filter((l) => l.x0 >= box[0] - 1e-6 && l.x1 <= box[2] + 1e-6 && l.y0 >= box[1] - 1e-6 && l.y1 <= box[3] + 1e-6);
  const upright = inside.filter((l) => Math.abs(l.x1 - l.x0) < 1e-6);
  const level = inside.filter((l) => Math.abs(l.y1 - l.y0) < 1e-6);
  const found = { left: () => upright.sort((a, b) => a.x0 - b.x0)[0], right: () => upright.sort((a, b) => b.x0 - a.x0)[0], bottom: () => level.sort((a, b) => a.y0 - b.y0)[0], top: () => level.sort((a, b) => b.y0 - a.y0)[0] }[which]();
  if (!found) throw new Error(`no ${which} line of a rectangle in the box ${box.join(", ")}`);
  return found.id;
}

/** A pixel on a line where a click picks exactly that line (not a dimension or a label that crosses it). */
async function lineSpot(page: Page, id: string): Promise<{ x: number; y: number }> {
  const v = await readView(page);
  const l = v.lines.find((x) => x.id === id)!;
  const a = v.points.find((p) => p.id === l.p1)!;
  const b = v.points.find((p) => p.id === l.p2)!;
  for (const t of [0.5, 0.35, 0.65, 0.25, 0.75, 0.15, 0.85]) {
    const p = await at(page, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
    const hit = await sketchPick(page, p.x, p.y);
    if (hit?.kind === "line" && hit.id === id) return p;
  }
  throw new Error(`no free pixel on the line ${id}: other dimensions or lines lie on all of it`);
}

/** Where the label of a dimension is put: a point of the sketch (units of the sketch), and optionally the row or the column it must stay on. */
export interface LabelAt {
  at: readonly [number, number];
  /** "y": the label slides along its row (a horizontal distance keeps its row); "x": along its column. */
  lock?: "x" | "y";
}

/** A free pixel for the label of a dimension, as near as possible to the wanted point: nothing is picked there nor beside it (a label is about 64 px wide). */
async function labelSpot(page: Page, want: LabelAt): Promise<{ x: number; y: number }> {
  const target = await at(page, want.at[0], want.at[1]);
  const candidates: [number, number, number][] = [];
  for (let x = FREE.x0 + 20; x <= FREE.x1 - 10; x += 6) {
    for (let y = FREE.y0 + 10; y <= FREE.y1 - 10; y += 6) {
      if (want.lock === "y" && Math.abs(y - target.y) > 3) continue;
      if (want.lock === "x" && Math.abs(x - target.x) > 3) continue;
      candidates.push([x, y, Math.hypot(x - target.x, y - target.y)]);
    }
  }
  candidates.sort((a, b) => a[2] - b[2]);
  for (const [x, y] of candidates) {
    let free = true;
    for (const [dx, dy] of [[0, 0], [-32, 0], [32, 0], [0, -8], [0, 8]] as const) {
      if (await sketchPick(page, x + dx, y + dy)) {
        free = false;
        break;
      }
    }
    if (free) return { x, y };
  }
  throw new Error(`no free pixel for the label of the dimension near ${want.at.join(", ")}`);
}

/** The text a dimension was typed with must be what the sketch stored: a formula as its expression, a plain number as its value. */
async function expectTyped(page: Page, what: string, text: string): Promise<void> {
  const d = (await readView(page)).dimensions.at(-1)!;
  const plain = /^[0-9.,]+( mm)?$/.test(text);
  const ok = plain ? Math.abs(d.value.value - parseFloat(text.replace(",", "."))) < 1e-3 : d.value.expression === text;
  if (!ok) throw new Error(`${what}: typed "${text}", the sketch stored "${d.value.expression}" = ${d.value.value}`);
}

/** The tool tells what it waits for next (its prompt): a click made too early would be lost, so every click waits for the answer to the one before. */
async function expectPrompt(page: Page, prompt: string): Promise<void> {
  await expect.poll(async () => (await sessionState(page)).prompt, { message: `the dimension tool waits for "${prompt}"` }).toBe(prompt);
}

/** The value box of a new dimension: waits for the dimension, types the text, checks the field holds it, presses Enter. */
async function typeValue(page: Page, count: number, text: string): Promise<void> {
  // The dimension is made with its measured value first (the engine answers), then the box shows it; typing before that would be lost.
  await expect.poll(async () => (await readView(page)).dimensions.length).toBe(count);
  const input = page.getByTestId("dim-input");
  await expect(input).toBeVisible();
  await input.fill(text);
  await expect(input).toHaveValue(text);
  await input.press("Enter");
  await expect(page.getByTestId("dim-box")).toHaveCount(0);
}

/** Starts a dimension from the origin: the tool "Dimension", then a click on the origin, whatever lies over it (a filled area, the lines and numbers of other dimensions). */
async function startFromOrigin(page: Page): Promise<void> {
  await chooseTool(page, "dimension");
  await expectPrompt(page, "dimensionFirst");
  await click(page, await at(page, 0, 0));
  await expectPrompt(page, "dimensionSecond");
}

/** The distance of a line from the origin: the tool "Dimension", a click on the origin, a click on the line, a click for the label, the formula typed. */
export async function dimensionFromOrigin(page: Page, lineId: string, text: string, label: LabelAt): Promise<void> {
  const before = (await readView(page)).dimensions.length;
  await startFromOrigin(page);
  await click(page, await lineSpot(page, lineId));
  await expectPrompt(page, "dimensionPlace");
  await click(page, await labelSpot(page, label));
  await typeValue(page, before + 1, text);
  await expectTyped(page, `dimension of ${lineId}`, text);
}

/** The horizontal ("x") or vertical ("y") distance of a circle's centre from the origin: the label is put beyond both points (a row or column outside of them decides which). */
export async function dimensionCentre(page: Page, circleId: string, direction: "x" | "y", text: string, label: LabelAt): Promise<void> {
  const before = (await readView(page)).dimensions.length;
  const v = await readView(page);
  const centre = v.points.find((p) => p.id === v.circles.find((c) => c.id === circleId)!.center)!;
  await startFromOrigin(page);
  const spot = await at(page, centre.x, centre.y);
  expect((await sketchPick(page, spot.x, spot.y))?.kind, "the centre of the circle can be picked").toBe("point");
  await click(page, spot);
  await expectPrompt(page, "dimensionPlace");
  await click(page, await labelSpot(page, label));
  await typeValue(page, before + 1, text);
  const made = (await readView(page)).dimensions.at(-1)!;
  expect(made.kind, `the label's place makes a ${direction === "x" ? "horizontal" : "vertical"} distance`).toBe(direction === "x" ? "distanceX" : "distanceY");
  await expectTyped(page, `distance of ${circleId}`, text);
}

/** The circle tool makes the diameter dimension itself, from the two clicks: it must say this diameter. */
export async function expectDiameter(page: Page, circleId: string, mm: number): Promise<void> {
  const d = (await readView(page)).dimensions.find((x) => x.kind === "diameter" && x.refs[0] === circleId);
  expect(d, `the diameter dimension of ${circleId}`).toBeDefined();
  expect(d!.value.value).toBeCloseTo(mm, 3);
}

/** One side of a rectangle: its line and the formula of its distance from the origin and where the label goes. */
export interface SideDim {
  text: string;
  label: LabelAt;
}

/**
 * The four distances of a rectangle from the origin, in the order of `order`.
 * `box` names the rectangle (its corners, a little outside).
 */
export async function dimensionRectangle(
  page: Page,
  box: readonly [number, number, number, number],
  sides: Partial<Record<"left" | "right" | "bottom" | "top", SideDim>>,
  order: readonly ("left" | "right" | "bottom" | "top")[] = ["bottom", "top", "left", "right"],
): Promise<void> {
  for (const side of order) {
    const d = sides[side];
    if (!d) continue;
    await dimensionFromOrigin(page, await sideOf(page, side, box), d.text, d.label);
  }
}

/** Ends the sketch with the button "Finish sketch" and returns the id of its step. */
export async function finishSketch(page: Page): Promise<string> {
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("finish-sketch")).toHaveCount(0);
  return lastStepId(page);
}

/** The sketch says it is fully defined. */
export async function expectFullyDefined(page: Page): Promise<void> {
  await expect.poll(async () => (await readView(page)).dof, { message: "the sketch is fully defined" }).toBe(0);
  expect((await readView(page)).status).toBe("solved");
}

// --- extrude ------------------------------------------------------------------------------------------------------------------------------------------

export interface ExtrudeInput {
  /** World points whose area is clicked (the first one plainly, the others with Shift); none: the sketch has one area and the dialog takes it. */
  areas?: readonly V3[];
  /** The way the view looks at them (framing before the clicks). */
  from?: V3;
  distance: string;
  /** "Two sides": the second distance. */
  distance2?: string;
  startOffset?: string;
  /** The button with the arrows: the other direction. */
  flip?: boolean;
  operation: "new" | "join" | "cut";
  /** The body a join or a cut works on (its row in the list of the dialog). */
  target?: string;
}

/** Runs the tool "Extrude" the way the toolbar offers it and confirms it. A hidden sketch is shown first by the caller. */
export async function extrude(page: Page, input: ExtrudeInput): Promise<void> {
  await page.getByTestId("tool-extrude").click();
  const dialog = page.getByTestId("extrude-dialog");
  const hint = page.getByTestId("pick-profile-hint");
  await expect(dialog.or(hint)).toBeVisible({ timeout: 30_000 });
  if (await hint.isVisible()) {
    expect(input.areas, "the tool asks for an area: the test names where to click").toBeDefined();
    if (input.from) await frameFrom(page, input.areas!, input.from, 700);
    const [first, ...more] = input.areas!;
    const at1 = await clientNow(page, first!);
    await expect.poll(async () => ((await pickAt(page, at1)) as { kind?: string } | null)?.kind).toBe("profile");
    await click(page, at1);
    await expect(dialog).toBeVisible({ timeout: 15_000 });
    let n = 1;
    for (const p of more) {
      const a = await clientNow(page, p);
      await expect.poll(async () => ((await pickAt(page, a)) as { kind?: string } | null)?.kind).toBe("profile");
      await page.keyboard.down("Shift");
      try {
        await click(page, a);
      } finally {
        await page.keyboard.up("Shift");
      }
      n++;
      await expect(page.getByTestId("extrude-profile")).toContainText(`${n}`);
    }
  } else if (input.areas && input.areas.length > 0) {
    throw new Error("the dialog opened by itself: its area was chosen already");
  }
  if (input.distance2 !== undefined) {
    await page.getByTestId("extrude-two-sides").click();
    await page.getByTestId("extrude-distance2").fill(input.distance2);
  }
  if (input.flip) await page.getByTestId("extrude-flip").click();
  await page.getByTestId("extrude-distance").fill(input.distance);
  if (input.startOffset !== undefined) await page.getByTestId("extrude-start-offset").fill(input.startOffset);
  if (input.operation !== "new") {
    await page.getByTestId(`extrude-${input.operation === "join" ? "join" : "cut"}`).click();
    const t = page.getByTestId(`extrude-target-${input.target}`);
    await t.scrollIntoViewIfNeeded();
    await expect(t).toBeVisible();
    if (!(await t.isChecked())) await t.click();
    await expect(t).toBeChecked();
  }
  await confirmDialog(page, "extrude");
}

/** OK of a dialog: waits until it is enabled, clicks it, waits until the dialog is gone; the dialog's own words go into the failure. */
export async function confirmDialog(page: Page, dialog: string): Promise<void> {
  try {
    await expect(page.getByTestId(`${dialog}-ok`)).toBeEnabled({ timeout: 30_000 });
  } catch (error) {
    const said = await page.getByTestId(`${dialog}-dialog`).innerText().catch(() => "(the dialog is gone)");
    throw new Error(`OK of "${dialog}" stays disabled. The dialog says: ${said.replace(/\s+/g, " ")}\n${String(error)}`);
  }
  await page.getByTestId(`${dialog}-ok`).click();
  try {
    await expect(page.getByTestId(`${dialog}-dialog`)).toHaveCount(0, { timeout: 30_000 });
  } catch (error) {
    const card = await page.getByTestId(`${dialog}-failure`).innerText().catch(() => "(no failure card)");
    throw new Error(`The dialog "${dialog}" stays open after OK. Failure card: ${card.replace(/\s+/g, " ")}\n${String(error)}`);
  }
  await modelSettled(page);
}

/** Every step of the timeline shows its state "ok" (no step is red); returns how many steps there are. */
export async function expectStepsOk(page: Page): Promise<number> {
  const steps = page.locator("[data-testid^='timeline-step-']");
  await expect.poll(async () => (await steps.evaluateAll((els) => els.map((e) => e.getAttribute("data-state")))).filter((s) => s !== "ok").length, { message: "a step is not ok" }).toBe(0);
  return steps.count();
}

// --- fillet -------------------------------------------------------------------------------------------------------------------------------------------

export interface EdgeSpot {
  /** A point on the edge. */
  at: V3;
  /** From which side the camera looks at it (the edge must be seen from there). */
  from: V3;
}

/** The tool "Fillet": its dialog opens, the edges are clicked one after the other (the camera is turned to each), the radius is typed (a number or a formula), OK. */
export async function fillet(page: Page, radius: string, spots: readonly EdgeSpot[]): Promise<void> {
  await page.keyboard.press("Escape");
  await openTool(page, "modify", "fillet");
  await expect(page.getByTestId("fillet-dialog")).toBeVisible();
  for (const s of spots) {
    await viewFrom(page, s.at, s.from, 110);
    const a = await clientNow(page, s.at);
    await expect.poll(async () => ((await pickAt(page, a)) as { kind?: string } | null)?.kind, { message: `an edge at ${s.at.join(", ")}` }).toBe("edge");
    await click(page, a);
  }
  await page.locator("[data-testid^='fillet-radius-']").first().fill(radius);
  await confirmDialog(page, "fillet");
}

// --- bodies -------------------------------------------------------------------------------------------------------------------------------------------

/** Renames a body in the browser tree: its row, F2, the name, Enter. */
export async function renameBody(page: Page, id: string, name: string): Promise<void> {
  await page.getByTestId(`tree-row-body:${id}`).click();
  await page.keyboard.press("F2");
  const field = page.getByTestId("tree-rename");
  await expect(field).toBeVisible();
  await field.fill(name);
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("tree-rename")).toHaveCount(0);
  await expect(page.getByTestId(`tree-row-body:${id}`)).toContainText(name);
}

/** The appearance of a body from the library: its row is chosen, the dialog "Appearance" opened from the menu "Modify", the entry clicked, OK. */
export async function lookOf(page: Page, id: string, libraryKey: string): Promise<void> {
  await selectBody(page, id);
  await assignAppearance(page, libraryKey);
}

/** Shows or hides a body or a sketch with the eye of its row (clicks only when the state is not the wanted one). */
export async function setShown(page: Page, kind: "body" | "sketch", id: string, shown: boolean): Promise<void> {
  const eye = page.getByTestId(`tree-eye-${kind}:${id}`);
  if ((await eye.getAttribute("data-shown")) !== String(shown)) await eye.click();
  await expect(eye).toHaveAttribute("data-shown", String(shown));
}

/** The new body after a step: the id that is in the shown model now and was not before. */
export async function newBodyAfter(page: Page, before: readonly string[]): Promise<string> {
  await expect.poll(async () => (await bodyIds(page)).filter((id) => !before.includes(id)).length).toBe(1);
  return (await bodyIds(page)).find((id) => !before.includes(id))!;
}

export { sessionState };
