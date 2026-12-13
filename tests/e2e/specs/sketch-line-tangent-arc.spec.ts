// The tangent arc out of the LINE tool, with the real mouse: pressing on the point the chain stands on (the end of the line just drawn) and dragging
// away makes an arc that leaves the line tangent, ends where the pointer is let go and carries the chain on from there. A click on that point makes
// nothing, a drag shorter than the drag threshold makes nothing. The arc tool's own way is in sketch-create-draw.spec.ts; the geometry in
// tests/unit/model/arc-math.test.ts.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { at, chooseTool, click, clickAt, openSketch, pxPerMm, readView, sessionState, undo, type DriveView } from "../support/sketch-drive.ts";

// The end of the line is not the origin: a line that ends on the origin ends the chain.
const A: [number, number] = [-30, 10];
const B: [number, number] = [-5, 10];

const point = (v: DriveView, id: string) => v.points.find((p) => p.id === id)!;

/** Press at a sketch point, drag to another one in steps, release (the pointer is real, nothing is snapped by the test). */
async function dragFromTo(page: Page, from: [number, number], to: [number, number]): Promise<void> {
  const a = await at(page, from[0], from[1]);
  const b = await at(page, to[0], to[1]);
  await page.mouse.move(a.x, a.y, { steps: 3 });
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await page.mouse.up();
}

/** The line A-B on the way: two clicks of the line tool; the chain stands on B afterwards. */
async function lineThenStandOnEnd(page: Page): Promise<void> {
  await chooseTool(page, "line");
  await clickAt(page, [A[0], A[1]], [B[0], B[1]]);
  await expect.poll(async () => (await readView(page)).lines.length).toBe(1);
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "lineEnd");
}

test("line tool: pressing on the end of the line and dragging away makes a tangent arc that ends where the pointer is let go, and the chain goes on from there", async ({ app }) => {
  test.setTimeout(120_000);
  const page = await openSketch(app);
  await lineThenStandOnEnd(page);
  const ppm = await pxPerMm(page);

  await dragFromTo(page, B, [B[0] + 20, B[1] + 15]);
  await expect.poll(async () => (await readView(page)).arcs.length).toBe(1);
  const view = await readView(page);
  expect(view.lines).toHaveLength(1);
  expect(view.constraints.map((c) => c.kind), "the arc is tangent to the line (a constraint, not only a drawn shape)").toContain("tangent");

  // The arc's free end is where the pointer was let go (within a few pixels), its other end is the line's end B.
  const arc = view.arcs[0]!;
  const ends = [point(view, arc.start), point(view, arc.end)];
  const free = ends.reduce((a, b) => (Math.hypot(a.x - B[0], a.y - B[1]) > Math.hypot(b.x - B[0], b.y - B[1]) ? a : b));
  const joint = ends.find((p) => p !== free)!;
  expect(Math.hypot(free.x - (B[0] + 20), free.y - (B[1] + 15)), "the arc ends where the pointer was let go").toBeLessThan(3 / ppm);
  expect(Math.hypot(joint.x - B[0], joint.y - B[1]), "the arc starts at the line's end").toBeLessThan(1e-3);
  // Tangent: the radius at the joint is perpendicular to the line (which is horizontal here), so the centre lies straight above the joint.
  const centre = point(view, arc.center);
  expect(Math.abs(centre.x - joint.x), "the centre stands straight above the joint").toBeLessThan(1e-4);
  expect(centre.y, "the arc bends to the side the pointer went").toBeGreaterThan(5);
  expect(Math.hypot(free.x - centre.x, free.y - centre.y)).toBeCloseTo(Math.hypot(joint.x - centre.x, joint.y - centre.y), 4);

  // The chain stands on the arc's end: the next click makes a line from there.
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "lineEnd");
  await clickAt(page, [B[0] + 50, B[1] + 15]);
  await expect.poll(async () => (await readView(page)).lines.length).toBe(2);
  const after = await readView(page);
  const next = after.lines.find((l) => l.id !== view.lines[0]!.id)!;
  const startOfNext = point(after, next.p1);
  expect(Math.hypot(startOfNext.x - free.x, startOfNext.y - free.y), "the next segment starts at the arc's end").toBeLessThan(1e-3);
  expect(app.errors).toEqual([]);
});

test("line tool: the drag is one undo step, and undoing it leaves the line standing with no tangent constraint", async ({ app }) => {
  test.setTimeout(120_000);
  const page = await openSketch(app);
  await lineThenStandOnEnd(page);
  await dragFromTo(page, B, [B[0] + 20, B[1] - 15]);
  await expect.poll(async () => (await readView(page)).arcs.length).toBe(1);
  await undo(page);
  await expect.poll(async () => (await readView(page)).arcs.length).toBe(0);
  const view = await readView(page);
  expect(view.lines).toHaveLength(1);
  expect(view.constraints.filter((c) => c.kind === "tangent")).toHaveLength(0);
  expect(app.errors).toEqual([]);
});

test("line tool: a click on the end of the line and a drag shorter than the threshold make no arc and no zero-length line", async ({ app }) => {
  test.setTimeout(120_000);
  const page = await openSketch(app);
  await lineThenStandOnEnd(page);
  const end = await at(page, B[0], B[1]);

  await click(page, end);
  await dragFromTo(page, B, [B[0] + 0.5 / (await pxPerMm(page)), B[1]]);
  const view = await readView(page);
  expect(view.arcs).toHaveLength(0);
  expect(view.lines).toHaveLength(1);
  // The chain still stands on the end: the next real click makes the second line.
  expect((await sessionState(page)).inProgress).toBe(true);
  await clickAt(page, [B[0] + 30, B[1] + 10]);
  await expect.poll(async () => (await readView(page)).lines.length).toBe(2);
  expect((await readView(page)).arcs).toHaveLength(0);
  expect(app.errors).toEqual([]);
});

test("line tool: pressing away from the chain's point is a normal segment (the arc gesture needs the press on the end)", async ({ app }) => {
  test.setTimeout(120_000);
  const page = await openSketch(app);
  await lineThenStandOnEnd(page);
  // A press 40 px away from the end of the line is no arc: a click there ends the next segment.
  const far = await at(page, B[0], B[1], 40, -40);
  await click(page, far);
  await expect.poll(async () => (await readView(page)).lines.length).toBe(2);
  expect((await readView(page)).arcs).toHaveLength(0);
  expect(app.errors).toEqual([]);
});
