// part 3: ellipse, splines, conic and point in the real program (native engine, protocol 9): typed radii of the
// ellipse (also the turn of the main axis and the refusal of two equal radii), arc length and ellipse radius dimensions, a fit point spline
// that keeps its other points when one is dragged, the conic's fullness from the last click, the point tool, the curves picked, lit when
// hovered, snapped to and dragged (arc, ellipse, spline, conic), and the curvature comb on an ellipse, a spline and a conic.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { colourDistance, pixelAt } from "../support/png.ts";
import {
  at, chooseTool, click, clickAt, command, openSketch, readView, selectIds, sessionState, type DriveView,
} from "../support/sketch-drive.ts";
import { shootHost } from "../support/viewport.ts";
import { openTool } from "../support/tools.ts";

const field = (page: Page, id: string) => page.getByTestId(`typed-${id}`);
const distance = (v: DriveView, a: string, b: string): number => {
  const p = v.points.find((q) => q.id === a)!, q = v.points.find((r) => r.id === b)!;
  return Math.hypot(p.x - q.x, p.y - q.y);
};

// -------------------------------------------------------------------------------------------------------------- ellipse

/** The ellipse tool with the centre set and both typed radii confirmed one after the other (Enter after the first radius asks for the second). */
async function typeEllipse(page: Page, first: string, second: string): Promise<void> {
  await chooseTool(page, "ellipse");
  await clickAt(page, [-30, 25]);
  const p = await at(page, -12, 31);
  await page.mouse.move(p.x, p.y, { steps: 4 });
  await expect(field(page, "radius1")).toBeVisible();
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "ellipseAxis");
  await page.keyboard.press(first[0]!);
  await expect(field(page, "radius1")).toBeFocused();
  if (first.length > 1) await page.keyboard.type(first.slice(1));
  await page.keyboard.press("Enter");
  // The second radius: its field comes with the second step.
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "ellipseAcross");
  await page.mouse.move(p.x + 5, p.y + 40, { steps: 4 });
  await expect(field(page, "radius2")).toBeVisible();
  await page.keyboard.press(second[0]!);
  await expect(field(page, "radius2")).toBeFocused();
  if (second.length > 1) await page.keyboard.type(second.slice(1));
  await page.keyboard.press("Enter");
}

for (const lang of ["de", "en"] as const) {
  test(`ellipse: typed radii make the ellipse with both radii as dimensions; the second radius larger than the first turns the main axis (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    await typeEllipse(page, "20", "10");
    await expect.poll(async () => (await readView(page)).ellipses.length).toBe(1);
    let view = await readView(page);
    const e = view.ellipses[0]!;
    expect(distance(view, e.center, e.majorEnd)).toBeCloseTo(20, 6);
    expect(distance(view, e.center, e.minorEnd)).toBeCloseTo(10, 6);
    expect(view.dimensions.map((d) => d.kind).sort()).toEqual(["majorRadius", "minorRadius"]);
    expect(view.dof, "centre (2) and the direction of the axis (1) are free").toBe(3);
    // Radius 2 larger than radius 1: the main axis is the one with 25, the first typed value (12) is the shorter one.
    await page.getByTestId("undo").click();
    await expect.poll(async () => (await readView(page)).ellipses.length).toBe(0);
    await typeEllipse(page, "12", "25");
    await expect.poll(async () => (await readView(page)).ellipses.length).toBe(1);
    view = await readView(page);
    const turned = view.ellipses[0]!;
    expect(distance(view, turned.center, turned.majorEnd)).toBeCloseTo(25, 6);
    expect(distance(view, turned.center, turned.minorEnd)).toBeCloseTo(12, 6);
    expect(app.errors).toEqual([]);
  });

  test(`ellipse: the fields carry the names of the radii (${lang})`, async ({ app }) => {
    const page = await openSketch(app, `lang=${lang}`);
    await chooseTool(page, "ellipse");
    await clickAt(page, [-30, 25]);
    const p = await at(page, -12, 31);
    await page.mouse.move(p.x, p.y, { steps: 4 });
    await expect(field(page, "radius1")).toHaveAccessibleName(lang === "de" ? "Erster Radius" : "Radius 1");
    await page.keyboard.press("2");
    await page.keyboard.type("0");
    await page.keyboard.press("Enter");
    await page.mouse.move(p.x + 5, p.y + 40, { steps: 4 });
    await expect(field(page, "radius2")).toHaveAccessibleName(lang === "de" ? "Zweiter Radius" : "Radius 2");
    expect(app.errors).toEqual([]);
  });
}

test("ellipse: two equal radii are refused, nothing is made and the dialog of the refused edit is closed with Close", async ({ app }) => {
  const page = await openSketch(app, "lang=de");
  await typeEllipse(page, "15", "15");
  const dialog = page.getByTestId("sketch-reject-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("HC-SKETCH-INVALID");
  expect((await readView(page)).ellipses).toHaveLength(0);
  await page.getByRole("button", { name: "Schließen" }).click();
  await expect(dialog).toHaveCount(0);
  expect((await readView(page)).ellipses).toHaveLength(0);
  expect(app.errors).toEqual([]);
});

test("ellipse: the refusal of two equal radii is worded in the language of the interface", async ({ app }) => {
  const page = await openSketch(app, "lang=de");
  await typeEllipse(page, "15", "15");
  const dialog = page.getByTestId("sketch-reject-dialog");
  await expect(dialog).toBeVisible();
  const text = await dialog.innerText();
  expect(text, "no English sentence in the German dialog").not.toMatch(/The major and the minor radius|equal radii make a circle/);
  expect(text).toMatch(/Ellipse/);
});

// -------------------------------------------------------------------------------------------------------------- dimensions of arcs and ellipses

test("an arc length and the two radii of an ellipse are dimensions: the numbers show and drive the geometry", async ({ app }) => {
  const page = await openSketch(app);
  await command(page, "sketch.arc.add", { center: { x: -40, y: 30 }, start: { x: -20, y: 30 }, end: { x: -40, y: 50 } });
  await command(page, "sketch.ellipse.add", { center: { x: -40, y: 90 }, majorEnd: { x: -10, y: 90 }, minorRadius: "12 mm" });
  let view = await readView(page);
  const arc = view.arcs[0]!, ellipse = view.ellipses[0]!;
  await command(page, "sketch.dimension.add", { kind: "arcLength", refs: [arc.id], value: "40 mm" });
  await command(page, "sketch.dimension.add", { kind: "majorRadius", refs: [ellipse.id], value: "25 mm" });
  await command(page, "sketch.dimension.add", { kind: "minorRadius", refs: [ellipse.id], value: "11 mm" });
  view = await readView(page);
  expect(view.dimensions.map((d) => d.kind).sort()).toEqual(["arcLength", "majorRadius", "minorRadius"]);
  // The arc is 40 mm long now: radius times the angle it spans.
  const radius = distance(view, arc.center, arc.start);
  const c = view.points.find((q) => q.id === arc.center)!, s = view.points.find((q) => q.id === arc.start)!, e = view.points.find((q) => q.id === arc.end)!;
  let sweep = Math.atan2(e.y - c.y, e.x - c.x) - Math.atan2(s.y - c.y, s.x - c.x);
  if (sweep <= 0) sweep += 2 * Math.PI;
  expect(radius * sweep).toBeCloseTo(40, 4);
  expect(distance(view, ellipse.center, ellipse.majorEnd)).toBeCloseTo(25, 6);
  expect(distance(view, ellipse.center, ellipse.minorEnd)).toBeCloseTo(11, 6);
  // Every dimension has its number on the screen, and no two numbers cover each other (the two radii of an ellipse stood on one place once).
  for (const d of view.dimensions) await expect(page.getByTestId(`dim-${d.id}`)).toBeVisible();
  const boxes = [];
  for (const d of view.dimensions) boxes.push({ id: d.id, box: (await page.getByTestId(`dim-${d.id}`).boundingBox())! });
  for (const [i, a] of boxes.entries()) {
    for (const b of boxes.slice(i + 1)) {
      const apart = a.box.x + a.box.width <= b.box.x || b.box.x + b.box.width <= a.box.x || a.box.y + a.box.height <= b.box.y || b.box.y + b.box.height <= a.box.y;
      expect(apart, `the numbers of ${a.id} and ${b.id} do not overlap`).toBe(true);
    }
  }
  expect(app.errors).toEqual([]);
});

// -------------------------------------------------------------------------------------------------------------- splines

test("a fit point spline: dragging one of its points moves only that one, the others stay exactly where they were", async ({ app }) => {
  const page = await openSketch(app);
  await chooseTool(page, "splineFit");
  await clickAt(page, [-60, 20], [-45, 42], [-30, 18], [-15, 40]);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readView(page)).splines.length).toBe(1);
  const before = await readView(page);
  const spline = before.splines[0]!;
  expect(spline.fit).toHaveLength(4);
  const fitPoints = spline.fit!.map((f) => before.points.find((p) => p.id === f.point)!);
  const moved = fitPoints[1]!;
  const from = await at(page, moved.x, moved.y);
  await page.mouse.move(from.x, from.y, { steps: 3 });
  await page.mouse.down();
  await page.mouse.move(from.x + 20, from.y - 25, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await readView(page)).points.find((p) => p.id === moved.id)!.x).not.toBeCloseTo(moved.x, 1);
  const after = await readView(page);
  for (const p of fitPoints) {
    const now = after.points.find((q) => q.id === p.id)!;
    if (p.id === moved.id) {
      expect(Math.hypot(now.x - p.x, now.y - p.y)).toBeGreaterThan(3);
    } else {
      expect(now.x, `fit point ${p.id} did not drift`).toBeCloseTo(p.x, 6);
      expect(now.y, `fit point ${p.id} did not drift`).toBeCloseTo(p.y, 6);
    }
  }
  // Still a spline of four points through them; one drag is one undo step.
  expect((await readView(page)).splines[0]!.fit).toHaveLength(4);
  await page.getByTestId("undo").click();
  await expect.poll(async () => (await readView(page)).points.find((p) => p.id === moved.id)!.x).toBeCloseTo(moved.x, 6);
  expect(app.errors).toEqual([]);
});

test("a control point spline: dragging a control point leaves the other control points where they are", async ({ app }) => {
  const page = await openSketch(app);
  await chooseTool(page, "splineCtrl");
  await clickAt(page, [-60, 20], [-45, 50], [-30, 20], [-15, 50]);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readView(page)).splines.length).toBe(1);
  const before = await readView(page);
  const poles = before.splines[0]!.poles.map((id) => before.points.find((p) => p.id === id)!);
  expect(poles).toHaveLength(4);
  const moved = poles[2]!;
  const from = await at(page, moved.x, moved.y);
  await page.mouse.move(from.x, from.y, { steps: 3 });
  await page.mouse.down();
  await page.mouse.move(from.x + 15, from.y + 25, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await readView(page)).points.find((p) => p.id === moved.id)!.y).not.toBeCloseTo(moved.y, 1);
  const after = await readView(page);
  for (const p of poles.filter((q) => q.id !== moved.id)) {
    const now = after.points.find((q) => q.id === p.id)!;
    expect(now.x).toBeCloseTo(p.x, 6);
    expect(now.y).toBeCloseTo(p.y, 6);
  }
  expect(app.errors).toEqual([]);
});

// -------------------------------------------------------------------------------------------------------------- conic and point

test("the conic's last click sets how full it is: halfway is a parabola, nearer the chord a piece of an ellipse, farther a hyperbola", async ({ app }) => {
  const page = await openSketch(app);
  const rhos: number[] = [];
  for (const through of [20, 27, 33.5]) {
    await chooseTool(page, "conic");
    // Start and end on the chord at v = 14, the apex above the middle at v = 40; halfway between chord and apex is v = 27 (the parabola).
    await clickAt(page, [-30, 14], [-10, 14], [-20, 40], [-20, through]);
    await expect.poll(async () => (await readView(page)).conics.length).toBe(1);
    const conic = (await readView(page)).conics.at(-1) as unknown as { rho: { value: number } };
    rhos.push(conic.rho.value);
    await page.getByTestId("undo").click();
    await expect.poll(async () => (await readView(page)).conics.length).toBe(0);
  }
  expect(rhos[1], "halfway: a parabola").toBeCloseTo(0.5, 1);
  expect(rhos[0], "nearer the chord: below 0.5").toBeLessThan(rhos[1]! - 0.05);
  expect(rhos[2], "farther: above 0.5").toBeGreaterThan(rhos[1]! + 0.05);
  expect(app.errors).toEqual([]);
});

test("the point tool: a free point, a point on a line, a point on the origin", async ({ app }) => {
  const page = await openSketch(app);
  await command(page, "sketch.line.add", { start: { x: -70, y: 30 }, end: { x: -20, y: 55 } });
  await chooseTool(page, "point");
  await clickAt(page, [-45, 42.5]); // on the line, 4 pixels tolerance is plenty for an exact hit
  await expect.poll(async () => (await readView(page)).points.length).toBe(3);
  let view = await readView(page);
  expect(view.constraints.map((c) => c.kind)).toContain("pointOnCurve");
  expect(view.dof, "line 4 + a point that can run along it 1").toBe(5);
  // The tool ended with the point: start it again and put one on the origin.
  await chooseTool(page, "point");
  await click(page, await at(page, 0, 0, 2, -2));
  await expect.poll(async () => (await readView(page)).points.length).toBe(4);
  view = await readView(page);
  expect(view.constraints.filter((c) => c.kind === "coincident").length, "tied to the origin").toBeGreaterThanOrEqual(1);
  expect(view.dof, "a point on the origin adds nothing").toBe(5);
  expect(app.errors).toEqual([]);
});

// -------------------------------------------------------------------------------------------------------------- picking, hover, snapping, dragging

interface CurveCase {
  name: string;
  seed: (page: Page) => Promise<void>;
  /** Exact points on the curve, in sketch coordinates. */
  on: [number, number];
  other: [number, number];
  list: (v: DriveView) => { id: string }[];
}

const curveCases: CurveCase[] = [
  {
    name: "arc",
    seed: (page) => command(page, "sketch.arc.add", { center: { x: -30, y: 30 }, start: { x: -10, y: 30 }, end: { x: -30, y: 50 } }),
    on: [-30 + 20 * Math.cos(Math.PI / 4), 30 + 20 * Math.sin(Math.PI / 4)],
    other: [-30 + 20 * Math.cos(0.35), 30 + 20 * Math.sin(0.35)],
    list: (v) => v.arcs,
  },
  {
    name: "ellipse",
    seed: (page) => command(page, "sketch.ellipse.add", { center: { x: -30, y: 30 }, majorEnd: { x: -10, y: 30 }, minorRadius: "10 mm" }),
    on: [-30 + 20 * Math.cos(Math.PI / 3), 30 + 10 * Math.sin(Math.PI / 3)],
    other: [-30 + 20 * Math.cos(0.35), 30 + 10 * Math.sin(0.35)],
    list: (v) => v.ellipses,
  },
  {
    name: "spline",
    seed: (page) => command(page, "sketch.spline.add", { kind: "control", points: [{ x: -30, y: 14 }, { x: -20, y: 40 }, { x: -10, y: 14 }] }),
    on: [-20, 27],
    other: [-25, 23.75],
    list: (v) => v.splines,
  },
  {
    name: "conic",
    seed: (page) => command(page, "sketch.conic.add", { start: { x: -30, y: 14 }, apex: { x: -20, y: 40 }, end: { x: -10, y: 14 }, rho: 0.5 }),
    on: [-20, 27],
    other: [-25, 23.75],
    list: (v) => v.conics,
  },
];

/** The largest colour difference between two screenshots within 3 pixels of a page point. */
async function changeNear(a: Awaited<ReturnType<typeof shootHost>>, b: Awaited<ReturnType<typeof shootHost>>, point: { x: number; y: number }): Promise<number> {
  const centre = a.at(point);
  let best = 0;
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) best = Math.max(best, colourDistance(pixelAt(a.image, centre.x + dx, centre.y + dy), pixelAt(b.image, centre.x + dx, centre.y + dy)));
  return best;
}

for (const c of curveCases) {
  test(`${c.name}: picked with a click, lit when hovered, snapped to with the line tool`, async ({ app }) => {
    const page = await openSketch(app);
    await c.seed(page);
    const view = await readView(page);
    const curve = c.list(view)[0]!;
    const onScreen = await at(page, c.on[0], c.on[1]);
    const otherScreen = await at(page, c.other[0], c.other[1]);
    await page.getByRole("checkbox", { name: "Constraints" }).uncheck();
    await page.getByRole("checkbox", { name: "Dimensions" }).uncheck();

    // Hover: the pointer on the curve lights it up; the colour at another place of the curve changes (the pointer's own pixels are left out).
    await page.mouse.move(2, 2);
    const rest = await shootHost(page);
    await page.mouse.move(onScreen.x + 40, onScreen.y - 30);
    await page.mouse.move(onScreen.x, onScreen.y, { steps: 5 });
    await expect
      .poll(async () => changeNear(rest, await shootHost(page), otherScreen), { message: `the ${c.name} lights up while hovered`, intervals: [150, 250, 400], timeout: 10_000 })
      .toBeGreaterThan(15);

    // Pick: a click on the curve selects exactly it.
    await click(page, onScreen);
    await expect.poll(async () => (await sessionState(page)).selection).toEqual([curve.id]);
    await selectIds(page, []);
    await page.mouse.move(2, 2);

    // Snap: the line tool's pointer sits on the curve a few pixels off it; a click starts the line there, tied to the curve.
    await chooseTool(page, "line");
    await page.mouse.move(onScreen.x + 30, onScreen.y - 25);
    await page.mouse.move(onScreen.x + 2, onScreen.y - 2, { steps: 4 });
    await expect(page.getByTestId("sketch-cursor")).toHaveAttribute("data-snapped", "true");
    await click(page, { x: onScreen.x + 2, y: onScreen.y - 2 });
    await click(page, await at(page, -60, 70));
    await expect.poll(async () => (await readView(page)).lines.length).toBe(1);
    const lined = await readView(page);
    const onCurve = lined.constraints.filter((k) => k.kind === "pointOnCurve" && k.refs.includes(curve.id));
    expect(onCurve, `a point of the new line lies on the ${c.name}`).toHaveLength(1);
    await page.keyboard.press("Escape");
    await page.getByTestId("undo").click();
    await expect.poll(async () => (await readView(page)).lines.length).toBe(0);

    expect(app.errors).toEqual([]);
  });

  test(`${c.name}: pressing on the curve and pulling moves the whole curve, the degrees of freedom stay, one undo step`, async ({ app }) => {
    const page = await openSketch(app);
    await c.seed(page);
    const onScreen = await at(page, c.on[0], c.on[1]);
    const dofBefore = (await readView(page)).dof;
    const pointsBefore = (await readView(page)).points.map((p) => ({ id: p.id, x: p.x, y: p.y }));
    await page.mouse.move(onScreen.x, onScreen.y, { steps: 3 });
    await page.mouse.down();
    await page.mouse.move(onScreen.x - 40, onScreen.y + 30, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => (await readView(page)).points.some((p) => Math.abs(p.x - (pointsBefore.find((q) => q.id === p.id)?.x ?? p.x)) > 5)).toBe(true);
    const dragged = await readView(page);
    expect(dragged.dof).toBe(dofBefore);
    expect(c.list(dragged)).toHaveLength(1);
    // The whole curve moved by the same amount (every defining point of it).
    const shifts = pointsBefore.map((q) => { const n = dragged.points.find((p) => p.id === q.id)!; return [n.x - q.x, n.y - q.y]; });
    for (const [dx, dy] of shifts) {
      expect(dx).toBeCloseTo(shifts[0]![0]!, 4);
      expect(dy).toBeCloseTo(shifts[0]![1]!, 4);
    }
    await page.getByTestId("undo").click();
    await expect.poll(async () => (await readView(page)).points.every((p) => Math.abs(p.x - pointsBefore.find((q) => q.id === p.id)!.x) < 1e-6)).toBe(true);
    expect(app.errors).toEqual([]);
  });
}

// -------------------------------------------------------------------------------------------------------------- curvature comb

for (const c of curveCases.filter((k) => k.name !== "arc")) {
  test(`the curvature comb stands on a ${c.name}`, async ({ app }) => {
    test.setTimeout(120_000);
    const page = await openSketch(app);
    await c.seed(page);
    await page.getByTestId("finish-sketch").click();
    await expect(page.getByTestId("finish-sketch")).toHaveCount(0);
    await openTool(page, "inspect", "analysis");
    await expect(page.getByTestId("analysis-kind-menu")).toBeVisible();
    await page.getByTestId("analysis-new-curvatureComb").click();
    const segments = () => page.evaluate(() => (window as unknown as { __halfcube: { viewport: { analysisInfo(): { combSegments: number } } } }).__halfcube.viewport.analysisInfo().combSegments);
    await expect.poll(segments, { message: `teeth on the ${c.name}`, timeout: 30_000 }).toBeGreaterThan(50);
    expect(app.errors).toEqual([]);
  });
}
