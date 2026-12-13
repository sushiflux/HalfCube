// "Projizieren" in the real program: edges of a box brought into a sketch on an offset plane, the whole outline of a filleted box (arcs appear), a line
// snapped to a projected corner, the projection following a changed parameter, the question that lists the sketch when its source is deleted, and the
// three ways out: "Verknüpfung lösen", "Projektion entfernen" (card and Delete key, one undo step each) and the refusals that are never silent.
// A projected arc is a reference like an own one: a tangent line by the tool, a line end snapped onto it is bound to it, the offset tool takes it as a source.
// Real engine, real mouse and keyboard; commands only to build the scene.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { box, bodyShown, mm, must, openMain, pickAt, snapshot, step, type V3 } from "../support/block4.ts";
import { lookFrom, modelSettled } from "../support/block5.ts";
import { clientNow } from "../support/faces.ts";
import { chooseTool, click, at, readView, selectIds, sessionState, settled, type DriveView } from "../support/sketch-drive.ts";
import { chooseConstraint, ofKind } from "../support/sketch-constraints.ts";
import { chooseModify, clickUV, dimensionsOfKind, hintId, hoverAt, readSketch } from "../support/sketch-modify.ts";
import { buildPartA, openSketchOnTop } from "../support/manual-parts.ts";

const LEVEL = 30;
const HALF = 10;

interface Projected {
  points: { id: string; x: number; y: number; projection?: number; source?: number }[];
  lines: { id: string; p1: string; p2: string; projection?: number; source?: number }[];
  arcs: { id: string; projection?: number; source?: number }[];
}

/** What the open sketch holds as projected geometry (the editor's view). */
const projectedOf = (page: Page): Promise<Projected> =>
  page.evaluate(() => {
    const v = (window as unknown as { __halfcube: { editor: { getView(): { projected?: Projected } } } }).__halfcube.editor.getView();
    return JSON.parse(JSON.stringify(v.projected ?? { points: [], lines: [], arcs: [] })) as Projected;
  });

/** The projected lines, circles and arcs that came from a projection (not the face's own). */
const fromProjection = async (page: Page): Promise<{ lines: number; arcs: number }> => {
  const p = await projectedOf(page);
  return { lines: p.lines.filter((l) => l.projection !== undefined).length, arcs: p.arcs.filter((a) => a.projection !== undefined).length };
};

/** The toolbar's Undo button: it takes back one user action, also inside an open sketch. */
const undo = (page: Page) => page.getByTestId("undo").click();

/** A box of 20 x 20 x 20 on the origin (its width is the parameter W), a plane parallel to XY at z = 30 above it, the camera looking at it. */
async function sceneWithLevel(page: Page, options: { fillet?: boolean } = {}): Promise<{ body: string; feature: string; plane: string; parameter: string }> {
  const parameter = ((await must(page, "parameter.add", { name: "W", value: "20 mm" })).parameter as { id: string }).id;
  const made = await box(page, { w: 20, d: 20, h: 20 }, { width: "W" });
  await bodyShown(page, made.body);
  if (options.fillet) {
    const edges: string[] = [];
    for (const [x, y] of [[-HALF, -HALF], [HALF, -HALF], [HALF, HALF], [-HALF, HALF]] as const) edges.push(await edgeNameAt(page, [x, y, 10]));
    await must(page, "fillet.create", { sets: [{ edges: edges.map((edge) => ({ body: made.body, edge })), radius: mm(4) }] });
    await modelSettled(page);
  }
  const plane = (await must(page, "constructionPlane.create", { kind: "offset", plane: { kind: "originPlane", plane: "xy" }, distance: mm(LEVEL) })).feature as string;
  await modelSettled(page);
  return { ...made, plane, parameter };
}

/** The stored name of the edge at a world point: the program's own pick, then the model's list of edges (the camera is put on the box first). */
async function edgeNameAt(page: Page, p: V3): Promise<string> {
  // The camera stands outside the corner the edge belongs to, so no other part of the box hides it.
  await lookFrom(page, [0, 0, 10], [Math.sign(p[0]) * 0.5, Math.sign(p[1]) * 0.5, 0.4], 90);
  const where = await clientNow(page, p);
  const name = await page.evaluate(({ x, y }) => {
    const hooks = (window as unknown as { __halfcube: { viewport: { pick(x: number, y: number): { ref: { kind: string; bodyId: string; edgeId: number } } | null }; model: { getModelView(): { bodies: { id: string; preview: boolean; edges: { name: string; refName?: string }[] }[] } } } }).__halfcube;
    const picked = hooks.viewport.pick(x, y);
    if (!picked || picked.ref.kind !== "edge") return null;
    const edge = hooks.model.getModelView().bodies.find((b) => b.id === picked.ref.bodyId && !b.preview)?.edges[picked.ref.edgeId];
    return edge ? (edge.refName ?? edge.name) : null;
  }, where);
  expect(name, `the edge at ${JSON.stringify(p)} has a stored name`).not.toBeNull();
  return name as string;
}

/** Opens a sketch on the offset plane (through the command, like a script) and waits until the palette and the view stand still. */
async function sketchOnLevel(page: Page, plane: string): Promise<string> {
  const made = await must(page, "sketch.create", { constructionPlane: plane });
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await settled(page);
  return made.sketch as string;
}

/** Projects the edges at these world points with the real tool: its menu entry, a hover and a click on each. */
async function projectEdges(page: Page, points: V3[]): Promise<void> {
  await chooseTool(page, "project");
  for (const p of points) {
    const where = await clientNow(page, p);
    await page.mouse.move(where.x, where.y, { steps: 5 });
    await expect.poll(async () => (await pickAt(page, where))?.kind, { message: `the pick at ${JSON.stringify(p)}` }).toBe("edge");
    await page.mouse.down();
    await page.mouse.up();
  }
}

test("edges of a box projected onto an offset plane, a line snapped to a projected corner, the projection follows the parameter", async ({ app }) => {
  test.setTimeout(240_000);
  const page = await openMain(app, "en");
  const scene = await sceneWithLevel(page);
  const sketch = await sketchOnLevel(page, scene.plane);
  expect(await fromProjection(page)).toEqual({ lines: 0, arcs: 0 });

  // Two top edges of the box: the front one and the right one (they meet at the corner (10, -10)).
  await projectEdges(page, [[0, -HALF, 20], [HALF, 0, 20]]);
  await expect.poll(() => fromProjection(page)).toEqual({ lines: 2, arcs: 0 });
  const corner = (await projectedOf(page)).points.find((p) => Math.abs(p.x - HALF) < 1e-6 && Math.abs(p.y + HALF) < 1e-6);
  expect(corner, "the shared corner is a projected point").toBeDefined();
  await page.keyboard.press("Escape");

  // A line drawn from the projected corner is tied to it (a coincident constraint on the projected point), not left beside it.
  await chooseTool(page, "line");
  await click(page, await at(page, HALF, -HALF));
  await click(page, await at(page, 0, -15));
  // The line is there once the engine has solved the sketch with it.
  await expect.poll(async () => (await readView(page)).lines.filter((l) => !l.id.startsWith("@")).length).toBe(1);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  const drawn: DriveView = await readView(page);
  expect(drawn.lines.filter((l) => !l.id.startsWith("@"))).toHaveLength(1);
  const tie = drawn.constraints.find((c) => c.kind === "coincident" && c.refs.includes(corner!.id));
  expect(tie, "the line's first point is tied to the projected corner").toBeDefined();

  // The sketch is finished; the box gets wider through its parameter: the projected corner moves, and the line's end moves with it.
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
  await must(page, "parameter.set", { id: scene.parameter, value: "30 mm" });
  await modelSettled(page);
  await must(page, "sketch.edit", { sketch });
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await expect
    .poll(async () => {
      const p = await projectedOf(page);
      return p.points.find((q) => q.id === corner!.id)?.x ?? null;
    })
    .toBeCloseTo(15, 6);
  const moved = await readView(page);
  const own = moved.lines.find((l) => !l.id.startsWith("@"))!;
  const end = moved.points.find((p) => p.id === own.p1)!;
  expect(end.x).toBeCloseTo(15, 6);
  expect(end.y).toBeCloseTo(-HALF, 6);
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
  expect(await step(page, sketch)).toBeDefined();
  expect(app.errors).toEqual([]);
});

test("the whole outline of a filleted box is projected, and the rounded corners come as arcs", async ({ app }) => {
  test.setTimeout(240_000);
  const page = await openMain(app, "en");
  const scene = await sceneWithLevel(page, { fillet: true });
  await sketchOnLevel(page, scene.plane);
  await chooseTool(page, "project");
  await page.getByTestId("tool-option-wholeBody").click();
  const where = await clientNow(page, [0, 0, 20]);
  await page.mouse.move(where.x, where.y, { steps: 5 });
  await page.mouse.down();
  await page.mouse.up();
  // Four straight sides and four quarter circles; nothing else came in with them.
  await expect.poll(() => fromProjection(page)).toEqual({ lines: 4, arcs: 4 });
  await page.keyboard.press("Escape");
  expect(await sourcesOf(page)).toEqual([{ kind: "body", body: scene.body }]);
  expect(app.errors).toEqual([]);
});

/** The projected arc at a rounded corner of the box, with the middle of it: the fillets have a radius of 4 mm around (+-6, +-6), sketch plane xy. */
async function cornerArc(page: Page, corner: readonly [number, number]): Promise<{ id: string; centre: [number, number]; mid: [number, number] }> {
  const projected = await page.evaluate(() => {
    const v = (window as unknown as { __halfcube: { editor: { getView(): { projected?: { points: { id: string; x: number; y: number }[]; arcs: { id: string; center: string }[] } } } } }).__halfcube.editor.getView();
    return JSON.parse(JSON.stringify(v.projected ?? { points: [], arcs: [] })) as { points: { id: string; x: number; y: number }[]; arcs: { id: string; center: string }[] };
  });
  for (const arc of projected.arcs) {
    const c = projected.points.find((p) => p.id === arc.center);
    if (c && Math.abs(c.x - corner[0] * (HALF - 4) / HALF) < 1e-6 && Math.abs(c.y - corner[1] * (HALF - 4) / HALF) < 1e-6) {
      // The middle of the quarter arc points away from the box centre (diagonally).
      const k = Math.SQRT1_2 * 4;
      return { id: arc.id, centre: [c.x, c.y], mid: [c.x + Math.sign(corner[0]) * k, c.y + Math.sign(corner[1]) * k] };
    }
  }
  throw new Error(`no projected arc around the corner ${JSON.stringify(corner)}`);
}

/** A filleted box whose whole outline is projected into a sketch on the offset plane: four lines and four arcs, fixed. */
async function sketchWithRoundedOutline(page: Page): Promise<void> {
  const scene = await sceneWithLevel(page, { fillet: true });
  await sketchOnLevel(page, scene.plane);
  await chooseTool(page, "project");
  await page.getByTestId("tool-option-wholeBody").click();
  const where = await clientNow(page, [0, 0, 20]);
  await page.mouse.move(where.x, where.y, { steps: 5 });
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(() => fromProjection(page)).toEqual({ lines: 4, arcs: 4 });
  await page.keyboard.press("Escape");
}

test("a projected arc is a reference: the tangent tool ties a line to it, a line end snapped onto it lies on it, the offset tool offsets it", async ({ app }) => {
  test.setTimeout(300_000);
  const page = await openMain(app, "en");
  await sketchWithRoundedOutline(page);
  // Three corners, so that the picks of one step never meet the geometry of another: the line end snaps to the arc at (10, -10), the tangent
  // line goes to the one at (10, 10), the offset starts at the one at (-10, 10).
  const arc = await cornerArc(page, [HALF, -HALF]);
  const tangentArc = await cornerArc(page, [HALF, HALF]);
  const offsetArc = await cornerArc(page, [-HALF, HALF]);
  const own = async () => (await readSketch(page)).lines.filter((l) => !l.id.startsWith("@"));

  // A line end drawn onto the middle of the arc (its snap point) is bound to it: a point-on-curve constraint on the projected arc, and the end lies on it.
  await chooseTool(page, "line");
  await click(page, await at(page, 0, -3));
  await click(page, await at(page, arc.mid[0], arc.mid[1]));
  await expect.poll(async () => (await own()).length).toBe(1);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  const snapped = await readSketch(page);
  const drawn = (await own())[0]!;
  const end = snapped.points.find((p) => p.id === drawn.p2)!;
  const onArc = ofKind(snapped, "pointOnCurve").filter((c) => c.refs.includes(arc.id));
  expect(onArc, "the line end is bound to the projected arc").toHaveLength(1);
  expect(onArc[0]!.refs).toContain(drawn.p2);
  expect(Math.hypot(end.x - arc.centre[0], end.y - arc.centre[1])).toBeCloseTo(4, 5);

  // The tangent tool: pick an own line, then the projected arc.
  await must(page, "sketch.line.add", { start: { x: 1, y: 2 }, end: { x: 4, y: 3 } });
  const free = (await own()).find((l) => l.id !== drawn.id)!;
  await chooseConstraint(page, "tangent");
  await clickUV(page, 2.5, 2.5);
  await clickUV(page, tangentArc.mid[0], tangentArc.mid[1]);
  await expect.poll(async () => ofKind(await readSketch(page), "tangent").length).toBe(1);
  const tangent = ofKind(await readSketch(page), "tangent")[0]!;
  expect([...tangent.refs].sort()).toEqual([free.id, tangentArc.id].sort());
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await readSketch(page)).status).not.toBe("error");

  // The offset tool takes the projected arc as the source: an own arc around a point of its own at the centre, one offset dimension holds the pair.
  const before = await readSketch(page);
  await chooseModify(page, "offset");
  await expect.poll(() => hintId(page)).toBe("offsetPick");
  await clickUV(page, offsetArc.mid[0], offsetArc.mid[1]);
  await expect.poll(() => hintId(page)).toBe("offsetDistance");
  // The pointer outside of the corner: the copy goes to the outside, its radius is 4 + 10 mm.
  await hoverAt(page, offsetArc.mid[0] - 3, offsetArc.mid[1] + 3);
  await page.keyboard.press("Enter");
  // The whole outline hangs together (four lines, four arcs): all of it is copied, the clicked arc first.
  await expect.poll(async () => (await readSketch(page)).arcs.length, { timeout: 20_000 }).toBe(before.arcs.length + 4);
  const after = await readSketch(page);
  expect(after.lines.length).toBe(before.lines.length + 4);
  expect(after.status).toBe("solved");
  const gauge = dimensionsOfKind(after, "offset");
  expect(gauge, "one offset dimension for the whole outline").toHaveLength(1);
  expect(gauge[0]!.value.value).toBeCloseTo(10, 6);
  expect(gauge[0]!.refs[0]).toBe(offsetArc.id);
  const copy = after.arcs.find((a) => a.id === gauge[0]!.refs[1])!;
  expect(copy, "the copy of the clicked arc is an arc of the sketch").toBeDefined();
  const ring = after.points.find((p) => p.id === copy.start)!;
  const centre = after.points.find((p) => p.id === copy.center)!;
  expect(centre.x).toBeCloseTo(offsetArc.centre[0], 5);
  expect(centre.y).toBeCloseTo(offsetArc.centre[1], 5);
  expect(Math.hypot(ring.x - centre.x, ring.y - centre.y)).toBeCloseTo(14, 5);
  expect(app.errors).toEqual([]);
});

/** The source list of the open sketch's projections (what the document stores). */
async function sourcesOf(page: Page): Promise<unknown[]> {
  const sketches = (await snapshot(page)).timeline.filter((f) => f.type === "sketch");
  return sketches.flatMap((s) => ((s.projections as { sources: unknown[] }[] | undefined) ?? []).flatMap((p) => p.sources));
}

test("deleting the box a projection comes from asks first and lists the sketch; Escape keeps everything, Delete takes both, one Undo brings both back", async ({ app }) => {
  test.setTimeout(240_000);
  const page = await openMain(app, "en");
  const scene = await sceneWithLevel(page);
  const sketch = await sketchOnLevel(page, scene.plane);
  await projectEdges(page, [[0, -HALF, 20]]);
  await expect.poll(() => fromProjection(page)).toEqual({ lines: 1, arcs: 0 });
  await page.keyboard.press("Escape");
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
  const sketchName = (await step(page, sketch))!.name as string;
  const boxName = (await step(page, scene.feature))!.name as string;

  await page.getByTestId(`timeline-step-${scene.feature}`).click({ button: "right" });
  await page.getByTestId("edit-menu-delete").click();
  const question = page.getByRole("alertdialog");
  await expect(question).toContainText(boxName);
  await expect(page.getByTestId("delete-dependents").locator("li")).toHaveText([sketchName]);
  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);
  expect(await step(page, scene.feature)).toBeDefined();
  expect(await step(page, sketch)).toBeDefined();

  await page.getByTestId(`timeline-step-${scene.feature}`).click({ button: "right" });
  await page.getByTestId("edit-menu-delete").click();
  await question.getByRole("button", { name: "Delete" }).click();
  await expect(question).toHaveCount(0);
  await expect.poll(async () => await step(page, scene.feature)).toBeUndefined();
  expect(await step(page, sketch)).toBeUndefined();
  await undo(page);
  await expect.poll(async () => (await step(page, sketch)) !== undefined && (await step(page, scene.feature)) !== undefined).toBe(true);
  expect(app.errors).toEqual([]);
});

// ---- the ways out of a projection ----------------------------------------------------------------------------------------------------

/** The lines the sketch itself owns (projected ones have ids of the form "@edge:..."). */
const ownLines = async (page: Page) => (await readView(page)).lines.filter((l) => !l.id.startsWith("@"));

/** A sketch on the offset plane with the front edge and the right edge of the box projected and an own line tied to the front edge's left end. */
async function sketchWithTiedLine(page: Page) {
  const scene = await sceneWithLevel(page);
  const sketch = await sketchOnLevel(page, scene.plane);
  await projectEdges(page, [[0, -HALF, 20], [HALF, 0, 20]]);
  await expect.poll(() => fromProjection(page)).toEqual({ lines: 2, arcs: 0 });
  await page.keyboard.press("Escape");
  await chooseTool(page, "line");
  await click(page, await at(page, -HALF, -HALF));
  await click(page, await at(page, -5, -16));
  await expect.poll(async () => (await ownLines(page)).length).toBe(1);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await sessionState(page)).tool).toBe("select");
  const view = await readView(page);
  const tie = view.constraints.find((c) => c.kind === "coincident" && c.refs.some((r) => r.startsWith("@vertex:")));
  expect(tie, "the line is tied to the projected end").toBeDefined();
  const projected = await projectedOf(page);
  // The front edge: the projected line whose ends both lie at y = -10 (the other one belongs to the right edge).
  const front = projected.lines.find((l) => l.projection !== undefined && [l.p1, l.p2].every((id) => Math.abs(projected.points.find((p) => p.id === id)!.y + HALF) < 1e-6) && [l.p1, l.p2].some((id) => Math.abs(projected.points.find((p) => p.id === id)!.x + HALF) < 1e-6))!;
  return { scene, sketch, tie: tie!, front: front.id, line: (await ownLines(page))[0]!.id };
}

/** A click with the select tool on a projected edge; the card for projections must show. */
async function pickProjected(page: Page, id: string): Promise<void> {
  await selectIds(page, [id]);
  await expect(page.getByTestId("sketch-unlink")).toBeVisible();
  await expect(page.getByTestId("sketch-projection-remove")).toBeVisible();
}

test("Break link turns the source into own geometry and Remove projection takes it out with its constraints; each is one undo step", async ({ app }) => {
  test.setTimeout(240_000);
  const page = await openMain(app, "en");
  const s = await sketchWithTiedLine(page);

  // The two cards stand side by side under the hint line, the same height; nothing else on the page moves when they appear.
  await pickProjected(page, s.front);
  const unlinkBox = (await page.getByTestId("sketch-unlink").boundingBox())!;
  const removeBox = (await page.getByTestId("sketch-projection-remove").boundingBox())!;
  expect(Math.abs(unlinkBox.y - removeBox.y)).toBeLessThan(1);
  expect(removeBox.x).toBeGreaterThan(unlinkBox.x + unlinkBox.width);
  expect(removeBox.height).toBe(unlinkBox.height);

  // Break link: the front edge becomes an own, fixed line; the right edge stays projected.
  await page.getByTestId("sketch-unlink-button").click();
  await expect.poll(() => fromProjection(page)).toEqual({ lines: 1, arcs: 0 });
  await expect.poll(async () => (await ownLines(page)).length).toBe(2);
  expect((await sessionState(page)).selection).toEqual([]);
  await undo(page);
  await expect.poll(() => fromProjection(page)).toEqual({ lines: 2, arcs: 0 });
  await expect.poll(async () => (await ownLines(page)).length).toBe(1);

  // Remove projection (the card): the front edge leaves with the tie of the line; the line stays, free. The right edge stays.
  await pickProjected(page, s.front);
  await page.getByTestId("sketch-projection-remove-button").click();
  await expect.poll(() => fromProjection(page)).toEqual({ lines: 1, arcs: 0 });
  expect((await readView(page)).constraints.map((c) => c.id)).not.toContain(s.tie.id);
  expect(await ownLines(page)).toHaveLength(1);
  expect(await sourcesOf(page)).toHaveLength(1);
  await expect(page.getByTestId("sketch-reject-dialog")).toHaveCount(0);
  // One Undo brings the projection and the tie back together.
  await undo(page);
  await expect.poll(() => fromProjection(page)).toEqual({ lines: 2, arcs: 0 });
  expect((await readView(page)).constraints.map((c) => c.id)).toContain(s.tie.id);
  expect(await sourcesOf(page)).toHaveLength(2);
  expect(app.errors).toEqual([]);
});

test("Delete on projected geometry removes its projection; together with the sketch's own line it is ONE undo step", async ({ app }) => {
  test.setTimeout(240_000);
  const page = await openMain(app, "en");
  const s = await sketchWithTiedLine(page);

  // Only the projected edge: the projection goes (nothing is skipped silently any more).
  await selectIds(page, [s.front]);
  await page.keyboard.press("Delete");
  await expect.poll(() => fromProjection(page)).toEqual({ lines: 1, arcs: 0 });
  await undo(page);
  await expect.poll(() => fromProjection(page)).toEqual({ lines: 2, arcs: 0 });

  // The own line and the projected edge together: both go, and one Undo brings both back.
  await selectIds(page, [s.line, s.front]);
  await page.keyboard.press("Delete");
  await expect.poll(() => fromProjection(page)).toEqual({ lines: 1, arcs: 0 });
  await expect.poll(async () => (await ownLines(page)).length).toBe(0);
  await expect(page.getByTestId("sketch-reject-dialog")).toHaveCount(0);
  await undo(page);
  await expect.poll(() => fromProjection(page)).toEqual({ lines: 2, arcs: 0 });
  await expect.poll(async () => (await ownLines(page)).length).toBe(1);
  expect((await readView(page)).constraints.map((c) => c.id)).toContain(s.tie.id);
  expect(app.errors).toEqual([]);
});

test("refusal: the edge of the face the sketch lies on cannot be removed; our own dialog says why and nothing changes", async ({ app }) => {
  test.setTimeout(240_000);
  const page = await openMain(app, "en");
  await buildPartA(page);
  await openSketchOnTop(page);
  const face = (await projectedOf(page)).lines[0]!;
  expect(face.projection, "an edge of the face itself has no projection").toBeUndefined();

  // Delete on the face's own edge: the edge stays, no card offers a removal for it, and the dialog names the reason.
  await selectIds(page, [face.id]);
  await expect(page.getByTestId("sketch-unlink")).toHaveCount(0);
  await expect(page.getByTestId("sketch-projection-remove")).toHaveCount(0);
  await page.keyboard.press("Delete");
  const dialog = page.getByTestId("sketch-reject-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("data-code", "HC-SKETCH-INVALID");
  await expect(dialog).toContainText("Only geometry a projection brought into the sketch can be removed this way");
  await page.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);
  expect((await projectedOf(page)).lines.map((l) => l.id)).toContain(face.id);
  expect(app.errors).toEqual([]);
});

test("refusal: a projection with a dimension that a formula uses stays; the dialog names the formula and nothing changes", async ({ app }) => {
  test.setTimeout(240_000);
  const page = await openMain(app, "en");
  const s = await sketchWithTiedLine(page);
  // The right edge's far end (10, 10) and the free end of the own line carry a distance dimension, and a parameter is calculated from it.
  const projected = await projectedOf(page);
  const right = projected.lines.find((l) => l.projection !== undefined && l.id !== s.front)!;
  const far = [right.p1, right.p2].map((id) => projected.points.find((p) => p.id === id)!).find((p) => Math.abs(p.y - HALF) < 1e-6)!;
  const own = (await readView(page)).lines.find((l) => l.id === s.line)!;
  const free = (await readView(page)).constraints.find((c) => c.id === s.tie.id)!.refs.find((r) => !r.startsWith("@"))!;
  const freeEnd = own.p1 === free ? own.p2 : own.p1;
  await must(page, "sketch.dimension.add", { kind: "distance", refs: [far.id, freeEnd], value: null });
  const dimension = (await readView(page)).dimensions[0]!;
  await must(page, "parameter.add", { name: "Twice", value: "d0 * 2" });

  await selectIds(page, [right.id]);
  await page.getByTestId("sketch-projection-remove-button").click();
  const dialog = page.getByTestId("sketch-reject-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("data-code", "HC-SKETCH-INVALID");
  await expect(dialog).toContainText("Twice");
  await page.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);
  // Nothing changed: both projections and the dimension are still there.
  expect(await fromProjection(page)).toEqual({ lines: 2, arcs: 0 });
  expect((await readView(page)).dimensions.map((d) => d.id)).toEqual([dimension.id]);
  expect(await sourcesOf(page)).toHaveLength(2);
  expect(app.errors).toEqual([]);
});
