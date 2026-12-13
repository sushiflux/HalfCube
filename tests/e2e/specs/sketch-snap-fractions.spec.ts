// Automatic snap points in the sketch, in the real window with the real mouse: a drawing tool snaps onto 25, 50 and 75 % of a line, the
// four quarter points of a circle and 25, 50 and 75 % of an arc (a projected arc of a sketch on a body face). A line or circle point is
// bound to its curve exactly at the snap point (pointOnCurve), a point on a projected arc likewise (the engine takes it as a fixed arc). An existing end point wins over a snap
// point (short line). While a drawing tool is active and the pointer is near a curve, that curve shows its snap points as small dots in the
// theme's accent colour (at least 3:1 against the background in the light and the dark theme); far from every curve nothing shows.
// Positions are asked from the sketch layer (the dev channel exposes it as window.__halfcube.layer). Runs in the Electron program.
import type { Page } from "@playwright/test";
import { contrastRatio } from "../../../app/src/theme/contrast.ts";
import { getTheme, type Mode } from "../../../app/src/theme/themes.ts";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { clickAt, clientAt, faceUnder, openWith, sketchPoint, sketchSettled } from "../support/faces.ts";
import { colourDistance, decodePng, hexToRgb, pixelAt, type Rgb } from "../support/png.ts";
import { document as sampleDocument, faceDisc, mmQ, rectangle } from "../../fixtures/engine/cases.ts";

interface View {
  points: { id: string; x: number; y: number }[];
  lines: { id: string; p1: string; p2: string }[];
  circles: { id: string; center: string; radius: number }[];
  constraints: { id: string; kind: string; refs: string[] }[];
  projected?: { arcs: { id: string; center: string; start: string; end: string; radius: number }[]; points: { id: string; x: number; y: number }[] };
}
interface State {
  tool: string;
  inProgress: boolean;
  cursor: { at: [number, number]; snapped: boolean } | null;
}
interface SnapHooks {
  __halfcube?: {
    layer: { pxPerMm(): number } | null;
    session: { getState(): State } | null;
    editor: {
      getView(): View;
      addLine(a: unknown, b: unknown): Promise<{ ok: boolean }>;
      addCircle(center: unknown, diameter: unknown): Promise<{ ok: boolean }>;
    } | null;
  };
}

const tokensOf = (mode: Mode) => getTheme("praezision").tokens[mode];
const EPS = 1e-6;

async function openSketch(app: AppUnderTest, search = "lang=en"): Promise<Page> {
  const { page } = app;
  await app.open(`?screen=main&${search}`);
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("tool-line")).toBeEnabled();
  await sketchSettled(page);
  return page;
}

const view = (page: Page): Promise<View> => page.evaluate(() => (window as unknown as SnapHooks).__halfcube!.editor!.getView());
const state = (page: Page): Promise<State> => page.evaluate(() => (window as unknown as SnapHooks).__halfcube!.session!.getState());
const pxPerMm = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as SnapHooks).__halfcube!.layer!.pxPerMm());

/** A line in the sketch from (a) to (b), made through the editor; resolves with the ids of the new line and its points. */
async function addLine(page: Page, a: [number, number], b: [number, number]): Promise<{ id: string; p1: string; p2: string }> {
  const before = (await view(page)).lines.length;
  const made = await page.evaluate(([p, q]) => (window as unknown as SnapHooks).__halfcube!.editor!.addLine({ x: p[0], y: p[1] }, { x: q[0], y: q[1] }), [a, b] as const);
  expect(made.ok).toBe(true);
  const lines = (await view(page)).lines;
  expect(lines).toHaveLength(before + 1);
  return lines.at(-1)!;
}

const pointOf = (v: View, id: string): { x: number; y: number } => v.points.find((p) => p.id === id)!;

/** The pointer a few pixels beside a sketch point, moved there in steps from further away (like a hand). */
async function moveNear(page: Page, u: number, v: number, dx = 0, dy = 0): Promise<{ x: number; y: number }> {
  const p = await sketchPoint(page, u, v);
  const target = { x: p.x + dx, y: p.y + dy };
  await page.mouse.move(target.x - 40, target.y + 30);
  await page.mouse.move(target.x, target.y, { steps: 4 });
  return target;
}

async function click(page: Page, p: { x: number; y: number }): Promise<void> {
  await page.mouse.move(p.x, p.y, { steps: 3 });
  await page.mouse.down();
  await page.mouse.up();
}

/** Where the square pointer is (the session's cursor), once it has reached the sketch point (u, v) and says it snapped. */
async function expectSnappedTo(page: Page, u: number, v: number): Promise<void> {
  await expect
    .poll(async () => {
      const c = (await state(page)).cursor;
      return c && c.snapped ? Math.hypot(c.at[0] - u, c.at[1] - v) : 999;
    }, { message: `the pointer snapped to ${u.toFixed(4)}, ${v.toFixed(4)}`, timeout: 10_000 })
    .toBeLessThan(EPS);
}

/** Ends a chain in progress with the right mouse button (the line tool stays), then waits until nothing is open. */
async function endChain(page: Page): Promise<void> {
  const empty = await sketchPoint(page, 0, 0);
  await page.mouse.move(empty.x + 200, empty.y - 120, { steps: 3 });
  await page.mouse.click(empty.x + 200, empty.y - 120, { button: "right" });
  await expect.poll(async () => (await state(page)).inProgress).toBe(false);
}

/** Starts a line with a click `offset` pixels beside the sketch point (u, v) and finishes it far away; returns the new line. */
async function lineFrom(page: Page, u: number, v: number, offset: { dx: number; dy: number }, away: { du: number; dv: number }): Promise<{ id: string; p1: string; p2: string }> {
  const before = (await view(page)).lines.length;
  const near = await moveNear(page, u, v, offset.dx, offset.dy);
  await expectSnappedTo(page, u, v);
  await click(page, near);
  await expect.poll(async () => (await state(page)).inProgress).toBe(true);
  await click(page, await sketchPoint(page, u + away.du, v + away.dv));
  await expect.poll(async () => (await view(page)).lines.length).toBe(before + 1);
  const line = (await view(page)).lines.at(-1)!;
  await endChain(page);
  return line;
}

test("a line starts exactly on 25, 50 and 75 % of an existing line and is bound to it", async ({ app }) => {
  const page = await openSketch(app);
  const scale = await pxPerMm(page);
  expect(scale).toBeGreaterThan(1.5);
  // The line is drawn with the real mouse too, well away from the origin.
  await page.getByTestId("tool-line").click();
  const a = await sketchPoint(page, -40, 30);
  const b = await sketchPoint(page, 40, 30);
  await click(page, a);
  await click(page, b);
  await endChain(page);
  const v0 = await view(page);
  const base = v0.lines[0]!;
  const p1 = pointOf(v0, base.p1);
  const p2 = pointOf(v0, base.p2);
  expect(Math.hypot(p2.x - p1.x, p2.y - p1.y)).toBeGreaterThan(70);

  for (const [t, away] of [[0.25, -1], [0.5, 1], [0.75, -1]] as const) {
    const u = p1.x + (p2.x - p1.x) * t;
    const v = p1.y + (p2.y - p1.y) * t;
    // 3 px along and 4 px beside the snap point: 5 px from it, inside the tolerance of an existing point.
    const line = await lineFrom(page, u, v, { dx: 3, dy: 4 }, { du: 6 * away, dv: 35 });
    const after = await view(page);
    const start = pointOf(after, line.p1);
    expect(Math.abs(start.x - u), `${t * 100} % in u`).toBeLessThan(EPS);
    expect(Math.abs(start.y - v), `${t * 100} % in v`).toBeLessThan(EPS);
    expect(after.constraints.filter((c) => c.kind === "pointOnCurve" && c.refs.includes(line.p1) && c.refs.includes(base.id)), `${t * 100} % is bound to the line`).toHaveLength(1);
  }
  expect(app.errors).toEqual([]);
});

test("further than the pixel tolerance from a snap point the pointer is only on the curve, at every zoom", async ({ app }) => {
  const page = await openSketch(app);
  const base = await addLine(page, [-40, 30], [40, 30]);
  const v0 = await view(page);
  const p1 = pointOf(v0, base.p1);
  const p2 = pointOf(v0, base.p2);
  await page.getByTestId("tool-line").click();
  const mid: [number, number] = [(p1.x + p2.x) / 2, (p1.y + p2.y) / 2];
  for (const zoomed of [false, true]) {
    if (zoomed) {
      // Zoom in with the wheel over the line: the tolerance must stay the same number of pixels.
      const at = await sketchPoint(page, mid[0], mid[1]);
      await page.mouse.move(at.x, at.y);
      await page.mouse.wheel(0, -400);
      await sketchSettled(page);
    }
    const scale = await pxPerMm(page);
    const centre = await sketchPoint(page, mid[0], mid[1]);
    // 14 px along the line: outside the tolerance (9 px) of the 50 % point and far from the 25 / 75 % points.
    const far = { x: centre.x + 14, y: centre.y };
    await page.mouse.move(far.x - 30, far.y + 25);
    await page.mouse.move(far.x, far.y, { steps: 4 });
    await expect.poll(async () => (await state(page)).cursor?.snapped ?? false, { message: `on the curve, zoomed ${zoomed}` }).toBe(true);
    const c = (await state(page)).cursor!;
    expect(Math.abs(c.at[0] - mid[0]) * scale, `zoomed ${zoomed}: not taken at 14 px`).toBeGreaterThan(12);
    // 7 px along: taken.
    await page.mouse.move(centre.x + 7, centre.y, { steps: 3 });
    await expectSnappedTo(page, mid[0], mid[1]);
  }
  expect(app.errors).toEqual([]);
});

test("the four quarter points of a circle: +u, +v, -u, -v, each bound to the circle", async ({ app }) => {
  const page = await openSketch(app);
  const made = await page.evaluate((d) => (window as unknown as SnapHooks).__halfcube!.editor!.addCircle({ x: 10, y: 25 }, d), mmQ(40));
  expect(made.ok).toBe(true);
  await page.getByTestId("tool-line").click();
  const v0 = await view(page);
  const circle = v0.circles[0]!;
  const centre = pointOf(v0, circle.center);
  expect(circle.radius).toBeCloseTo(20, 9);
  const quarters: { name: string; u: number; v: number; away: { du: number; dv: number } }[] = [
    { name: "+u", u: centre.x + 20, v: centre.y, away: { du: 25, dv: 4 } },
    { name: "+v", u: centre.x, v: centre.y + 20, away: { du: 5, dv: 25 } },
    { name: "-u", u: centre.x - 20, v: centre.y, away: { du: -25, dv: -4 } },
    { name: "-v", u: centre.x, v: centre.y - 20, away: { du: -5, dv: -25 } },
  ];
  for (const q of quarters) {
    const line = await lineFrom(page, q.u, q.v, { dx: 3, dy: -3 }, q.away);
    const after = await view(page);
    const start = pointOf(after, line.p1);
    expect(Math.abs(start.x - q.u), `${q.name} in u`).toBeLessThan(EPS);
    expect(Math.abs(start.y - q.v), `${q.name} in v`).toBeLessThan(EPS);
    expect(after.constraints.filter((c) => c.kind === "pointOnCurve" && c.refs.includes(line.p1) && c.refs.includes(circle.id)), `${q.name} is bound to the circle`).toHaveLength(1);
  }
  expect(app.errors).toEqual([]);
});

test("an end point wins over a snap point: on a short line the click takes the end point, not a new point", async ({ app }) => {
  const page = await openSketch(app);
  const scale = await pxPerMm(page);
  // 20 px long: its 75 % point lies 5 px from the end point, its 50 % point 10 px (outside the tolerance of the end point).
  const length = 20 / scale;
  const base = await addLine(page, [-30, 30], [-30 + length, 30]);
  const v0 = await view(page);
  const end = pointOf(v0, base.p2);
  const nearEnd = await sketchPoint(page, end.x, end.y);
  await page.getByTestId("tool-line").click();
  // 3 px from the end point along the line, so 2 px from the 75 % point as well.
  await page.mouse.move(nearEnd.x - 40, nearEnd.y + 30);
  await page.mouse.move(nearEnd.x - 3, nearEnd.y, { steps: 4 });
  await expectSnappedTo(page, end.x, end.y);
  await click(page, { x: nearEnd.x - 3, y: nearEnd.y });
  await click(page, await sketchPoint(page, end.x + 25, end.y + 30));
  await expect.poll(async () => (await view(page)).lines.length).toBe(2);
  const after = await view(page);
  expect(after.lines[1]!.p1).toBe(base.p2);
  expect(after.points).toHaveLength(v0.points.length + 1);
  expect(after.constraints.filter((c) => c.kind === "pointOnCurve")).toEqual([]);
  expect(app.errors).toEqual([]);
});

test("the middle of a projected arc: the point is bound to it like to an own arc (point on curve)", async ({ app }) => {
  // The 60 x 40 x 10 box with a cylinder (radius 10, 20 high) around its corner (60, 40) joined to it: the top face loses a quarter disc, so its
  // outline has an arc around (60, 40) from (50, 40) to (60, 30).
  const doc = sampleDocument(rectangle(3));
  const q = faceDisc();
  const disc = {
    ...q,
    points: q.points.map((p) => ({ ...p, x: 60, y: 40 })),
    circles: q.circles.map((c) => ({ ...c, radius: 10 })),
    constraints: q.constraints.map((c) => ("value" in c ? { ...c, value: mmQ(10) } : c)),
  };
  doc.timeline.push(
    { id: "f3", type: "sketch", name: "Skizze2", component: "root", visible: true, plane: { kind: "originPlane", plane: "xy" }, sketch: disc },
    { id: "f4", type: "extrude", name: "Extrusion2", component: "root", profile: { sketch: "f3", region: "c5" }, extent: "oneSide", distance: mmQ(20), operation: "join", body: "b1" },
  );
  const page = await openWith(app, doc);
  const topAt = await clientAt(page, [10, 10, 10]);
  expect(await faceUnder(page, topAt)).toMatchObject({ kind: "face", body: "b1", surface: "plane" });
  await page.getByTestId("tool-sketch").click();
  await expect(page.getByTestId("pick-plane-hint")).toBeVisible();
  await clickAt(page, topAt);
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await sketchSettled(page);

  const v0 = await view(page);
  expect(v0.projected!.arcs).toHaveLength(1);
  const arc = v0.projected!.arcs[0]!;
  expect(arc.radius).toBeCloseTo(10, 6);
  const centre = v0.projected!.points.find((p) => p.id === arc.center)!;
  // The arc runs counter-clockwise from 180 to 270 degrees around the centre: its middle is at 225 degrees.
  const u = centre.x + 10 * Math.cos((5 * Math.PI) / 4);
  const v = centre.y + 10 * Math.sin((5 * Math.PI) / 4);

  await page.getByTestId("tool-line").click();
  const near = await moveNear(page, u, v, 3, 3);
  await expectSnappedTo(page, u, v);
  await click(page, near);
  await expect.poll(async () => (await state(page)).inProgress).toBe(true);
  await click(page, await sketchPoint(page, u - 12, v - 5));
  await expect.poll(async () => (await view(page)).lines.length).toBe(1);
  const after = await view(page);
  const start = pointOf(after, after.lines[0]!.p1);
  expect(Math.abs(start.x - u)).toBeLessThan(EPS);
  expect(Math.abs(start.y - v)).toBeLessThan(EPS);
  // Bound to the projected arc by one point-on-curve constraint, and to nothing else (not to its centre or its end points).
  expect(after.constraints.filter((c) => c.refs.includes(after.lines[0]!.p1))).toMatchObject([{ kind: "pointOnCurve", refs: [after.lines[0]!.p1, arc.id] }]);
  expect(app.errors).toEqual([]);
});

for (const mode of ["light", "dark"] as const) {
  test(`the snap points are visible dots with at least 3:1 contrast, only near a curve with a drawing tool (${mode})`, async ({ app }) => {
    const tokens = tokensOf(mode);
    const page = await openSketch(app, `lang=en&theme=praezision&mode=${mode}`);
    // Away from the axes (a hovered axis has a halo of its own).
    const base = await addLine(page, [-110, 30], [-30, 30]);
    const v0 = await view(page);
    const p1 = pointOf(v0, base.p1);
    const p2 = pointOf(v0, base.p2);
    const marks = [0.25, 0.5, 0.75].map((t) => ({ u: p1.x + (p2.x - p1.x) * t, v: p1.y + (p2.y - p1.y) * t }));
    const centre = await sketchPoint(page, marks[1]!.u, marks[1]!.v);
    const host = page.getByTestId("viewport-host");

    async function shoot() {
      await page.waitForTimeout(300);
      const img = decodePng(await host.screenshot());
      const box = (await host.boundingBox())!;
      const scale = img.width / box.width;
      return (p: { x: number; y: number }): Rgb => pixelAt(img, Math.round((p.x - box.x) * scale), Math.round((p.y - box.y) * scale));
    }
    const hex = (c: Rgb): string => `#${c.map((n) => Math.round(n).toString(16).padStart(2, "0")).join("")}`;
    const primary = hexToRgb(tokens.primary);
    const markPixels = async (pixel: (p: { x: number; y: number }) => Rgb) => {
      const out: Rgb[] = [];
      for (const m of marks) out.push(pixel(await sketchPoint(page, m.u, m.v)));
      return out;
    };

    // No drawing tool: nothing shows, even with the pointer on the line (the marks are the line's own colour there).
    await page.mouse.move(centre.x - 30, centre.y + 40);
    await page.mouse.move(centre.x, centre.y + 2, { steps: 4 });
    const quiet = await markPixels(await shoot());
    for (const [i, c] of quiet.entries()) expect(colourDistance(c, primary), `select tool, mark ${i}`).toBeGreaterThan(30);

    // The line tool with the pointer 20 px above the line: the line shows its three dots, in the accent colour and readable.
    await page.getByTestId("tool-line").click();
    await page.mouse.move(centre.x, centre.y - 20, { steps: 4 });
    await expect.poll(async () => (await page.evaluate(() => (window as unknown as SnapHooks).__halfcube!.session!.getState().cursor !== null))).toBe(true);
    const pixel = await shoot();
    const background = pixel({ x: centre.x + 60, y: centre.y + 60 });
    for (const [i, c] of (await markPixels(pixel)).entries()) {
      expect(colourDistance(c, primary), `mark ${i} is drawn in the accent colour`).toBeLessThan(30);
      expect(contrastRatio(hex(c), hex(background)), `mark ${i} against the background`).toBeGreaterThanOrEqual(3);
    }

    // Far from every curve: nothing.
    await page.mouse.move(centre.x, centre.y + 150, { steps: 4 });
    const gone = await markPixels(await shoot());
    for (const [i, c] of gone.entries()) expect(colourDistance(c, primary), `far away, mark ${i}`).toBeGreaterThan(30);
    expect(app.errors).toEqual([]);
  });
}
