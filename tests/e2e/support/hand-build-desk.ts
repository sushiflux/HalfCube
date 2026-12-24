// More building blocks for a part built by hand with the mouse and the keyboard only (see hand-build.ts): the sketch view is zoomed with the wheel and panned with the middle button to
// the thing that is drawn, rectangles get their size typed, corners are rounded with the sketch tool "Fillet" (a click on the corner, the radius typed), circles get their diameter typed,
// distances from the origin are made by clicking the origin, zooming to the line, clicking it and typing the formula, edges are chosen with Shift before the fillet, and the extrude
// dialog is used with the view framed wide enough for several areas.
import type { Page } from "@playwright/test";
import { expect } from "./fixtures.ts";
import { clientNow } from "./faces.ts";
import { pickAt, snapshot, type V3 } from "./block4.ts";
import { confirmDialog, frameFrom, lineBoxes, sketchPick, viewFrom } from "./hand-build.ts";
import { at, chooseTool, click, pxPerMm, readView, sessionState } from "./sketch-drive.ts";
import { openTool } from "./tools.ts";

/** The part of the sketch view (pixels) that is free of the hint at the top, the palette on the right and the bar at the bottom. */
const FREE = { x0: 320, x1: 1150, y0: 215, y1: 725 };

/** The box (u0, v0, u1, v1 in sketch units) the view was last zoomed to; null after a new sketch was opened. */
let current: string | null = null;

/** Forget the zoom: call this when another sketch has been opened. */
export function forgetView(): void {
  current = null;
}

const prompt = async (page: Page): Promise<string> => (await sessionState(page)).prompt;
const expectPrompt = (page: Page, wanted: string): Promise<void> => expect.poll(() => prompt(page), { message: `the tool waits for "${wanted}"` }).toBe(wanted);

/** A pixel of the 3D canvas near the middle of the view that no badge or label covers (the wheel and the middle button only work there). */
async function canvasSpot(page: Page): Promise<[number, number]> {
  const spot = await page.evaluate(() => {
    let best: [number, number, number] | null = null;
    for (let x = 330; x <= 1140; x += 15) {
      for (let y = 225; y <= 715; y += 15) {
        const e = document.elementFromPoint(x, y);
        if (e && e.tagName === "CANVAS") {
          const d = Math.hypot(x - 735, y - 470);
          if (!best || d < best[2]) best = [x, y, d];
        }
      }
    }
    return best;
  });
  if (!spot) throw new Error("no free pixel of the view for the wheel");
  return [spot[0], spot[1]];
}

/** Waits until the camera of the sketch view stands still (it turns to a new sketch plane in an animation): the origin keeps its place and scale on two looks in a row. */
async function viewStill(page: Page): Promise<void> {
  let last = "";
  await expect
    .poll(
      async () => {
        const o = await at(page, 0, 0);
        const now = `${o.x.toFixed(2)},${o.y.toFixed(2)},${(await pxPerMm(page)).toFixed(5)}`;
        const same = now === last;
        last = now;
        return same;
      },
      { message: "the camera of the sketch view stands still", intervals: [150], timeout: 10_000 },
    )
    .toBe(true);
}

/** Pans with the middle button until the middle of the box is at the middle of the free part of the view. One drag moves the view by at most 300 x 250 px so that the pointer stays inside the window; more distance takes several drags. */
async function panTo(page: Page, box: readonly [number, number, number, number], maxDrags: number): Promise<void> {
  const [u0, v0, u1, v1] = box;
  for (let k = 0; k < maxDrags; k++) {
    const here = await at(page, (u0 + u1) / 2, (v0 + v1) / 2);
    if (!Number.isFinite(here.x) || !Number.isFinite(here.y)) throw new Error(`the sketch layer gives no screen position for ${box.join(",")} (scale ${await pxPerMm(page)})`);
    const wantX = (FREE.x0 + FREE.x1) / 2 - here.x;
    const wantY = (FREE.y0 + FREE.y1) / 2 - here.y;
    if (Math.abs(wantX) <= 2 && Math.abs(wantY) <= 2) return;
    const dx = Math.max(-300, Math.min(300, wantX));
    const dy = Math.max(-250, Math.min(250, wantY));
    const spot = await canvasSpot(page);
    await page.mouse.move(spot[0], spot[1]);
    await page.mouse.down({ button: "middle" });
    await page.mouse.move(spot[0] + dx / 2, spot[1] + dy / 2, { steps: 4 });
    await page.mouse.move(spot[0] + dx, spot[1] + dy, { steps: 4 });
    await page.mouse.up({ button: "middle" });
    await expect.poll(async () => { const now = await at(page, (u0 + u1) / 2, (v0 + v1) / 2); return Math.abs(now.x - here.x) + Math.abs(now.y - here.y) > 1; }, { intervals: [100], timeout: 3000 }).toBe(true);
  }
}

/** Zooms with the wheel and pans with the middle button until the box fills the free part of the sketch view. */
export async function zoomTo(page: Page, box: readonly [number, number, number, number]): Promise<void> {
  const key = box.join(",");
  if (current === key) return;
  await viewStill(page);
  const [u0, v0, u1, v1] = box;
  // A new sketch keeps the zoom of the last one: a box far outside the view is first brought near by zooming out around the pointer (the distance shrinks with the scale).
  for (let i = 0; i < 40; i++) {
    const here = await at(page, (u0 + u1) / 2, (v0 + v1) / 2);
    if (Math.hypot(here.x - (FREE.x0 + FREE.x1) / 2, here.y - (FREE.y0 + FREE.y1) / 2) < 700) break;
    const px = await pxPerMm(page);
    const spot = await canvasSpot(page);
    await page.mouse.move(spot[0], spot[1]);
    await page.mouse.wheel(0, 100);
    await expect.poll(async () => Math.abs((await pxPerMm(page)) - px) > 1e-9, { intervals: [100], timeout: 5000 }).toBe(true);
  }
  await panTo(page, box, 60);
  const want = Math.min((FREE.x1 - FREE.x0) / (u1 - u0), (FREE.y1 - FREE.y0) / (v1 - v0)) * 0.92;
  for (let i = 0; i < 40; i++) {
    const px = await pxPerMm(page);
    const ratio = want / px;
    if (Math.abs(ratio - 1) < 0.03) break;
    const spot = await canvasSpot(page);
    await page.mouse.move(spot[0], spot[1]);
    // One wheel step of 100 changes the scale by 16 percent: the nearer to the wanted scale, the smaller the step.
    const step = Math.max(10, Math.min(100, Math.round((100 * Math.abs(Math.log(ratio))) / Math.log(1.162))));
    await page.mouse.wheel(0, ratio > 1 ? -step : step);
    await expect.poll(async () => Math.abs((await pxPerMm(page)) - px) > 1e-9, { intervals: [100], timeout: 5000 }).toBe(true);
  }
  await panTo(page, box, 12);
  // The zoom of the wheel ends in an animation: the clicks that follow need the final place of every point.
  await viewStill(page);
  current = key;
}

// --- drawing --------------------------------------------------------------------------------------------------------------------------------------------------------

/** Rounds one corner with the sketch tool "Fillet": a click on the corner point, the radius typed, Enter. */
export async function roundCorner(page: Page, u: number, v: number, radius: number | string): Promise<void> {
  const before = (await readView(page)).arcs.length;
  await chooseTool(page, "fillet");
  await expectPrompt(page, "filletPick");
  const p = await at(page, u, v);
  const hit = await sketchPick(page, p.x, p.y);
  if (hit?.kind !== "point") throw new Error(`the corner ${u}, ${v} cannot be picked: ${JSON.stringify(hit)}`);
  await click(page, p);
  await expectPrompt(page, "filletRadius");
  await page.keyboard.type(String(radius));
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readView(page)).arcs.length).toBe(before + 1);
  await expectPrompt(page, "select");
}

/** The box to zoom to when a shape is drawn: the shape with a margin. */
function around(u0: number, v0: number, u1: number, v1: number, margin: number): [number, number, number, number] {
  const m = Math.max(Math.abs(u1 - u0), Math.abs(v1 - v0)) * margin;
  return [Math.min(u0, u1) - m, Math.min(v0, v1) - m, Math.max(u0, u1) + m, Math.max(v0, v1) + m];
}

/** A rectangle drawn with two clicks (zoomed onto it first), then its four corners rounded. Its exact place comes later from the dimensions. */
export async function roundedRectangle(page: Page, u0: number, v0: number, u1: number, v1: number, radius: number, margin = 0.25): Promise<void> {
  await zoomTo(page, around(u0, v0, u1, v1, margin));
  const before = (await readView(page)).lines.length;
  await chooseTool(page, "rectangle");
  await click(page, await at(page, u0, v0));
  await click(page, await at(page, u1, v1));
  await expect.poll(async () => (await readView(page)).lines.length).toBe(before + 4);
  for (const [u, v] of [[u1, v1], [u1, v0], [u0, v0], [u0, v1]] as const) await roundCorner(page, u, v, radius);
}

/** A rectangle with its size typed: a click on the first corner, the pointer to the opposite corner, width, Tab, height, Enter. The size is exact; two distances place it. */
export async function typedRectangle(page: Page, u0: number, v0: number, u1: number, v1: number, margin = 0.25): Promise<void> {
  await zoomTo(page, around(u0, v0, u1, v1, margin));
  const before = (await readView(page)).lines.length;
  await chooseTool(page, "rectangle");
  await click(page, await at(page, u0, v0));
  const q = await at(page, u1, v1);
  await page.mouse.move(q.x, q.y, { steps: 3 });
  await page.keyboard.type(String(Math.abs(u1 - u0)));
  await page.keyboard.press("Tab");
  await page.keyboard.type(String(Math.abs(v1 - v0)));
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readView(page)).lines.length).toBe(before + 4);
}

/** A circle: a click on the centre, the pointer aside, the diameter typed, Enter. Returns its id. */
export async function typedCircle(page: Page, u: number, v: number, diameter: number, zoom?: readonly [number, number, number, number]): Promise<string> {
  if (zoom) await zoomTo(page, zoom);
  const before = (await readView(page)).circles.map((c) => c.id);
  await chooseTool(page, "circle");
  await click(page, await at(page, u, v));
  const q = await at(page, u + diameter / 2, v);
  await page.mouse.move(q.x, q.y, { steps: 3 });
  await page.keyboard.type(String(diameter));
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readView(page)).circles.length).toBe(before.length + 1);
  return (await readView(page)).circles.find((c) => !before.includes(c.id))!.id;
}

// --- dimensions -----------------------------------------------------------------------------------------------------------------------------------------------

/** A line of the open sketch: the level (axis "y") or upright (axis "x") line nearest to the place `at` (its coordinate) and `mid` (the middle of its extent). */
export async function lineNear(page: Page, axis: "x" | "y", where: number, mid: number): Promise<{ id: string; x0: number; y0: number; x1: number; y1: number }> {
  const boxes = await lineBoxes(page);
  const level = (l: { y0: number; y1: number }): boolean => Math.abs(l.y1 - l.y0) < 1e-6;
  const upright = (l: { x0: number; x1: number }): boolean => Math.abs(l.x1 - l.x0) < 1e-6;
  const pos = (l: { x0: number; y0: number }): number => (axis === "y" ? l.y0 : l.x0);
  const centre = (l: { x0: number; x1: number; y0: number; y1: number }): number => (axis === "y" ? (l.x0 + l.x1) / 2 : (l.y0 + l.y1) / 2);
  const near = boxes.filter((l) => (axis === "y" ? level(l) : upright(l)) && Math.abs(pos(l) - where) < 2.5);
  if (near.length === 0) throw new Error(`no ${axis === "y" ? "level" : "upright"} line at ${where}; the sketch has ${JSON.stringify(boxes.map((b) => [b.x0, b.y0, b.x1, b.y1].map(Math.round)))}`);
  near.sort((a, b) => Math.abs(centre(a) - mid) - Math.abs(centre(b) - mid) + (Math.abs(pos(a) - where) - Math.abs(pos(b) - where)) * 0.01);
  return near[0]!;
}

/** A pixel on the line inside the free part of the view where a click picks exactly this line. */
async function spotOn(page: Page, l: { id: string; x0: number; y0: number; x1: number; y1: number }): Promise<{ x: number; y: number }> {
  for (const t of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.1, 0.9, 0.05, 0.95]) {
    const p = await at(page, l.x0 + (l.x1 - l.x0) * t, l.y0 + (l.y1 - l.y0) * t);
    if (p.x < FREE.x0 || p.x > FREE.x1 || p.y < FREE.y0 || p.y > FREE.y1) continue;
    const hit = await sketchPick(page, p.x, p.y);
    if (hit?.kind === "line" && hit.id === l.id) return p;
  }
  throw new Error(`no free pixel on the line ${l.id} in the view`);
}

/** A free pixel for the label of a dimension nearest to the target; with a lock the label keeps its row ("y") or its column ("x"). */
async function labelSpot(page: Page, target: { x: number; y: number }, lock?: "x" | "y", region?: (x: number, y: number) => boolean): Promise<{ x: number; y: number }> {
  const candidates: [number, number, number][] = [];
  for (let x = FREE.x0 + 20; x <= FREE.x1 - 10; x += 6) {
    for (let y = FREE.y0 + 10; y <= FREE.y1 - 10; y += 6) {
      if (lock === "y" && Math.abs(y - target.y) > 3) continue;
      if (lock === "x" && Math.abs(x - target.x) > 3) continue;
      if (region && !region(x, y)) continue;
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
  throw new Error("no free pixel for the label of the dimension");
}

/** The tool "Dimension" waits for its first click: the click on the origin, whatever lies over it (the click is confirmed by the next prompt). */
async function clickOrigin(page: Page): Promise<void> {
  await chooseTool(page, "dimension");
  await expectPrompt(page, "dimensionFirst");
  const o = await at(page, 0, 0);
  for (const r of [0, 6, 9, 12, 15]) {
    for (const a of r === 0 ? [0] : [0, 90, 180, 270, 45, 135, 225, 315]) {
      const x = o.x + r * Math.cos((a * Math.PI) / 180);
      const y = o.y + r * Math.sin((a * Math.PI) / 180);
      if ((await sketchPick(page, x, y))?.kind !== "origin") continue;
      await click(page, { x, y });
      try {
        await expect.poll(() => prompt(page), { timeout: 1500 }).toBe("dimensionSecond");
        return;
      } catch {
        // the click was swallowed by something over the origin: try the next pixel
      }
    }
  }
  throw new Error("the origin could not be clicked");
}

/** The value box of a new dimension: waits for the dimension, types the text, checks it, Enter. */
async function typeValue(page: Page, count: number, text: string): Promise<void> {
  await expect.poll(async () => (await readView(page)).dimensions.length).toBe(count);
  const input = page.getByTestId("dim-input");
  await expect(input).toBeVisible();
  await input.fill(text);
  await expect(input).toHaveValue(text);
  await input.press("Enter");
  await expect(page.getByTestId("dim-box")).toHaveCount(0);
  const d = (await readView(page)).dimensions.at(-1)!;
  const plain = /^[0-9.,]+( mm)?$/.test(text);
  const ok = plain ? Math.abs(d.value.value - parseFloat(text.replace(",", "."))) < 1e-3 : d.value.expression === text;
  if (!ok) throw new Error(`typed "${text}", the sketch stored "${d.value.expression}" = ${d.value.value}`);
}

/** What one distance of a line from the origin needs: the line (level "y" or upright "x", its coordinate and the middle of its extent) and the formula; a box to zoom to before the line is clicked. */
export interface LineDistance {
  axis: "x" | "y";
  at: number;
  mid: number;
  text: string;
  zoom?: readonly [number, number, number, number];
}

/** The distance of a line from the origin: the view is zoomed to `wide` (it shows the origin), the origin is clicked, the view may zoom to the line, the line, a place for the label, the formula. */
export async function distanceToLine(page: Page, wide: readonly [number, number, number, number], item: LineDistance): Promise<void> {
  await zoomTo(page, wide);
  const before = (await readView(page)).dimensions.length;
  await clickOrigin(page);
  if (item.zoom) await zoomTo(page, item.zoom);
  const line = await lineNear(page, item.axis, item.at, item.mid);
  const spot = await spotOn(page, line);
  await click(page, spot);
  await expectPrompt(page, "dimensionPlace");
  await click(page, await labelSpot(page, spot));
  await typeValue(page, before + 1, item.text);
}

/** Several distances of lines from the origin, one after the other. */
export async function distancesToLines(page: Page, wide: readonly [number, number, number, number], items: readonly LineDistance[]): Promise<void> {
  for (const item of items) await distanceToLine(page, wide, item);
}

/** The horizontal ("x") or vertical ("y") distance of a circle's centre from the origin: the label lies in a row or column outside both points, which decides the direction. */
export async function distanceToCentre(page: Page, wide: readonly [number, number, number, number], circleId: string, direction: "x" | "y", text: string): Promise<void> {
  await zoomTo(page, wide);
  const v = await readView(page);
  const centre = v.points.find((p) => p.id === v.circles.find((c) => c.id === circleId)!.center)!;
  const before = v.dimensions.length;
  await clickOrigin(page);
  const spot = await at(page, centre.x, centre.y);
  const hit = await sketchPick(page, spot.x, spot.y);
  if (hit?.kind !== "point") throw new Error(`the centre of ${circleId} cannot be picked: ${JSON.stringify(hit)}`);
  await click(page, spot);
  await expectPrompt(page, "dimensionPlace");
  const o = await at(page, 0, 0);
  // The label lies outside both points (that decides the direction), but always inside the free part of the view.
  const target =
    direction === "x"
      ? { x: (o.x + spot.x) / 2, y: Math.min(Math.max(o.y, spot.y) + 60, FREE.y1 - 12) }
      : { x: Math.max(Math.min(o.x, spot.x) - 70, FREE.x0 + 30), y: (o.y + spot.y) / 2 };
  // The row or column of the target first; when a label or line crosses it, any place outside both points will do (below or above for a horizontal distance, left or right for a vertical one).
  const lo = { x: Math.min(o.x, spot.x), y: Math.min(o.y, spot.y) };
  const hi = { x: Math.max(o.x, spot.x), y: Math.max(o.y, spot.y) };
  const regions: ((x: number, y: number) => boolean)[] =
    direction === "x" ? [(_x, y) => y >= hi.y + 30, (_x, y) => y <= lo.y - 30] : [(x) => x <= lo.x - 40, (x) => x >= hi.x + 40];
  let label: { x: number; y: number } | null = null;
  try {
    label = await labelSpot(page, target, direction === "x" ? "y" : "x");
  } catch {
    for (const region of regions) {
      try {
        label = await labelSpot(page, target, undefined, region);
        break;
      } catch {
        // the next region
      }
    }
  }
  if (!label) throw new Error("no free pixel for the label of the dimension");
  await click(page, label);
  await typeValue(page, before + 1, text);
  const made = (await readView(page)).dimensions.at(-1)!;
  expect(made.kind, "the place of the label makes the wanted direction").toBe(direction === "x" ? "distanceX" : "distanceY");
}

// --- 3D -------------------------------------------------------------------------------------------------------------------------------------------------------

export interface DeskEdge {
  /** A point on the edge. */
  at: V3;
  /** From which side the camera looks at it. */
  from: V3;
}

/** The tool "Extrude" like hand-build's extrude, but the view is framed `viewDistance` mm away so that several areas far apart are all in the picture. */
export async function extrudeAreas(
  page: Page,
  input: { areas?: readonly V3[]; from?: V3; viewDistance?: number; distance: string; distance2?: string; startOffset?: string; flip?: boolean; operation: "new" | "join" | "cut"; target?: string },
): Promise<void> {
  await page.keyboard.press("Escape");
  await page.getByTestId("tool-extrude").click();
  const dialog = page.getByTestId("extrude-dialog");
  const hint = page.getByTestId("pick-profile-hint");
  await expect(dialog.or(hint)).toBeVisible({ timeout: 30_000 });
  if (await hint.isVisible()) {
    expect(input.areas, "the tool asks for an area: the test names where to click").toBeDefined();
    await frameFrom(page, input.areas!, input.from!, input.viewDistance ?? 700);
    const [first, ...more] = input.areas!;
    const a1 = await clientNow(page, first!);
    await expect.poll(async () => ((await pickAt(page, a1)) as { kind?: string } | null)?.kind).toBe("profile");
    await click(page, a1);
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
  }
  if (input.operation !== "new") {
    await page.getByTestId(`extrude-${input.operation}`).click();
    const t = page.getByTestId(`extrude-target-${input.target}`);
    await t.scrollIntoViewIfNeeded();
    await expect(t).toBeVisible();
    if (!(await t.isChecked())) await t.click();
    await expect(t).toBeChecked();
  }
  if (input.distance2 !== undefined) {
    await page.getByTestId("extrude-two-sides").click();
    await page.getByTestId("extrude-distance2").fill(input.distance2);
  }
  if (input.flip) await page.getByTestId("extrude-flip").click();
  await page.getByTestId("extrude-distance").fill(input.distance);
  if (input.startOffset !== undefined) await page.getByTestId("extrude-start-offset").fill(input.startOffset);
  await confirmDialog(page, "extrude");
}

/** Edges are chosen first (the first plainly, the others with Shift; a click takes the whole smooth chain), then the tool "Fillet", the radius, OK. */
export async function filletEdges(page: Page, radius: string, spots: readonly DeskEdge[]): Promise<void> {
  await page.keyboard.press("Escape");
  let n = 0;
  for (const s of spots) {
    await viewFrom(page, s.at, s.from, 160);
    const a = await clientNow(page, s.at);
    await expect.poll(async () => ((await pickAt(page, a)) as { kind?: string } | null)?.kind, { message: `an edge at ${s.at.join(", ")}` }).toBe("edge");
    if (n > 0) await page.keyboard.down("Shift");
    try {
      await click(page, a);
    } finally {
      if (n > 0) await page.keyboard.up("Shift");
    }
    n++;
  }
  await openTool(page, "modify", "fillet");
  await expect(page.getByTestId("fillet-dialog")).toBeVisible();
  await page.locator("[data-testid^='fillet-radius-']").first().fill(radius);
  await confirmDialog(page, "fillet");
}

/** The tool "Offset" on a closed chain: a click on one of its lines (found by its place), the pointer to the side the copy goes to, the distance typed, Enter. `lines` is the number of straight lines the copy adds (the rounded corners are arcs). */
export async function offsetChain(
  page: Page,
  zoom: readonly [number, number, number, number],
  line: { axis: "x" | "y"; at: number; mid: number },
  towards: readonly [number, number],
  distance: string,
  lines = 4,
): Promise<void> {
  await zoomTo(page, zoom);
  const before = (await readView(page)).lines.length;
  const spot = await spotOn(page, await lineNear(page, line.axis, line.at, line.mid));
  await chooseTool(page, "offset");
  await expectPrompt(page, "offsetPick");
  await click(page, spot);
  await expectPrompt(page, "offsetDistance");
  const q = await at(page, towards[0], towards[1]);
  await page.mouse.move(q.x, q.y, { steps: 4 });
  await page.keyboard.type(distance);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readView(page)).lines.length).toBe(before + lines);
  await expectPrompt(page, "select");
}

/** The ids of the steps of the timeline by name, and of the bodies by name (the names the person gave them). */
export async function namedIds(page: Page): Promise<{ steps: Record<string, string>; bodies: Record<string, string> }> {
  const snap = await snapshot(page);
  const steps: Record<string, string> = {};
  for (const s of snap.timeline) steps[s.name as string] = s.id as string;
  const bodies: Record<string, string> = {};
  const rows = page.locator("[data-testid^='tree-row-body:']");
  for (const row of await rows.all()) {
    const id = (await row.getAttribute("data-testid"))!.slice("tree-row-body:".length);
    bodies[(await row.innerText()).trim()] = id;
  }
  return { steps, bodies };
}

/** A rectangle with its size typed, drawn in the view as it is now (no zoom): a click on the first corner, the pointer to the opposite one, width, Tab, height, Enter. */
export async function typedRectangleHere(page: Page, u0: number, v0: number, u1: number, v1: number): Promise<void> {
  const before = (await readView(page)).lines.length;
  await chooseTool(page, "rectangle");
  await click(page, await at(page, u0, v0));
  const q = await at(page, u1, v1);
  await page.mouse.move(q.x, q.y, { steps: 3 });
  await page.keyboard.type(String(Math.abs(u1 - u0)));
  await page.keyboard.press("Tab");
  await page.keyboard.type(String(Math.abs(v1 - v0)));
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readView(page)).lines.length).toBe(before + 4);
}

/** The constraint "Vertical" on one line (the line is clicked where nothing covers it). */
export async function makeVertical(page: Page, line: { id: string; x0: number; y0: number; x1: number; y1: number }): Promise<void> {
  const before = (await readView(page)).constraints.filter((c) => c.kind === "vertical").length;
  const spot = await spotOn(page, line);
  await chooseTool(page, "vertical");
  await click(page, spot);
  await expect.poll(async () => (await readView(page)).constraints.filter((c) => c.kind === "vertical").length).toBe(before + 1);
}
