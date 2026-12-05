// part 5: mirror and pattern in the real program (native engine, protocol 9): a mirror at a line (the copy lies at the
// exact mirror image, tied to its source, one undo step; what is its own mirror image gets no copy), the refusal in German words for a copy of
// a pattern, deleting a point of a mirrored spline (source and copy stay built the same), a centre line set on one copy of a pattern holds for
// the source and every copy, and the circle through three corners of a fully dimensioned rectangle (made, no message about redundancy). At the end: Esc and the right mouse button in the three copy tools keep a final set (E101).
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { at, chooseTool, click, clickAt, command, openSketch, readView, selectIds, sessionState, statusOf, undo, type DriveView } from "../support/sketch-drive.ts";
import { expectUnchanged, fingerprint, hintId, hoverAt, readSketch, rightClickUV } from "../support/sketch-modify.ts";

/** A triangle (polygon inside a circle) of 30 mm across on the left, and a long vertical centre line on its right as the mirror line. */
async function seedTriangleAndAxis(page: Page): Promise<{ sources: string[]; axis: string }> {
  await command(page, "sketch.polygon.add", { mode: "inner", sides: 3, center: { x: -60, y: 40 }, diameter: "30 mm", angle: 10 });
  const triangle = await readView(page);
  const sources = triangle.lines.filter((l) => !l.construction).map((l) => l.id);
  await command(page, "sketch.centerline.add", { start: { x: -20, y: 0 }, end: { x: -22, y: 90 } });
  const axis = (await readView(page)).lines.find((l) => l.role === "centerline")!.id;
  return { sources, axis };
}

/** The mirror image of a point at the line through a and b. */
function mirrorAt(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): { x: number; y: number } {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy);
  const foot = { x: a.x + t * dx, y: a.y + t * dy };
  return { x: 2 * foot.x - p.x, y: 2 * foot.y - p.y };
}

const pointOf = (v: DriveView, id: string) => v.points.find((p) => p.id === id)!;

test("mirror: the copy lies at the exact mirror image, tied to its source by symmetry, adds no freedom, is one undo step", async ({ app }) => {
  const page = await openSketch(app);
  const { sources, axis } = await seedTriangleAndAxis(page);
  const before = await readView(page);
  await selectIds(page, sources);
  await chooseTool(page, "mirror");
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "mirrorLine");
  // The click on the mirror line makes the copy.
  await click(page, await at(page, -21, 45));
  await expect.poll(async () => (await readView(page)).lines.filter((l) => !l.construction).length, { timeout: 20_000 }).toBeGreaterThan(before.lines.filter((l) => !l.construction).length);
  const after = await readView(page);
  const a = pointOf(after, after.lines.find((l) => l.id === axis)!.p1), b = pointOf(after, after.lines.find((l) => l.id === axis)!.p2);
  const sourcePoints = new Set(sources.flatMap((id) => [after.lines.find((l) => l.id === id)!.p1, after.lines.find((l) => l.id === id)!.p2]));
  const copies = after.lines.filter((l) => !before.lines.some((o) => o.id === l.id));
  expect(copies, "three lines in the copy").toHaveLength(3);
  const copyPoints = [...new Set(copies.flatMap((l) => [l.p1, l.p2]))].map((id) => pointOf(after, id));
  for (const id of sourcePoints) {
    const mirrored = mirrorAt(pointOf(after, id), a, b);
    const found = copyPoints.some((p) => Math.hypot(p.x - mirrored.x, p.y - mirrored.y) < 1e-5);
    expect(found, `the mirror image of ${id} is a point of the copy`).toBe(true);
  }
  expect(after.constraints.filter((c) => c.kind === "symmetric").length).toBeGreaterThanOrEqual(3);
  expect(after.dof, "the copy is tied to its source: no freedom added").toBe(before.dof);
  expect((await sessionState(page)).tool).toBe("select");
  await page.getByTestId("undo").click();
  await expect.poll(async () => (await readView(page)).lines.length).toBe(before.lines.length);
  expect((await readView(page)).dof).toBe(before.dof);
  expect(app.errors).toEqual([]);
});

test("mirror: what is its own mirror image gets no copy; if that is everything the sketch says so and stays as it was", async ({ app }) => {
  const page = await openSketch(app, "lang=de");
  await command(page, "sketch.centerline.add", { start: { x: -20, y: 0 }, end: { x: -20, y: 90 } });
  const axis = (await readView(page)).lines[0]!.id;
  // A circle with its centre on the mirror line is its own mirror image; one beside it is not.
  await command(page, "sketch.circle.add", { center: { x: -20, y: 60 }, diameter: "10 mm" });
  await command(page, "sketch.circle.add", { center: { x: -50, y: 30 }, diameter: "14 mm" });
  const view = await readView(page);
  const [onAxis, beside] = view.circles;
  // Both together: only the one beside the line is copied.
  await page.evaluate(async ([sources, line]) => (window as unknown as { __halfcube: { editor: { addShape(id: string, input: unknown): Promise<unknown> } } }).__halfcube.editor.addShape("mirror", { sources, axis: line }), [[onAxis!.id, beside!.id], axis] as const);
  const mirrored = await readView(page);
  expect(mirrored.circles, "two circles and one copy, not two").toHaveLength(3);
  // Only the circle on the line: nothing to copy; the editor refuses and the user is told in his own words.
  await selectIds(page, [onAxis!.id]);
  await chooseTool(page, "mirror");
  await click(page, await at(page, -20, 20));
  const dialog = page.getByTestId("sketch-reject-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Diese Änderung ist nicht möglich");
  await expect(dialog).toContainText("HC-SKETCH-INVALID");
  await page.getByRole("button", { name: "Schließen" }).click();
  await expect(dialog).toHaveCount(0);
  expect((await readView(page)).circles).toHaveLength(mirrored.circles.length);
  expect(app.errors).toEqual([]);
});

test("mirror: the refusal when everything is its own mirror image is worded in German in the German interface", async ({ app }) => {
  const page = await openSketch(app, "lang=de");
  await command(page, "sketch.centerline.add", { start: { x: -20, y: 0 }, end: { x: -20, y: 90 } });
  await command(page, "sketch.circle.add", { center: { x: -20, y: 60 }, diameter: "10 mm" });
  const circle = (await readView(page)).circles[0]!.id;
  await selectIds(page, [circle]);
  await chooseTool(page, "mirror");
  await click(page, await at(page, -20, 20));
  const dialog = page.getByTestId("sketch-reject-dialog");
  await expect(dialog).toBeVisible();
  expect(await dialog.innerText()).not.toMatch(/Everything chosen lies on the mirror line/);
});

test("mirror: a copy of a pattern cannot be mirrored; the refusal is in the user's language and the sketch stays as it was", async ({ app }) => {
  const page = await openSketch(app, "lang=de");
  await command(page, "sketch.centerline.add", { start: { x: -10, y: 0 }, end: { x: -10, y: 90 } });
  await command(page, "sketch.circle.add", { center: { x: -80, y: 40 }, diameter: "12 mm" });
  const view = await readView(page);
  const source = view.circles[0]!.id;
  await page.evaluate(
    async (id) =>
      (window as unknown as { __halfcube: { editor: { addShape(id: string, input: unknown): Promise<unknown> } } }).__halfcube.editor.addShape("pattern", {
        kind: "rectangular", sources: [id], count1: 3, direction1: { value: 0, unit: "deg" }, spacing1: { value: 20, unit: "mm" },
      }),
    source,
  );
  const patterned = await readView(page);
  expect(patterned.circles).toHaveLength(3);
  const copy = patterned.circles.find((c) => c.id !== source)!;
  await selectIds(page, [copy.id]);
  await chooseTool(page, "mirror");
  await click(page, await at(page, -10, 30));
  const dialog = page.getByTestId("sketch-reject-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Diese Änderung ist nicht möglich");
  await expect(dialog).toContainText("Kopien einer Anordnung lassen sich nicht spiegeln");
  await expect(dialog).toContainText("Spiegle die Quelle und lege auf der anderen Seite eine eigene Anordnung an.");
  expect((await readView(page)).circles).toHaveLength(3);
  expect(app.errors).toEqual([]);
});

test("deleting a point of a mirrored spline works; the source and its copy are built the same afterwards", async ({ app }) => {
  const page = await openSketch(app);
  await command(page, "sketch.centerline.add", { start: { x: -10, y: 0 }, end: { x: -10, y: 90 } });
  await command(page, "sketch.spline.add", { kind: "fit", points: [{ x: -70, y: 20 }, { x: -55, y: 40 }, { x: -40, y: 25 }, { x: -25, y: 50 }] });
  const view = await readView(page);
  const axis = view.lines[0]!.id;
  const source = view.splines[0]!;
  await page.evaluate(async ([sources, line]) => (window as unknown as { __halfcube: { editor: { addShape(id: string, input: unknown): Promise<unknown> } } }).__halfcube.editor.addShape("mirror", { sources, axis: line }), [[source.id], axis] as const);
  const mirrored = await readView(page);
  expect(mirrored.splines).toHaveLength(2);
  expect(mirrored.splines[0]!.fit).toHaveLength(4);
  expect(mirrored.splines[1]!.fit).toHaveLength(4);
  // Remove an inner fit point of the source.
  const inner = mirrored.splines[0]!.fit![1]!.point;
  const outcome = await page.evaluate((id) => (window as unknown as { __halfcube: { editor: { remove(ids: string[]): Promise<{ ok: boolean; message?: string }> } } }).__halfcube.editor.remove([id]), inner);
  expect(outcome, JSON.stringify(outcome)).toMatchObject({ ok: true });
  const after = await readView(page);
  expect(after.splines.length, "both splines are still there").toBe(2);
  const [a, b] = after.splines;
  expect(a!.fit!.length, "the source lost the point").toBe(3);
  expect(b!.fit!.length, "the copy lost the same point").toBe(3);
  expect(a!.poles.length).toBe(b!.poles.length);
  expect(after.constraints.filter((c) => c.kind === "symmetric").length).toBeGreaterThanOrEqual(1);
  // The copy is still the mirror image of the source: every fit point of the copy is the mirror image of its source's.
  const line = after.lines.find((l) => l.id === axis)!;
  const p1 = pointOf(after, line.p1), p2 = pointOf(after, line.p2);
  a!.fit!.forEach((f, i) => {
    const m = mirrorAt(pointOf(after, f.point), p1, p2);
    const c = pointOf(after, b!.fit![i]!.point);
    expect(Math.hypot(c.x - m.x, c.y - m.y)).toBeLessThan(1e-4);
  });
  expect(app.errors).toEqual([]);
});

test("a centre line set on one copy of a pattern holds for the source and every copy", async ({ app }) => {
  const page = await openSketch(app);
  await command(page, "sketch.line.add", { start: { x: -90, y: 20 }, end: { x: -60, y: 28 } });
  const source = (await readView(page)).lines[0]!.id;
  await page.evaluate(
    async (id) =>
      (window as unknown as { __halfcube: { editor: { addShape(id: string, input: unknown): Promise<unknown> } } }).__halfcube.editor.addShape("pattern", {
        kind: "rectangular", sources: [id], count1: 3, direction1: { value: 90, unit: "deg" }, spacing1: { value: 25, unit: "mm" },
      }),
    source,
  );
  const patterned = await readView(page);
  expect(patterned.lines).toHaveLength(3);
  const copy = patterned.lines.find((l) => l.id !== source)!;
  await selectIds(page, [copy.id]);
  await page.getByTestId("line-type-centerline").click();
  await expect.poll(async () => (await readView(page)).lines.every((l) => l.role === "centerline"), { timeout: 15_000 }).toBe(true);
  expect((await readView(page)).lines.every((l) => l.construction)).toBe(true);
  // One undo step takes it back for all of them.
  await page.getByTestId("undo").click();
  await expect.poll(async () => (await readView(page)).lines.every((l) => l.role === undefined)).toBe(true);
  expect(app.errors).toEqual([]);
});

test("a circle through three corners of a fully dimensioned rectangle is made, with no message about redundancy", async ({ app }) => {
  const page = await openSketch(app);
  await command(page, "sketch.rectangle.add", { corner1: { snap: "@origin" }, corner2: { x: -60, y: 40 } });
  let view = await readView(page);
  const at0 = (id: string) => pointOf(view, id);
  const bottom = view.lines.find((l) => at0(l.p1).y === 0 && at0(l.p2).y === 0)!;
  const side = view.lines.find((l) => Math.abs(at0(l.p1).x + 60) < 1e-9 && Math.abs(at0(l.p2).x + 60) < 1e-9)!;
  await command(page, "sketch.dimension.add", { kind: "distance", refs: [bottom.id], value: "60 mm" });
  await command(page, "sketch.dimension.add", { kind: "distance", refs: [side.id], value: "40 mm" });
  await expect(statusOf(page)).toHaveAttribute("data-status", "full", { timeout: 15_000 });
  view = await readView(page);
  expect(view.dof).toBe(0);
  await chooseTool(page, "circle3p");
  await clickAt(page, [0, 0], [-60, 0], [-60, 40]);
  await expect.poll(async () => (await readView(page)).circles.length).toBe(1);
  await expect(page.getByTestId("sketch-reject-dialog")).toHaveCount(0);
  view = await readView(page);
  expect(view.status, "no conflict, no redundancy").not.toMatch(/over|redundant|conflict/);
  const circle = view.circles[0]!;
  const centre = pointOf(view, circle.center);
  expect(centre.x).toBeCloseTo(-30, 6);
  expect(centre.y).toBeCloseTo(20, 6);
  expect(circle.radius).toBeCloseTo(Math.hypot(30, 20), 6);
  expect(view.dof, "everything is determined").toBe(0);
  await expect(statusOf(page)).toHaveAttribute("data-status", "full");
  expect(app.errors).toEqual([]);
});

// -------------------------------------------------------------------------------------------------------------- Esc and the right mouse button (E101)
// The three copy tools (mirror, rectangular pattern, circular pattern) keep a final set: the right button and Esc take back only what is
// open (a set still being picked by clicks, the centre of the circular pattern, a typed value) and never leave the tool or clear the set;
// only an Esc with nothing open leaves the tool. Neither makes an undo step.

/**
 * The ids the sketch layer is told to draw as selected now (what the session hands to layer.setSelection): the selection plus what the active
 * tool shows as its set, sorted. Read from the session at run time (its tool is a TypeScript-private field).
 */
const highlighted = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const session = (window as unknown as { __halfcube: { session: { selected: readonly string[]; tool: { highlight(): string[] } } } }).__halfcube.session;
    return [...new Set([...session.selected, ...session.tool.highlight()])].sort();
  });

const countField = (page: Page) => page.getByTestId("typed-count");

/** The middle of a line of the sketch, to click on it. */
const middleOf = (v: DriveView, id: string): { x: number; y: number } => {
  const l = v.lines.find((x) => x.id === id)!;
  const a = pointOf(v, l.p1), b = pointOf(v, l.p2);
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
};

/** One circle of 12 mm to copy: its id. */
async function seedOneCircle(page: Page): Promise<string> {
  await command(page, "sketch.circle.add", { center: { x: -60, y: 25 }, diameter: "12 mm" });
  return (await readView(page)).circles[0]!.id;
}

/** One undo takes back the last thing the test built itself, nothing else: a right button or Esc that had made a step would show as "nothing happened". */
async function expectLastSeedUndone(page: Page, built: string): Promise<void> {
  await undo(page);
  await expect.poll(async () => fingerprint(await readSketch(page)), { message: "one undo did not take back the last thing built: a step was made in between" }).not.toBe(built);
}

/** A click on a line of the sketch, at its middle. */
async function clickLine(page: Page, v: DriveView, id: string): Promise<void> {
  const m = middleOf(v, id);
  await click(page, await at(page, m.x, m.y));
}

test("mirror with a preselection: the right button on empty space changes nothing (set, hint, tool stay); a click on a line mirrors", async ({ app }) => {
  const page = await openSketch(app);
  const { sources } = await seedTriangleAndAxis(page);
  const before = await readView(page);
  const built = fingerprint(await readSketch(page));
  await selectIds(page, sources);
  await chooseTool(page, "mirror");
  expect(await hintId(page)).toBe("mirrorLine");
  expect(await highlighted(page)).toEqual([...sources].sort());
  await rightClickUV(page, 10, 60);
  expect(await hintId(page), "the hint still asks for the mirror line").toBe("mirrorLine");
  expect(await highlighted(page), "the set stays highlighted").toEqual([...sources].sort());
  expect((await sessionState(page)).tool).toBe("mirror");
  await expectUnchanged(page, built, "right button on empty space");
  // A click on the line then mirrors.
  await click(page, await at(page, -21, 45));
  await expect.poll(async () => (await readView(page)).lines.filter((l) => !l.construction).length, { timeout: 20_000 }).toBe(before.lines.filter((l) => !l.construction).length + 3);
  expect((await sessionState(page)).tool).toBe("select");
  expect(app.errors).toEqual([]);
});

test("mirror with a preselection: Esc with nothing open leaves the tool", async ({ app }) => {
  const page = await openSketch(app);
  const { sources } = await seedTriangleAndAxis(page);
  const built = fingerprint(await readSketch(page));
  await selectIds(page, sources);
  await chooseTool(page, "mirror");
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await sessionState(page)).tool).toBe("select");
  await expectUnchanged(page, built, "Esc");
  expect(app.errors).toEqual([]);
});

test("mirror with a set collected by clicks: closed by a click on empty space it stays after the right button; not closed, the right button takes it back", async ({ app }) => {
  const page = await openSketch(app);
  // Two plain lines (a polygon would bring a dimension whose label can lie over the middle of a side) and a mirror line to their right.
  await command(page, "sketch.line.add", { start: { x: -80, y: 20 }, end: { x: -50, y: 20 } });
  await command(page, "sketch.line.add", { start: { x: -80, y: 60 }, end: { x: -50, y: 60 } });
  await command(page, "sketch.centerline.add", { start: { x: -20, y: 0 }, end: { x: -22, y: 90 } });
  const view = await readView(page);
  const first = view.lines.find((l) => l.role !== "centerline" && pointOf(view, l.p1).y === 20)!.id;
  const second = view.lines.find((l) => l.role !== "centerline" && pointOf(view, l.p1).y === 60)!.id;
  const built = fingerprint(await readSketch(page));
  await chooseTool(page, "mirror");
  expect(await hintId(page)).toBe("mirrorChoose");
  await clickLine(page, view, first);
  await clickLine(page, view, second);
  await expect.poll(() => highlighted(page)).toEqual([first, second].sort());
  expect(await hintId(page), "the set is not closed yet").toBe("mirrorChoose");
  // A click on empty space closes the set: the hint asks for the mirror line.
  await click(page, await at(page, 10, 60));
  await expect.poll(() => hintId(page)).toBe("mirrorLine");
  await rightClickUV(page, 10, 60);
  expect(await hintId(page), "a closed set stays").toBe("mirrorLine");
  expect(await highlighted(page)).toEqual([first, second].sort());
  expect((await sessionState(page)).tool).toBe("mirror");
  await expectUnchanged(page, built, "right button after the set was closed");
  // Esc with nothing open leaves the tool; a new start collects again, and without the click on empty space the right button takes the set back.
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await sessionState(page)).tool).toBe("select");
  await chooseTool(page, "mirror");
  await clickLine(page, view, first);
  await clickLine(page, view, second);
  await expect.poll(() => highlighted(page)).toEqual([first, second].sort());
  await rightClickUV(page, 10, 60);
  await expect.poll(() => highlighted(page), { message: "the open set is taken back" }).toEqual([]);
  expect(await hintId(page), "the hint asks to choose again").toBe("mirrorChoose");
  expect((await sessionState(page)).tool, "the tool stays").toBe("mirror");
  await expectUnchanged(page, built, "right button on an open set");
  expect(app.errors).toEqual([]);
});

test("circular pattern: Esc closes the typed count, the right button then removes the centre; set and tool stay and a new centre starts at 2 and 360", async ({ app }) => {
  const page = await openSketch(app);
  const circle = await seedOneCircle(page);
  const built = fingerprint(await readSketch(page));
  await selectIds(page, [circle]);
  await chooseTool(page, "patternCirc");
  expect(await hintId(page)).toBe("patternCircCentre");
  await clickAt(page, [-30, 25]);
  await expect.poll(() => hintId(page)).toBe("patternCircValues");
  await hoverAt(page, -25, 30);
  await expect(countField(page)).toBeVisible();
  await page.keyboard.press("5");
  await expect(countField(page)).toBeFocused();
  await expect(countField(page)).toHaveValue("5");
  // Esc closes the typed field: the value is back at 2, the centre is still there.
  await page.keyboard.press("Escape");
  await expect(countField(page)).toHaveValue("2");
  expect(await hintId(page), "the centre is still there").toBe("patternCircValues");
  expect((await sessionState(page)).tool).toBe("patternCirc");
  // The right button takes the centre back: the fields go, the hint asks for the centre, the set and the tool stay.
  await rightClickUV(page, 10, 60);
  await expect.poll(() => hintId(page)).toBe("patternCircCentre");
  await expect(countField(page)).toHaveCount(0);
  expect(await highlighted(page)).toEqual([circle]);
  expect((await sessionState(page)).tool).toBe("patternCirc");
  // A new centre starts again at count 2 and the full turn.
  await clickAt(page, [-30, 25]);
  await expect.poll(() => hintId(page)).toBe("patternCircValues");
  await expect(countField(page)).toBeVisible();
  await expect(countField(page)).toHaveValue("2");
  await expect(page.getByTestId("typed-angle")).toHaveValue(/^360(\D.*)?$/);
  await expectUnchanged(page, built, "the whole sequence");
  expect(app.errors).toEqual([]);
});

test("circular pattern: with a centre and nothing typed the right button takes back only the centre; with nothing open it changes nothing; Esc then leaves the tool", async ({ app }) => {
  const page = await openSketch(app);
  const circle = await seedOneCircle(page);
  await selectIds(page, [circle]);
  await chooseTool(page, "patternCirc");
  await clickAt(page, [-30, 25]);
  await expect.poll(() => hintId(page)).toBe("patternCircValues");
  await rightClickUV(page, 10, 60);
  await expect.poll(() => hintId(page)).toBe("patternCircCentre");
  await rightClickUV(page, 10, 60);
  expect(await hintId(page)).toBe("patternCircCentre");
  expect(await highlighted(page)).toEqual([circle]);
  expect((await sessionState(page)).tool).toBe("patternCirc");
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await sessionState(page)).tool).toBe("select");
  expect(app.errors).toEqual([]);
});

test("rectangular pattern with a preselection: Esc takes back a typed count (back at 2, set stays); the right button without typing changes nothing; a second Esc leaves the tool", async ({ app }) => {
  const page = await openSketch(app);
  const circle = await seedOneCircle(page);
  const built = fingerprint(await readSketch(page));
  await selectIds(page, [circle]);
  await chooseTool(page, "patternRect");
  expect(await hintId(page)).toBe("patternRectValues");
  await hoverAt(page, -20, 26);
  await expect(countField(page)).toBeVisible();
  await expect(countField(page)).toHaveValue("2");
  await page.keyboard.press("5");
  await expect(countField(page)).toBeFocused();
  await expect(countField(page)).toHaveValue("5");
  await page.keyboard.press("Escape");
  await expect(countField(page)).toHaveValue("2");
  expect(await highlighted(page), "the set stays").toEqual([circle]);
  expect((await sessionState(page)).tool).toBe("patternRect");
  expect(await hintId(page)).toBe("patternRectValues");
  // The right button with nothing typed: nothing changes.
  await rightClickUV(page, 10, 60);
  await expect(countField(page)).toHaveValue("2");
  expect(await highlighted(page)).toEqual([circle]);
  expect((await sessionState(page)).tool).toBe("patternRect");
  expect(await hintId(page)).toBe("patternRectValues");
  await expectUnchanged(page, built, "right button without typing");
  // Nothing is open any more: Esc leaves the tool.
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await sessionState(page)).tool).toBe("select");
  expect((await readView(page)).patterns).toHaveLength(0);
  expect(app.errors).toEqual([]);
});

// The right button and Esc are no undo steps: after them one undo takes back the last thing the test built (the sketch is not changed in between).
test("mirror: the right button and Esc make no undo step", async ({ app }) => {
  const page = await openSketch(app);
  const { sources } = await seedTriangleAndAxis(page);
  const built = fingerprint(await readSketch(page));
  await selectIds(page, sources);
  await chooseTool(page, "mirror");
  await rightClickUV(page, 10, 60);
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await sessionState(page)).tool).toBe("select");
  await expectUnchanged(page, built, "mirror");
  await expectLastSeedUndone(page, built);
  expect((await readView(page)).lines.some((l) => l.role === "centerline"), "the one undo took back the mirror line, the last thing built").toBe(false);
  expect(app.errors).toEqual([]);
});

test("circular pattern: the right button and Esc make no undo step", async ({ app }) => {
  const page = await openSketch(app);
  const circle = await seedOneCircle(page);
  const built = fingerprint(await readSketch(page));
  await selectIds(page, [circle]);
  await chooseTool(page, "patternCirc");
  await clickAt(page, [-30, 25]);
  await hoverAt(page, -25, 30);
  await page.keyboard.press("5");
  await page.keyboard.press("Escape");
  await rightClickUV(page, 10, 60);
  await expect.poll(() => hintId(page)).toBe("patternCircCentre");
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await sessionState(page)).tool).toBe("select");
  await expectUnchanged(page, built, "circular pattern");
  await expectLastSeedUndone(page, built);
  expect((await readView(page)).circles, "the one undo took back the circle, the last thing built").toHaveLength(0);
  expect(app.errors).toEqual([]);
});

test("rectangular pattern: the right button and Esc make no undo step", async ({ app }) => {
  const page = await openSketch(app);
  const circle = await seedOneCircle(page);
  const built = fingerprint(await readSketch(page));
  await selectIds(page, [circle]);
  await chooseTool(page, "patternRect");
  await hoverAt(page, -20, 26);
  await page.keyboard.press("5");
  await page.keyboard.press("Escape");
  await rightClickUV(page, 10, 60);
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await sessionState(page)).tool).toBe("select");
  await expectUnchanged(page, built, "rectangular pattern");
  await expectLastSeedUndone(page, built);
  expect((await readView(page)).circles, "the one undo took back the circle, the last thing built").toHaveLength(0);
  expect(app.errors).toEqual([]);
});
