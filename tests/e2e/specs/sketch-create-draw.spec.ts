// part 1: the new drawing tools of the sketch toolbar driven with the real mouse in the real program (native engine,
// protocol 9). For every tool: the shape that comes out, the degrees of freedom the engine reports, one undo step, the pointer with the tool's
// symbol. Plus the menu families under "Create" (separators, reachability), the tangent tools (also a click into empty space), the tangent arc
// (it stays tangent when points are dragged), the line type choice of the palette (centre line dash-dot, also as rubber band) and the keys
// Space (repeat the last tool) and the right mouse button (cancels what is not confirmed, never leaves the tool).
//
// The degrees of freedom are the mathematical ones of the shape with free points (for example a circle through three free points: the circle
// has 3 and each point can still run along it, so 6). The sketch is opened on the top plane; positions are asked from the sketch layer.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { patternOf, runsAlong } from "../support/dash-pattern.ts";
import {
  at, chooseTool, click, clickAt, command, doubleClick, openSketch, readView, rightClick, selectIds, sessionState, sizeOf, statusOf, timelineLength, type DriveView,
} from "../support/sketch-drive.ts";
import { shootHost } from "../support/viewport.ts";

interface Row {
  id: string;
  glyph: string;
  /** Sketch points (mm) to click in turn; the numbers avoid horizontal, vertical and equal-length inferences. */
  clicks: [number, number][];
  /** How the tool is ended when it does not end by itself. */
  finish?: "enter" | "double-click";
  dof: number;
  shape: (v: DriveView) => void;
}

const normalLines = (v: DriveView) => v.lines.filter((l) => !l.construction);

const rows: Row[] = [
  { id: "rectangle3p", glyph: "toolRect3P", clicks: [[-30, 10], [-10, 14], [-17, 30]], dof: 5, shape: (v) => { expect(normalLines(v)).toHaveLength(4); expect(v.points).toHaveLength(4); } },
  { id: "rectangleCenter", glyph: "toolRectCenter", clicks: [[-20, 20], [-8, 31]], dof: 4, shape: (v) => { expect(normalLines(v)).toHaveLength(4); expect(v.constraints.map((c) => c.kind)).toContain("midpoint"); } },
  { id: "circle2p", glyph: "toolCircle2P", clicks: [[-25, 18], [-11, 24]], dof: 4, shape: (v) => { expect(v.circles).toHaveLength(1); expect(v.constraints.map((c) => c.kind)).toContain("symmetric"); } },
  { id: "circle3p", glyph: "toolCircle3P", clicks: [[-28, 15], [-12, 19], [-19, 31]], dof: 6, shape: (v) => { expect(v.circles).toHaveLength(1); expect(v.constraints.filter((c) => c.kind === "pointOnCurve")).toHaveLength(3); } },
  { id: "lineMidpoint", glyph: "toolLineMidpoint", clicks: [[-22, 18], [-10, 26]], dof: 4, shape: (v) => { expect(v.lines).toHaveLength(1); expect(v.constraints.map((c) => c.kind)).toContain("midpoint"); } },
  { id: "centerline", glyph: "toolCenterline", clicks: [[-30, 14], [-10, 27]], dof: 4, shape: (v) => { expect(v.lines).toHaveLength(1); expect(v.lines[0]).toMatchObject({ role: "centerline", construction: true }); } },
  { id: "arc3p", glyph: "toolArc3P", clicks: [[-30, 14], [-12, 18], [-21, 30]], dof: 5, shape: (v) => { expect(v.arcs).toHaveLength(1); } },
  { id: "arcCenter", glyph: "toolArcCenter", clicks: [[-20, 18], [-10, 22], [-22, 32]], dof: 5, shape: (v) => { expect(v.arcs).toHaveLength(1); } },
  { id: "polygonOuter", glyph: "toolPolygonOuter", clicks: [[-20, 20], [-8, 25]], dof: 4, shape: (v) => { expect(normalLines(v)).toHaveLength(6); expect(v.constraints.filter((c) => c.kind === "polygon")).toHaveLength(1); expect(v.constraints.filter((c) => c.kind === "equal")).toHaveLength(0); } },
  { id: "polygonInner", glyph: "toolPolygonInner", clicks: [[-20, 20], [-8, 25]], dof: 4, shape: (v) => { expect(normalLines(v)).toHaveLength(6); expect(v.constraints.filter((c) => c.kind === "polygon")).toHaveLength(1); expect(v.constraints.filter((c) => c.kind === "equal")).toHaveLength(0); } },
  { id: "polygonEdge", glyph: "toolPolygonEdge", clicks: [[-20, 20], [-8, 25]], dof: 4, shape: (v) => { expect(normalLines(v)).toHaveLength(6); expect(v.constraints.filter((c) => c.kind === "polygon")).toHaveLength(1); expect(v.constraints.filter((c) => c.kind === "equal")).toHaveLength(0); } },
  { id: "slotCenters", glyph: "toolSlotCenters", clicks: [[-32, 14], [-10, 22], [-20, 30]], dof: 5, shape: (v) => { expect(v.arcs).toHaveLength(2); expect(normalLines(v)).toHaveLength(2); } },
  { id: "slotOverall", glyph: "toolSlotOverall", clicks: [[-32, 14], [-10, 22], [-20, 30]], dof: 5, shape: (v) => { expect(v.arcs).toHaveLength(2); expect(normalLines(v)).toHaveLength(2); } },
  { id: "slotCenterPoint", glyph: "toolSlotCenterPoint", clicks: [[-21, 18], [-10, 22], [-20, 30]], dof: 5, shape: (v) => { expect(v.arcs).toHaveLength(2); expect(normalLines(v)).toHaveLength(2); } },
  { id: "slotArc3p", glyph: "toolSlotArc3P", clicks: [[-30, 14], [-12, 18], [-21, 30], [-21, 23]], dof: 6, shape: (v) => { expect(v.arcs).toHaveLength(4); } },
  { id: "slotArcCenter", glyph: "toolSlotArcCenter", clicks: [[-20, 10], [-10, 12], [-22, 22], [-20, 16]], dof: 6, shape: (v) => { expect(v.arcs).toHaveLength(4); } },
  { id: "ellipse", glyph: "toolEllipse", clicks: [[-20, 18], [-9, 22], [-18, 28]], dof: 5, shape: (v) => { expect(v.ellipses).toHaveLength(1); } },
  { id: "splineFit", glyph: "toolSplineFit", clicks: [[-30, 14], [-20, 30], [-10, 17]], finish: "enter", dof: 6, shape: (v) => { expect(v.splines).toHaveLength(1); expect(v.splines[0]!.fit).toHaveLength(3); } },
  { id: "splineCtrl", glyph: "toolSplineCtrl", clicks: [[-30, 14], [-20, 30], [-10, 17]], finish: "enter", dof: 6, shape: (v) => { expect(v.splines).toHaveLength(1); expect(v.splines[0]!.poles).toHaveLength(3); expect(v.splines[0]!.fit).toBeUndefined(); } },
  { id: "conic", glyph: "toolConic", clicks: [[-30, 14], [-10, 18], [-20, 30], [-20, 24]], dof: 6, shape: (v) => { expect(v.conics).toHaveLength(1); } },
  { id: "point", glyph: "toolPoint", clicks: [[-20, 20]], dof: 2, shape: (v) => { expect(v.points).toHaveLength(1); expect(v.lines).toHaveLength(0); } },
];

/** Moves the pointer over the free part of the view so the tool's pointer is drawn there. */
async function hover(page: Page, u: number, v: number): Promise<void> {
  const p = await at(page, u, v);
  await page.mouse.move(p.x + 30, p.y + 20);
  await page.mouse.move(p.x, p.y, { steps: 4 });
}

for (const row of rows) {
  test(`mouse-drawn ${row.id}: the shape, ${row.dof} degrees of freedom, one undo step, the tool's pointer`, async ({ app }) => {
    const page = await openSketch(app);
    const palette = page.getByTestId("sketch-palette");
    await expect(statusOf(page)).toHaveAttribute("data-status", "none");
    await chooseTool(page, row.id);
    await expect(page.getByTestId(`tool-${row.id}`).or(page.getByTestId("toolgroup-create-menu"))).toBeVisible();
    // The pointer: the small square with the symbol of exactly this tool.
    await hover(page, row.clicks[0]![0], row.clicks[0]![1]);
    await expect(page.getByTestId("sketch-cursor")).toHaveCount(1);
    await expect(page.getByTestId("sketch-cursor-tool")).toHaveAttribute("data-glyph", row.glyph);
    expect(await page.getByTestId("sketch-cursor-tool").evaluate((el) => el.children.length), "the symbol has drawing nodes").toBeGreaterThan(0);

    const paletteBefore = await palette.boundingBox();
    for (const [u, v] of row.clicks) await clickAt(page, [u, v]);
    if (row.finish === "enter") await page.keyboard.press("Enter");
    await expect.poll(async () => sizeOf(await readView(page)), { message: `${row.id} made something` }).toBeGreaterThan(0);
    await expect(statusOf(page)).toHaveAttribute("data-status", "under");
    const view = await readView(page);
    row.shape(view);
    expect(view.dof, `${row.id}: degrees of freedom`).toBe(row.dof);
    await expect(statusOf(page)).toContainText(`${row.dof} degrees of freedom`);
    // The tool ended with the shape: the plain pointer is back, nothing is half done.
    await expect.poll(async () => (await sessionState(page)).inProgress).toBe(false);
    expect(await palette.boundingBox()).toEqual(paletteBefore);

    // One undo step takes the whole shape away.
    await page.getByTestId("undo").click();
    await expect.poll(async () => sizeOf(await readView(page))).toBe(0);
    expect((await readView(page)).constraints).toHaveLength(0);
    await page.getByTestId("redo").click();
    await expect.poll(async () => sizeOf(await readView(page))).toBeGreaterThan(0);
    expect((await readView(page)).dof).toBe(row.dof);
    expect(app.errors).toEqual([]);
  });
}

test("a spline ends with a double click as well; a spline with control points needs three of them and says so", async ({ app }) => {
  const page = await openSketch(app);
  await chooseTool(page, "splineFit");
  await clickAt(page, [-30, 14], [-20, 30]);
  await doubleClick(page, await at(page, -10, 17));
  await expect.poll(async () => (await readView(page)).splines.length).toBe(1);
  expect((await readView(page)).splines[0]!.fit!.length).toBeGreaterThanOrEqual(3);
  await page.getByTestId("undo").click();
  await expect.poll(async () => sizeOf(await readView(page))).toBe(0);

  // Two control points are not enough: Enter makes no spline and the tool stays at its question.
  await chooseTool(page, "splineCtrl");
  await clickAt(page, [-30, 14], [-20, 30]);
  await page.keyboard.press("Enter");
  expect((await readView(page)).splines).toHaveLength(0);
  expect((await sessionState(page)).tool).toBe("splineCtrl");
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "splineCtrlNext");
  await clickAt(page, [-10, 17]);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readView(page)).splines.length).toBe(1);
  expect(app.errors).toEqual([]);
});

// -------------------------------------------------------------------------------------------------------------- the menu under "Create"

/** The expected families of the menu under "Create", in order. Line, rectangle and circle are buttons; the curves (ellipse, splines, conic), the marks (point, text) and the projections (project, intersect) are one family each. */
const FAMILIES: string[][] = [
  ["centerline", "lineMidpoint"],
  ["rectangle3p", "rectangleCenter"],
  ["circle2p", "circle3p", "circleTan2", "circleTan3"],
  ["arc3p", "arcCenter", "arcTangent"],
  ["polygonOuter", "polygonInner", "polygonEdge"],
  ["slotCenters", "slotOverall", "slotCenterPoint", "slotArc3p", "slotArcCenter"],
  ["ellipse", "splineFit", "splineCtrl", "conic"],
  ["point", "text"],
  ["mirror", "patternRect", "patternCirc"],
  ["project", "intersect"],
];

test("the menu under Create holds the tools by family in columns, a separator between two families of a column; line, rectangle and circle stay buttons", async ({ app }) => {
  const page = await openSketch(app);
  for (const id of ["line", "rectangle", "circle"]) await expect(page.getByTestId(`tool-${id}`)).toBeVisible();
  const toggle = page.getByTestId("toolgroup-create-menu");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  const list = page.getByTestId("toolgroup-create-list");
  await expect(list).toBeVisible();
  // Down the first column and then down the next: the entries in the order of the families, and between two families either a separator (in a column)
  // or the end of the column (a vertical line, never a family split in two).
  const columns = await list.evaluate((el) => Array.from(el.querySelectorAll("[data-menu-column]"), (col) => Array.from(col.children, (c) => (c.getAttribute("role") === "separator" ? "|" : (c.getAttribute("data-testid") ?? "?").replace("toolmenu-", "")))));
  const entriesInOrder = columns.flat().filter((x) => x !== "|");
  expect(entriesInOrder).toEqual(FAMILIES.flat());
  // Re-cut the flat list into families by the separators and the column ends: it must be the expected families.
  const families: string[][] = [];
  for (const column of columns) {
    let current: string[] = [];
    for (const x of column) {
      if (x === "|") { families.push(current); current = []; } else current.push(x);
    }
    families.push(current);
  }
  expect(families).toEqual(FAMILIES);
  expect(columns.length, "columns of the menu").toBeGreaterThanOrEqual(1);
  expect(columns.length).toBeLessThanOrEqual(3);
  // Every entry has an icon and a name, and none is greyed out.
  const entries = list.getByRole("menuitem");
  expect(await entries.count()).toBe(FAMILIES.flat().length);
  for (let i = 0; i < FAMILIES.flat().length; i++) {
    const entry = entries.nth(i);
    await expect(entry.locator("svg").first()).toBeAttached();
    expect((await entry.innerText()).trim().length).toBeGreaterThan(2);
    await expect(entry).not.toHaveAttribute("aria-disabled", "true");
  }
  // Left and Right change the column and keep the row as near as they can (the menu has two columns in this window); Up and Down stay in the column.
  const focused = () => page.evaluate(() => (document.activeElement as HTMLElement).getAttribute("data-testid"));
  const rowOf = () => page.evaluate(() => { const r = document.activeElement!.getBoundingClientRect(); return r.top + r.height / 2; });
  if (columns.length === 2) {
    await page.keyboard.press("Home");
    expect(await focused()).toBe("toolmenu-" + columns[0]![0]);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    const before = await rowOf();
    const from = await focused();
    await page.keyboard.press("ArrowRight");
    const right = await focused();
    expect(columns[1]!.map((x) => "toolmenu-" + x)).toContain(right);
    expect(Math.abs((await rowOf()) - before), "the row stays near").toBeLessThan(40);
    await page.keyboard.press("ArrowLeft");
    expect(await focused()).toBe(from);
    await page.keyboard.press("ArrowLeft");
    expect(columns[1]!.map((x) => "toolmenu-" + x)).toContain(await focused());
  }
  // Esc closes it and gives the focus back to the button.
  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);
  await expect(toggle).toBeFocused();
  // A chosen entry starts the tool and closes the menu.
  await toggle.click();
  await page.getByTestId("toolmenu-centerline").click();
  await expect(list).toHaveCount(0);
  expect((await sessionState(page)).tool).toBe("centerline");
  expect(app.errors).toEqual([]);
});

test("every entry of the Create menu can be reached with the mouse, and the menu does not cover its own button", async ({ app }) => {
  const page = await openSketch(app);
  const toggle = page.getByTestId("toolgroup-create-menu");
  await toggle.click();
  const list = page.getByTestId("toolgroup-create-list");
  await expect(list).toBeVisible();
  const win = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  const unreachable = await list.getByRole("menuitem").evaluateAll((items, size) =>
    items.filter((el) => { const r = el.getBoundingClientRect(); return r.top < 0 || r.bottom > size.height || r.left < 0 || r.right > size.width; }).map((el) => el.getAttribute("data-testid")), win);
  expect(unreachable, "entries outside the window").toEqual([]);
  // The columns are made so that it needs no scrolling in this window.
  const scrolls = await list.evaluate((el) => Array.from(el.querySelectorAll<HTMLElement>("*")).filter((e) => e.scrollHeight > e.clientHeight + 1 && getComputedStyle(e).overflowY !== "visible").length);
  expect(scrolls, "parts of the menu that scroll").toBe(0);
  // The menu hangs under the button: the button stays free, and the menu lies inside the window.
  const button = (await toggle.boundingBox())!;
  const box = (await list.boundingBox())!;
  expect(box.y, "the menu starts under its button").toBeGreaterThanOrEqual(button.y + button.height - 1);
  expect(box.y + box.height).toBeLessThanOrEqual(win.height);
  // Every entry answers a mouse press where it is drawn (the last one of the last column, too).
  const last = page.getByTestId("toolmenu-patternCirc");
  await last.click();
  await expect(list).toHaveCount(0);
  expect((await sessionState(page)).tool).toBe("patternCirc");
  expect(app.errors).toEqual([]);
});

test("the entries of the Create menu are one line each: the name is not repeated as a second line", async ({ app }) => {
  const page = await openSketch(app);
  await page.getByTestId("toolgroup-create-menu").click();
  const list = page.getByTestId("toolgroup-create-list");
  const heights = await list.getByRole("menuitem").evaluateAll((items) => items.map((el) => [el.getAttribute("data-testid"), el.getBoundingClientRect().height, el.querySelectorAll("small").length] as const));
  for (const [id, height, hints] of heights) {
    expect(hints, id + " has no second line").toBe(0);
    expect(height, id + " is one line high").toBeLessThan(40);
  }
  // An entry with a key shows it as a key cap on the same line, and is exactly as high as an entry without one.
  const rows = await list.getByRole("menuitem").evaluateAll((items) =>
    items.map((el) => {
      const cap = el.querySelector("kbd");
      const name = cap?.previousElementSibling;
      const c = cap?.getBoundingClientRect();
      const n = name?.getBoundingClientRect();
      return { id: el.getAttribute("data-testid"), height: el.getBoundingClientRect().height, cap: cap !== null, sameLine: c && n ? Math.abs(c.top + c.height / 2 - (n.top + n.height / 2)) < 6 : null, right: c ? c.left > (n?.right ?? 0) : null };
    }),
  );
  const withKey = rows.filter((r) => r.cap);
  const without = rows.filter((r) => !r.cap);
  expect(withKey.length, "entries with a key cap").toBeGreaterThan(0);
  for (const r of withKey) {
    expect(r.sameLine, r.id + " key cap on the name's line").toBe(true);
    expect(r.right, r.id + " key cap right of the name").toBe(true);
  }
  if (without.length > 0) for (const r of withKey) expect(r.height, r.id + " as high as an entry without a key").toBeCloseTo(without[0]!.height, 0);
  expect(app.errors).toEqual([]);
});

test("Esc closes the Create menu also when something is selected and leaves the selection alone", async ({ app }) => {
  const page = await openSketch(app);
  const id = await seedLine(page, [-60, 20], [-20, 32]);
  await selectIds(page, [id]);
  await page.getByTestId("toolgroup-create-menu").click();
  await expect(page.getByTestId("toolgroup-create-list")).toBeVisible();
  await expect(page.locator("[data-testid='toolgroup-create-list'] [role='menuitem']:focus")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("toolgroup-create-list")).toHaveCount(0);
  expect((await sessionState(page)).selection).toEqual([id]);
});

// -------------------------------------------------------------------------------------------------------------- tangent tools

/** Two long lines for the tangent circle tools to touch (4 degrees of freedom each, so 8 together). */
async function seedTwoLines(page: Page): Promise<void> {
  await command(page, "sketch.line.add", { start: { x: -60, y: 10 }, end: { x: -5, y: 22 } });
  await command(page, "sketch.line.add", { start: { x: -60, y: 70 }, end: { x: -8, y: 38 } });
}

test("circle by 2 tangents: two lines and a radius make a circle that touches both, one degree of freedom, one undo step", async ({ app }) => {
  const page = await openSketch(app);
  await seedTwoLines(page);
  const before = await readView(page);
  expect(before.dof).toBe(8);
  await chooseTool(page, "circleTan2");
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "circleTan2First");
  await clickAt(page, [-40, 14.4]);
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "circleTan2Second");
  await clickAt(page, [-30, 53]);
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "circleTan2Radius");
  await click(page, await at(page, -22, 31));
  await expect.poll(async () => (await readView(page)).circles.length).toBe(1);
  const view = await readView(page);
  expect(view.constraints.filter((c) => c.kind === "tangent")).toHaveLength(2);
  expect(view.dof - before.dof, "one degree of freedom is added: the radius").toBe(1);
  await page.getByTestId("undo").click();
  await expect.poll(async () => (await readView(page)).circles.length).toBe(0);
  expect((await readView(page)).dof).toBe(before.dof);
  expect(app.errors).toEqual([]);
});

test("circle by 3 tangents: three lines make a fully determined circle, no degree of freedom added", async ({ app }) => {
  const page = await openSketch(app);
  await seedTwoLines(page);
  await command(page, "sketch.line.add", { start: { x: -62, y: 20 }, end: { x: -64, y: 62 } });
  const before = await readView(page);
  await chooseTool(page, "circleTan3");
  await clickAt(page, [-40, 14.4]);
  await clickAt(page, [-30, 53]);
  await click(page, await at(page, -63, 40));
  await expect.poll(async () => (await readView(page)).circles.length).toBe(1);
  const view = await readView(page);
  expect(view.constraints.filter((c) => c.kind === "tangent")).toHaveLength(3);
  expect(view.dof - before.dof).toBe(0);
  expect(app.errors).toEqual([]);
});

test("a click into empty space with a tangent circle tool makes no circle, keeps the tool and says in the hint line that nothing is there to click", async ({ app }) => {
  const page = await openSketch(app);
  await seedTwoLines(page);
  const before = await readView(page);
  const steps = await timelineLength(page);
  for (const id of ["circleTan2", "circleTan3"]) {
    await chooseTool(page, id);
    const prompt = page.getByTestId("sketch-prompt");
    await clickAt(page, [-20, 60]); // nothing there
    // No dialog and no failure, only the hint line: it says what the click found and what to click; the next click brings the instruction back.
    await expect(prompt).toHaveAttribute("data-prompt", "noTangentCurve");
    await expect(prompt).toBeVisible();
    await expect(prompt).toHaveText("There is no line, circle or arc there. Click one.");
    await expect(page.getByTestId("sketch-reject-dialog")).toHaveCount(0);
    const s = await sessionState(page);
    expect(s).toMatchObject({ tool: id, inProgress: false });
    expect((await readView(page)).circles).toHaveLength(0);
    // A click on a curve still works afterwards: the tool was not spoiled.
    await clickAt(page, [-40, 14.4]);
    await expect(prompt).toHaveAttribute("data-prompt", `${id}Second`);
    // The same curve again: it is chosen already.
    await clickAt(page, [-30, 16.55]);
    await expect(prompt).toHaveAttribute("data-prompt", "tangentCurveTaken");
    await expect(prompt).toHaveText("That curve is already chosen. Click another one.");
    await page.keyboard.press("Escape");
  }
  expect(await readView(page)).toMatchObject({ dof: before.dof });
  expect(await timelineLength(page)).toBe(steps);
  expect(app.errors).toEqual([]);
});

test("tangent arc: from the end of a line, tangent to it, and it stays tangent when points are dragged afterwards", async ({ app }) => {
  const page = await openSketch(app);
  await command(page, "sketch.line.add", { start: { x: -50, y: 12 }, end: { x: -25, y: 20 } });
  await chooseTool(page, "arcTangent");
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "arcTangentStart");
  await clickAt(page, [-25, 20]);
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "arcTangentEnd");
  await clickAt(page, [-10, 38]);
  await expect.poll(async () => (await readView(page)).arcs.length).toBe(1);
  const tangentGap = async (): Promise<number> => {
    const v = await readView(page);
    const arc = v.arcs[0]!;
    const line = v.lines[0]!;
    const point = (id: string) => v.points.find((p) => p.id === id)!;
    const centre = point(arc.center);
    // The joint is the point the line and the arc share (their end points are the same point or joined by a constraint).
    const ends = [point(line.p1), point(line.p2)];
    const start = point(arc.start), end = point(arc.end);
    const joint = ends.reduce((best, p) => (Math.min(Math.hypot(p.x - start.x, p.y - start.y), Math.hypot(p.x - end.x, p.y - end.y)) < Math.min(Math.hypot(best.x - start.x, best.y - start.y), Math.hypot(best.x - end.x, best.y - end.y)) ? p : best));
    const other = ends.find((p) => p !== joint)!;
    const dx = joint.x - other.x, dy = joint.y - other.y;
    const rx = joint.x - centre.x, ry = joint.y - centre.y;
    // The line direction and the radius at the joint are perpendicular when the arc touches the line: the cosine of their angle is zero.
    return Math.abs((dx * rx + dy * ry) / (Math.hypot(dx, dy) * Math.hypot(rx, ry)));
  };
  expect((await readView(page)).constraints.map((c) => c.kind)).toContain("tangent");
  expect(await tangentGap()).toBeLessThan(1e-4);
  // Drag the far end of the arc and the far end of the line: the touch stays.
  const view = await readView(page);
  const arc = view.arcs[0]!;
  const lineEnds = [view.lines[0]!.p1, view.lines[0]!.p2].map((id) => view.points.find((p) => p.id === id)!);
  const farArc = [arc.start, arc.end].map((id) => view.points.find((p) => p.id === id)!).reduce((a, b) => (Math.hypot(a.x + 25, a.y - 20) > Math.hypot(b.x + 25, b.y - 20) ? a : b));
  const from = await at(page, farArc.x, farArc.y);
  await page.mouse.move(from.x, from.y, { steps: 3 });
  await page.mouse.down();
  await page.mouse.move(from.x - 25, from.y + 35, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await readView(page)).points.find((p) => p.id === farArc.id)!.x).not.toBeCloseTo(farArc.x, 1);
  expect(await tangentGap()).toBeLessThan(1e-3);
  const farLine = lineEnds.reduce((a, b) => (a.x < b.x ? a : b));
  const lineFrom = await at(page, farLine.x, farLine.y);
  await page.mouse.move(lineFrom.x, lineFrom.y, { steps: 3 });
  await page.mouse.down();
  await page.mouse.move(lineFrom.x - 10, lineFrom.y - 30, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await readView(page)).points.find((p) => p.id === farLine.id)!.y).not.toBeCloseTo(farLine.y, 1);
  expect(await tangentGap()).toBeLessThan(1e-3);
  expect((await readView(page)).constraints.map((c) => c.kind)).toContain("tangent");
  expect(app.errors).toEqual([]);
});

// -------------------------------------------------------------------------------------------------------------- Space and the right mouse button

test("Space starts the last used new tool again; the right mouse button cancels what is open and never leaves the tool", async ({ app }) => {
  const page = await openSketch(app);
  await chooseTool(page, "ellipse");
  await clickAt(page, [-20, 20]);
  expect((await sessionState(page)).inProgress).toBe(true);
  // Right click: the half-made ellipse is gone, the tool stays, the pointer square is still there.
  await rightClick(page, await at(page, -10, 22));
  await expect.poll(async () => (await sessionState(page)).inProgress).toBe(false);
  expect((await sessionState(page)).tool).toBe("ellipse");
  expect((await readView(page)).ellipses).toHaveLength(0);
  await expect(page.getByTestId("sketch-cursor")).toHaveCount(1);
  // Right click with nothing open changes nothing.
  const steps = await timelineLength(page);
  await rightClick(page, await at(page, -10, 22));
  expect((await sessionState(page)).tool).toBe("ellipse");
  expect(await timelineLength(page)).toBe(steps);
  // Finish one ellipse, leave the tool, press Space: the same tool is on again, the status line says so.
  await clickAt(page, [-20, 20], [-9, 24], [-19, 30]);
  await expect.poll(async () => (await readView(page)).ellipses.length).toBe(1);
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await sessionState(page)).tool).toBe("select");
  await page.keyboard.press("Space");
  await expect.poll(async () => (await sessionState(page)).tool).toBe("ellipse");
  await expect(page.getByTestId("status-message")).toHaveText("Repeated: Ellipse");
  // A tool chosen from the menu is the last one afterwards too.
  await page.keyboard.press("Escape");
  await chooseTool(page, "polygonInner");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Space");
  await expect.poll(async () => (await sessionState(page)).tool).toBe("polygonInner");
  expect(app.errors).toEqual([]);
});

// -------------------------------------------------------------------------------------------------------------- line type

const lineTypeButton = (page: Page, type: "normal" | "construction" | "centerline") => page.getByTestId(`line-type-${type}`);

/** A line long enough to hit with the mouse; its id. */
async function seedLine(page: Page, from: [number, number], to: [number, number], construction = false): Promise<string> {
  await command(page, "sketch.line.add", { start: { x: from[0], y: from[1] }, end: { x: to[0], y: to[1] }, ...(construction ? { construction: true } : {}) });
  return (await readView(page)).lines.at(-1)!.id;
}

test("line type in the palette: greyed out with nothing selected, switches the selected lines, one undo step each, a mixed selection has no active choice", async ({ app }) => {
  const page = await openSketch(app);
  const section = page.getByTestId("line-type-section");
  await expect(section).toBeVisible();
  for (const type of ["normal", "construction", "centerline"] as const) await expect(lineTypeButton(page, type)).toBeDisabled();
  const first = await seedLine(page, [-60, 20], [-20, 32]);
  const second = await seedLine(page, [-60, 50], [-20, 60], true);

  // One ordinary line selected with the mouse: all three are available, "normal" is on.
  await click(page, await at(page, -40, 26));
  await expect.poll(async () => (await sessionState(page)).selection).toEqual([first]);
  for (const type of ["normal", "construction", "centerline"] as const) await expect(lineTypeButton(page, type)).toBeEnabled();
  await expect(lineTypeButton(page, "normal")).toHaveAttribute("aria-checked", "true");
  await lineTypeButton(page, "centerline").click();
  await expect.poll(async () => (await readView(page)).lines.find((l) => l.id === first)!.role).toBe("centerline");
  expect((await readView(page)).lines.find((l) => l.id === first)!.construction).toBe(true);
  await expect(lineTypeButton(page, "centerline")).toHaveAttribute("aria-checked", "true");
  await page.getByTestId("undo").click();
  await expect.poll(async () => (await readView(page)).lines.find((l) => l.id === first)!.role).toBeUndefined();
  expect((await readView(page)).lines.find((l) => l.id === first)!.construction).toBe(false);
  await lineTypeButton(page, "construction").click();
  await expect.poll(async () => (await readView(page)).lines.find((l) => l.id === first)!.construction).toBe(true);
  await page.getByTestId("undo").click();
  await expect.poll(async () => (await readView(page)).lines.find((l) => l.id === first)!.construction).toBe(false);

  // A mixed selection (one normal, one construction line): no choice is on, but all are available.
  await selectIds(page, [first, second]);
  for (const type of ["normal", "construction", "centerline"] as const) {
    await expect(lineTypeButton(page, type)).toBeEnabled();
    await expect(lineTypeButton(page, type)).toHaveAttribute("aria-checked", "false");
  }
  await lineTypeButton(page, "construction").click();
  await expect.poll(async () => (await readView(page)).lines.every((l) => l.construction)).toBe(true);
  await expect(lineTypeButton(page, "construction")).toHaveAttribute("aria-checked", "true");
  expect(app.errors).toEqual([]);
});

test("line type: a circle among the selection makes the centre line unavailable and says why; German words", async ({ app }) => {
  const page = await openSketch(app, "lang=de");
  const line = await seedLine(page, [-60, 20], [-20, 32]);
  await command(page, "sketch.circle.add", { center: { x: -40, y: 55 }, diameter: "20 mm" });
  const circle = (await readView(page)).circles[0]!.id;
  await expect(page.getByTestId("line-type-section")).toContainText("Linienart");
  await expect(lineTypeButton(page, "normal")).toHaveText("Standard");
  await expect(lineTypeButton(page, "construction")).toHaveText("Hilfslinie");
  await expect(lineTypeButton(page, "centerline")).toHaveText("Mittellinie");
  await selectIds(page, [line, circle]);
  await expect(lineTypeButton(page, "normal")).toBeEnabled();
  await expect(lineTypeButton(page, "construction")).toBeEnabled();
  await expect(lineTypeButton(page, "centerline")).toBeDisabled();
  // The reason is the button's hint (tooltip) and the button is not a dead end for the keyboard user: the text is there to read.
  const hint = await lineTypeButton(page, "centerline").evaluate((el) => (el.closest(".hc-tip") ?? el).getAttribute("data-tip") ?? el.getAttribute("title") ?? el.getAttribute("aria-description") ?? "");
  expect(hint).toBe("Nur Linien können Mittellinien sein.");
  await lineTypeButton(page, "construction").click();
  await expect.poll(async () => (await readView(page)).circles[0]!.construction).toBe(true);
  expect((await readView(page)).lines[0]!.construction).toBe(true);
  expect(app.errors).toEqual([]);
});

const THEMES = ["praezision", "skizze", "graphit", "blaupause", "kontrast", "farbsicher", "daemmerung"] as const;
const MODES = ["light", "dark"] as const;

test("the centre line is drawn dash-dot, the construction line dashed, the ordinary line solid, and the rubber band of the centre line tool dash-dot, in every theme", async ({ app }) => {
  test.setTimeout(420_000);
  for (const theme of THEMES) {
    for (const mode of MODES) {
      const page = await openSketch(app, `lang=en&theme=${theme}&mode=${mode}`);
      // Three long horizontal lines 120 mm apart from each other vertically and well apart from the origin and the axes.
      await command(page, "sketch.line.add", { start: { x: -140, y: 33 }, end: { x: -20, y: 33 } });
      await command(page, "sketch.line.add", { start: { x: -140, y: 57 }, end: { x: -20, y: 57 }, construction: true });
      await command(page, "sketch.centerline.add", { start: { x: -140, y: 77 }, end: { x: -20, y: 77 } });
      await page.mouse.move(2, 2);
      const shot = await shootHost(page);
      const patterns: Record<string, string> = {};
      for (const [name, v] of [["normal", 33], ["construction", 57], ["centerline", 77]] as const) {
        const a = await at(page, -140, v), b = await at(page, -20, v);
        patterns[name] = patternOf(runsAlong(shot, a, b));
      }
      expect(patterns, `${theme} ${mode}`).toEqual({ normal: "solid", construction: "dashed", centerline: "dashdot" });

      // The rubber band: after the first click the line to the pointer is already dash-dot.
      await chooseTool(page, "centerline");
      await clickAt(page, [-140, 87]);
      const end = await at(page, -20, 87);
      await page.mouse.move(end.x, end.y, { steps: 6 });
      await expect(page.getByTestId("typed-fields")).toBeVisible();
      // The length field sits on the line while it is drawn: it is hidden for the picture (a style set through the CSSOM, the page allows nothing else).
      await page.getByTestId("typed-fields").evaluate((el) => { (el as HTMLElement).style.visibility = "hidden"; });
      const band = await shootHost(page);
      const runs = runsAlong(band, await at(page, -130, 87), await at(page, -30, 87));
      expect(patternOf(runs), `${theme} ${mode}: rubber band ${JSON.stringify(runs)}`).toBe("dashdot");
      await page.keyboard.press("Escape");
      expect(app.errors).toEqual([]);
    }
  }
});
