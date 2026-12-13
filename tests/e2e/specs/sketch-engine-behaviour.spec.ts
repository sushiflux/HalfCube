// what the engine now does that the first round of the suite did not cover: Horizontal and Vertical on one line are a
// contradiction and never collapse the line, pulling a line end onto its other end is rejected without moving anything, an arc and a spline that meet at
// both ends (a "D") take a tangent without a false contradiction and the symbol stands at the joint the engine holds, three curves that meet at one corner
// through an intermediate point take a tangent or a curvature between two of them, and an offset of a chain with tangential transitions is solved.
// With the real mouse where the user decides, with commands where only the engine's answer matters. Runs in the Electron program (native engine).
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { addShape, at, command, openSketch } from "../support/sketch-drive.ts";
import { chooseConstraint, constraintsOf, joint, lengthOf, ofKind, pickCurve, refusalText, symbol, type Lang } from "../support/sketch-constraints.ts";
import { chooseModify, clickUV, closeRefusal, dimensionsOfKind, fingerprint, hintId, hoverAt, fieldAlert, place, readSketch, refusalDialog, undoRestores } from "../support/sketch-modify.ts";

const LANGS: readonly Lang[] = ["en", "de"];

const words = {
  en: { contradicts: "Contradicts:", already: "Already determined by:", horizontal: "Horizontal", vertical: "Vertical", title: "Constraint not applied", line: "Line 1" },
  de: { contradicts: "Widerspricht:", already: "Schon festgelegt durch:", horizontal: "Horizontal", vertical: "Vertikal", title: "Abhängigkeit nicht übernommen", line: "Linie 1" },
} as const;

type Answer = { ok: boolean; error?: { code?: string; message?: string; details?: { explained?: string[]; redundant?: string[] } } };
const ask = (page: Page, id: string, params: unknown): Promise<Answer> =>
  page.evaluate(
    ([c, p]) => (window as unknown as { __halfcube: { model: { commands: { run(c: string, p: unknown): Promise<Answer> } } } }).__halfcube.model.commands.run(c, p),
    [id, params] as const,
  );

/** What the dialog names after a label, the entries separated by "; ". */
function listAfter(text: string, label: string): string[] {
  const row = text.split("\n").find((l) => l.startsWith(label));
  if (!row) throw new Error(`the dialog has no line "${label}": ${text}`);
  return row.slice(label.length).split(";").map((e) => e.trim()).filter((e) => e !== "");
}

// ---------------------------------------------------------------------------------------------------------------- Horizontal and Vertical on one line

/** A free slanted line, made Horizontal with the mouse: the line, how long it is, its degrees of freedom and its state as a fingerprint. */
async function horizontalLine(page: Page): Promise<{ id: string; length: number; dof: number; before: string }> {
  await command(page, "sketch.line.add", { start: { x: -250, y: -40 }, end: { x: -160, y: -10 } });
  const l = (await readSketch(page)).lines[0]!;
  await chooseConstraint(page, "horizontal");
  await pickCurve(page, l.id);
  const held = await expect.poll(async () => ofKind(await readSketch(page), "horizontal").length).toBe(1).then(() => readSketch(page));
  expect(lengthOf(held, l.id)).toBeGreaterThan(50);
  return { id: l.id, length: lengthOf(held, l.id), dof: held.dof, before: fingerprint(held) };
}

for (const lang of LANGS) {
  test(`Horizontal, then Vertical on the same line with the mouse: refused in the dialog, nothing is kept, the line keeps its length, its place and its degrees of freedom (${lang})`, async ({ app }) => {
    const w = words[lang];
    const page = await openSketch(app, `lang=${lang}`);
    const line = await horizontalLine(page);
    await chooseConstraint(page, "vertical");
    await pickCurve(page, line.id);
    const text = await refusalText(page);
    expect(text).toContain(w.title);
    expect(text).not.toMatch(/\b[lkpcr]\d+\b/);
    expect(fingerprint(await readSketch(page))).toBe(line.before);
    await closeRefusal(page, lang);
    const after = await readSketch(page);
    expect(fingerprint(after)).toBe(line.before);
    expect(lengthOf(after, line.id)).toBeCloseTo(line.length, 6);
    expect(after.dof).toBe(line.dof);
    expect(after.status).toBe("solved");
    expect(ofKind(after, "vertical")).toHaveLength(0);
    expect(constraintsOf(after).every((c) => c.state !== "conflicting")).toBe(true);
    expect(app.errors).toEqual([]);
  });

  // Engine finding of this run: the engine's own tests answer "conflicting" here and name the other constraint, but through the program the dialog says only
  // "cannot be solved" (HC-SKETCH-UNSOLVABLE) and names no constraint. This test states what the engine's tests promise.
  test(`Horizontal, then Vertical on the same line: the dialog says they contradict (HC-SKETCH-CONFLICTING) and names the Horizontal (${lang})`, async ({ app }) => {
    const w = words[lang];
    const page = await openSketch(app, `lang=${lang}`);
    const line = await horizontalLine(page);
    await chooseConstraint(page, "vertical");
    await pickCurve(page, line.id);
    const text = await refusalText(page);
    expect(text).toContain("HC-SKETCH-CONFLICTING");
    // The entry is the Horizontal of the line, in the words of the sketch: "Contradicts: Horizontal: Line 1".
    expect(listAfter(text, w.contradicts)).toEqual([`${w.horizontal}: ${w.line}`]);
    expect(app.errors).toEqual([]);
  });
}

/** A free slanted line made Vertical through a command: the line, its constraint, its length and its fingerprint. */
async function verticalLine(page: Page): Promise<{ id: string; vertical: string; length: number; before: string }> {
  await command(page, "sketch.line.add", { start: { x: -250, y: -40 }, end: { x: -160, y: -10 } });
  const l = (await readSketch(page)).lines[0]!;
  await command(page, "sketch.constraint.add", { kind: "vertical", refs: [l.id] });
  const held = await readSketch(page);
  return { id: l.id, vertical: ofKind(held, "vertical")[0]!.id, length: lengthOf(held, l.id), before: fingerprint(held) };
}

test("Vertical, then Horizontal on the same line through a script: refused, nothing is kept, the line keeps its length and its place", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  const line = await verticalLine(page);
  const answer = await ask(page, "sketch.constraint.add", { kind: "horizontal", refs: [line.id] });
  expect(answer.ok).toBe(false);
  expect(answer.error?.code).toBe("refused");
  const after = await readSketch(page);
  expect(fingerprint(after)).toBe(line.before);
  expect(lengthOf(after, line.id)).toBeCloseTo(line.length, 6);
  expect(ofKind(after, "horizontal")).toHaveLength(0);
  expect(after.status).toBe("solved");
  expect(app.errors).toEqual([]);
});

// Engine finding of this run, as above: a script is told which constraint takes part (details.explained) for a contradiction of angles, but not for this one.
test("Vertical, then Horizontal on the same line through a script: the answer names the Vertical in details.explained and in its message", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  const line = await verticalLine(page);
  const answer = await ask(page, "sketch.constraint.add", { kind: "horizontal", refs: [line.id] });
  expect(answer.ok).toBe(false);
  expect(answer.error?.details?.explained).toEqual([line.vertical]);
  expect(answer.error?.message).toContain(line.vertical);
  expect(app.errors).toEqual([]);
});

// ---------------------------------------------------------------------------------------------------------------- pulling an end onto the other end

type Drag = { moveTo(x: number, y: number): void; end(): Promise<{ ok: boolean }>; cancel(): void };
type DragHooks = { __halfcube: { editor: { beginDrag(ids: string[]): Drag } }; __drag?: Drag };

/** Starts a drag of a point with the program's own drag handle (the pointer of the mouse never lands on a place exactly, a script does). */
const beginDrag = (page: Page, id: string): Promise<void> =>
  page.evaluate((p) => {
    const w = window as unknown as DragHooks;
    w.__drag = w.__halfcube.editor.beginDrag([p]);
  }, id);
const dragTo = (page: Page, x: number, y: number): Promise<void> => page.evaluate(([a, b]) => (window as unknown as DragHooks).__drag!.moveTo(a, b), [x, y] as const);
const endDrag = (page: Page): Promise<{ ok: boolean }> => page.evaluate(() => (window as unknown as DragHooks).__drag!.end());

async function slantedLine(page: Page): Promise<{ id: string; p1: [number, number]; p2: string; length: number }> {
  await command(page, "sketch.line.add", { start: { x: -250, y: -40 }, end: { x: -150, y: 20 } });
  const s = await readSketch(page);
  const l = s.lines[0]!;
  return { id: l.id, p1: place(s, l.p1), p2: l.p2, length: lengthOf(s, l.id) };
}

// The drag guard keeps a pulled end at least MIN_DRAGGED_LENGTH_MM from the other end of its line (app/src/model/drag-guard.ts) instead of refusing the step.
const MIN_LENGTH = 0.01;

test("pulling the end of a line exactly onto its other end: the end stops at the minimum length in the old direction, no dialog opens, the release makes one step", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  const line = await slantedLine(page);
  const before = fingerprint(await readSketch(page));
  await beginDrag(page, line.p2);
  await dragTo(page, line.p1[0], line.p1[1]);
  // The line is short but never gone while the pointer rests on the other end.
  await expect.poll(async () => lengthOf(await readSketch(page), line.id)).toBeCloseTo(MIN_LENGTH, 6);
  const held = await readSketch(page);
  expect(held.status).toBe("solved");
  const out = await endDrag(page);
  expect(out.ok).toBe(true);
  await expect(refusalDialog(page)).toHaveCount(0);
  const after = await readSketch(page);
  expect(lengthOf(after, line.id)).toBeCloseTo(MIN_LENGTH, 6);
  expect(after.status).toBe("solved");
  // The end keeps the direction the line had.
  const [x1, y1] = line.p1;
  const [x2, y2] = place(after, line.p2);
  const dirX = (x2 - x1) / MIN_LENGTH;
  const dirY = (y2 - y1) / MIN_LENGTH;
  expect(dirX).toBeCloseTo((-150 + 250) / line.length, 3);
  expect(dirY).toBeCloseTo((20 + 40) / line.length, 3);
  await undoRestores(page, before);
  expect(app.errors).toEqual([]);
});

test("pulling the end halfway, then exactly onto the other end: the end goes on to the minimum length, the line never collapses, one undo takes the whole pull back", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  const line = await slantedLine(page);
  const first = await readSketch(page);
  const before = fingerprint(first);
  const from = place(first, line.p2);
  await beginDrag(page, line.p2);
  const half: [number, number] = [(from[0] + line.p1[0]) / 2, (from[1] + line.p1[1]) / 2];
  await dragTo(page, half[0], half[1]);
  await expect.poll(async () => lengthOf(await readSketch(page), line.id)).toBeCloseTo(line.length / 2, 3);
  await dragTo(page, line.p1[0], line.p1[1]);
  await expect.poll(async () => lengthOf(await readSketch(page), line.id)).toBeCloseTo(MIN_LENGTH, 6);
  expect((await endDrag(page)).ok).toBe(true);
  await expect(refusalDialog(page)).toHaveCount(0);
  const after = await readSketch(page);
  expect(lengthOf(after, line.id)).toBeCloseTo(MIN_LENGTH, 6);
  expect(after.status).toBe("solved");
  await undoRestores(page, before);
  expect(app.errors).toEqual([]);
});

test("pulling the end with the mouse to within a pixel of the other end: the line gets short but is never gone, no dialog opens", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  const line = await slantedLine(page);
  const s = await readSketch(page);
  const grab = await at(page, place(s, line.p2)[0], place(s, line.p2)[1]);
  const target = await at(page, line.p1[0], line.p1[1], 2, 2);
  await page.mouse.move(grab.x, grab.y, { steps: 3 });
  await page.mouse.down();
  await page.mouse.move((grab.x + target.x) / 2, (grab.y + target.y) / 2, { steps: 6 });
  await page.mouse.move(target.x, target.y, { steps: 6 });
  const held = await readSketch(page);
  expect(held.status).toBe("solved");
  expect(lengthOf(held, line.id)).toBeGreaterThan(0.05);
  await page.mouse.up();
  await expect(refusalDialog(page)).toHaveCount(0);
  const after = await readSketch(page);
  expect(after.status).toBe("solved");
  expect(lengthOf(after, line.id)).toBeGreaterThan(0.05);
  expect(app.errors).toEqual([]);
});

// ---------------------------------------------------------------------------------------------------------------- a D: an arc and a spline that meet at both ends

/** A half circle (centre (-200, 0), from the bottom to the top on the right side) and a cubic spline that runs from its top end to its bottom end on the left. */
async function dShape(page: Page): Promise<{ arc: string; spline: string; top: string; bottom: string }> {
  await command(page, "sketch.arc.add", { center: { x: -200, y: 0 }, start: { x: -200, y: -50 }, end: { x: -200, y: 50 } });
  const arc = (await readSketch(page)).arcs[0]!;
  await command(page, "sketch.spline.add", {
    kind: "control",
    degree: 3,
    points: [{ snap: arc.end }, { x: -250, y: 80 }, { x: -250, y: -80 }, { snap: arc.start }],
  });
  const s = await readSketch(page);
  return { arc: arc.id, spline: s.splines[0]!.id, top: arc.end, bottom: arc.start };
}

/** The distance of the centre of a symbol to a sketch place, in pixels. */
async function symbolDistance(page: Page, id: string, uv: [number, number]): Promise<number> {
  const box = (await symbol(page, id).boundingBox())!;
  const p = await at(page, uv[0], uv[1]);
  return Math.hypot(box.x + box.width / 2 - p.x, box.y + box.height / 2 - p.y);
}

test("an arc and a spline that meet at both ends: Tangent is accepted without a contradiction, one joint is tangent, and the symbol stands at that joint, not at the other corner", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  const { arc, spline, top, bottom } = await dShape(page);
  const drawn = await readSketch(page);
  expect(place(drawn, top)).not.toEqual(place(drawn, bottom));
  // As drawn neither joint is tangent: the spline leaves each end at an angle of about 30 degrees.
  expect(joint(drawn, arc, spline, place(drawn, top)).angle).toBeGreaterThan(10);
  expect(joint(drawn, arc, spline, place(drawn, bottom)).angle).toBeGreaterThan(10);
  await chooseConstraint(page, "tangent");
  await pickCurve(page, arc);
  await pickCurve(page, spline);
  const s = await expect.poll(async () => ofKind(await readSketch(page), "tangent").length).toBe(1).then(() => readSketch(page));
  const tangent = ofKind(s, "tangent")[0]!;
  expect(tangent.state).toBe("ok");
  expect(s.status).toBe("solved");
  expect(constraintsOf(s).every((c) => c.state !== "conflicting" && c.state !== "redundant")).toBe(true);
  await expect(page.getByTestId("constraint-corner")).toHaveCount(0);
  await expect(refusalDialog(page)).toHaveCount(0);
  // The engine holds one joint tangent (measured on the two curves) and leaves the other bent.
  const atTop = joint(s, arc, spline, place(s, top)).angle;
  const atBottom = joint(s, arc, spline, place(s, bottom)).angle;
  const heldAtTop = atTop < 0.01;
  const heldAtBottom = atBottom < 0.01;
  expect(heldAtTop !== heldAtBottom, `exactly one joint is tangent (top ${atTop.toFixed(3)}, bottom ${atBottom.toFixed(3)} degrees)`).toBe(true);
  const heldPoint = heldAtTop ? place(s, top) : place(s, bottom);
  const otherPoint = heldAtTop ? place(s, bottom) : place(s, top);
  // The symbol is drawn at the held joint: much nearer to it than to the other corner.
  await expect(symbol(page, tangent.id)).toBeVisible();
  const near1 = await symbolDistance(page, tangent.id, heldPoint);
  const far = await symbolDistance(page, tangent.id, otherPoint);
  expect(near1, `symbol to the held joint ${near1.toFixed(1)} px, to the other corner ${far.toFixed(1)} px`).toBeLessThan(far / 2);
  if (await symbol(page, tangent.id, true).count()) {
    const second = (await symbol(page, tangent.id, true).boundingBox())!;
    const p = await at(page, heldPoint[0], heldPoint[1]);
    expect(Math.hypot(second.x + second.width / 2 - p.x, second.y + second.height / 2 - p.y)).toBeLessThan(far / 2);
  }
  expect(app.errors).toEqual([]);
});

// ---------------------------------------------------------------------------------------------------------------- three curves at one corner through an intermediate point

/**
 * A line, an arc and a spline that meet at (-200, 0): the line and the arc share their end point, the spline has a point of its own at the same place that
 * a Coincident joins to it, so the spline reaches the other two only through that intermediate point.
 */
async function threeAtOneCorner(page: Page): Promise<{ line: string; arc: string; spline: string; corner: [number, number] }> {
  await command(page, "sketch.line.add", { start: { x: -300, y: 0 }, end: { x: -200, y: 0 } });
  const line = (await readSketch(page)).lines[0]!;
  await command(page, "sketch.arc.add", { center: { x: -200, y: 40 }, start: { snap: line.p2 }, end: { x: -160, y: 40 } });
  await command(page, "sketch.spline.add", { kind: "control", degree: 3, points: [{ x: -200, y: 0 }, { x: -180, y: -40 }, { x: -140, y: -50 }, { x: -100, y: -10 }] });
  const s = await readSketch(page);
  const spline = s.splines[0]!;
  const own = spline.poles[0]!;
  expect(own, "the spline starts at a point of its own").not.toBe(line.p2);
  await command(page, "sketch.constraint.add", { kind: "coincident", refs: [line.p2, own] });
  const joined = await readSketch(page);
  return { line: line.id, arc: s.arcs[0]!.id, spline: spline.id, corner: place(joined, line.p2) };
}

test("three curves at one corner, the spline through a point of its own that a Coincident joins: Tangent between the line and the spline is accepted and measured tangent", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  const { line, spline, corner } = await threeAtOneCorner(page);
  const drawn = await readSketch(page);
  expect(joint(drawn, line, spline, corner).angle).toBeGreaterThan(10);
  await chooseConstraint(page, "tangent");
  await pickCurve(page, line);
  await pickCurve(page, spline);
  await expect(refusalDialog(page)).toHaveCount(0);
  const s = await expect.poll(async () => ofKind(await readSketch(page), "tangent").length).toBe(1).then(() => readSketch(page));
  expect(ofKind(s, "tangent")[0]!.state).toBe("ok");
  expect(s.status).toBe("solved");
  expect(joint(s, line, spline, place(s, drawn.lines[0]!.p2)).angle).toBeLessThan(0.01);
  expect(app.errors).toEqual([]);
});

test("the same corner: Curvature between the arc and the spline is accepted, the two have the same tangent and curvature there, measured on the curves", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  const { arc, spline, corner } = await threeAtOneCorner(page);
  const drawn = await readSketch(page);
  expect(joint(drawn, arc, spline, corner).kappaDiff).toBeGreaterThan(0.001);
  await chooseConstraint(page, "curvature");
  await pickCurve(page, arc);
  await pickCurve(page, spline);
  await expect(refusalDialog(page)).toHaveCount(0);
  const s = await expect.poll(async () => ofKind(await readSketch(page), "curvature").length).toBe(1).then(() => readSketch(page));
  expect(ofKind(s, "curvature")[0]!.state).toBe("ok");
  expect(s.status).toBe("solved");
  const j = joint(s, arc, spline, place(s, drawn.lines[0]!.p2));
  expect(j.angle).toBeLessThan(0.01);
  expect(j.kappaDiff).toBeLessThan(1e-4);
  expect(j.kappaA).toBeGreaterThan(0.005);
  expect(app.errors).toEqual([]);
});

// ---------------------------------------------------------------------------------------------------------------- offset of a chain with tangential transitions

test("offset: an open chain of a line, a tangent arc and a tangent line: the copy is solved, nothing is redundant or in conflict, one dimension holds it, ONE undo step", async ({ app }) => {
  const page = await openSketch(app, "lang=en");
  await command(page, "sketch.line.add", { start: { x: -90, y: 20 }, end: { x: -60, y: 20 } });
  const l1 = (await readSketch(page)).lines[0]!;
  await addShape(page, "arc", { center: { x: -60, y: 40 }, start: { snap: l1.p2 }, end: { x: -40, y: 40 }, tangentTo: l1.id });
  const arc = (await readSketch(page)).arcs[0]!;
  await command(page, "sketch.line.add", { start: { snap: arc.end }, end: { x: -40, y: 70 } });
  const l2 = (await readSketch(page)).lines.find((l) => l.id !== l1.id)!;
  await command(page, "sketch.constraint.add", { kind: "tangent", refs: [arc.id, l2.id] });
  const first = await readSketch(page);
  expect(first.lines).toHaveLength(2);
  expect(ofKind(first, "tangent"), "both transitions are tangent").toHaveLength(2);
  const before = fingerprint(first);
  const dofBefore = first.dof;

  await chooseModify(page, "offset");
  await clickUV(page, -75, 20);
  await expect.poll(() => hintId(page)).toBe("offsetDistance");
  await hoverAt(page, -35, 15);
  await page.keyboard.type("5");
  await expect(fieldAlert(page)).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readSketch(page)).arcs.length, { timeout: 20_000 }).toBe(2);
  const after = await readSketch(page);
  expect(after.status).toBe("solved");
  expect(after.lines).toHaveLength(4);
  // The copy is placed by the offset dimension alone: the sketch has no more freedom than before, and nothing the engine solved is redundant or in conflict.
  expect(after.dof).toBe(dofBefore);
  expect(constraintsOf(after).filter((c) => c.state === "conflicting" || c.state === "redundant" || c.state === "partiallyRedundant")).toEqual([]);
  expect(dimensionsOfKind(after, "offset")).toHaveLength(1);
  expect(dimensionsOfKind(after, "offset")[0]!.value.value).toBeCloseTo(5, 6);
  // The transitions of the copy are tangent too: every tangent of the copy measures 0 degrees.
  const copy = after.arcs.find((a) => a.id !== arc.id)!;
  const copyLines = after.lines.filter((l) => !first.lines.some((o) => o.id === l.id));
  expect(copyLines).toHaveLength(2);
  for (const cl of copyLines) {
    const shared = [cl.p1, cl.p2].find((p) => p === copy.start || p === copy.end)!;
    expect(shared, `the copied line ${cl.id} ends on the copied arc`).toBeDefined();
    expect(joint(after, copy.id, cl.id, place(after, shared)).angle, `the copied arc runs on into the copied line ${cl.id}`).toBeLessThan(0.01);
  }
  await undoRestores(page, before);
  expect(app.errors).toEqual([]);
});
