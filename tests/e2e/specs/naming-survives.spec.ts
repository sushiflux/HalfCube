// Names survive a changed history, through the real window and the real engine (plan block 5, 5.2; roadmap 3.2; the engine's own rules are in
// engine/tests/unit/features/fillet_naming_test.cpp, chamfer_naming_test.cpp, hole_naming_test.cpp and engine/tests/unit/naming_regression_test.cpp).
//
// The fillet case: a box is extruded from a sketch and two of its top edges are rounded. Then:
//   1. a sketch dimension before the fillet changes (60 -> 80 mm): the fillet stays on the same two edges, its faces keep their names, and the
//      volume follows the formula;
//   2. a groove is inserted before the fillet (it cuts the front edge in two pieces): the fillet takes both pieces, one face per piece, and the
//      volume follows the formula (a fillet that took only one piece would be 10 mm3 off);
//   3. a box joined flush against the wall before the fillet makes the rounded edge of that wall vanish into the joined top face: the fillet
//      step is red and says the reference is lost; no other edge is taken in its place (the body is the box with the join, no fillet).
// The chamfer case runs the same three changes on the top front edge (the join covers the whole box, so that edge is gone). The hole case: a hole from
// a circle on the top face, and a step that cuts deeper from the floor of the hole; the width of the first sketch changes, a pocket is cut from below before
// the hole, and the hole, its place (the sketch point) and its faces stay.
// The steps are put in front of the rounded or chamfered edge the way a user does it: the rollback marker goes before the step, the new steps are made,
// the marker goes back to the end. All volumes come from the engine's body (not from pixels). German and English; runs in the Electron program.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { bodies, FRONT_RIGHT, lookFrom, modelSettled } from "../support/block5.ts";
import { bodyShown, mm, must, openMain, shown, snapshot, step, type V3 } from "../support/block4.ts";
import { clientNow } from "../support/faces.ts";
import { readView } from "../support/sketch-drive.ts";
import type { Lang } from "../support/paths.ts";

const LANGS = ["en", "de"] as const satisfies readonly Lang[];

// The part: 60 x 40 x 10 mm, both top edges rounded with r = 3 mm. A = the area a quarter-round fillet takes off the corner profile; O = the volume
// where the two fillets (they meet at the corner above the vertical edge, which stays sharp) both take material, counted once.
const R = 3;
const A = R * R * (1 - Math.PI / 4);
const O = R * R * R * (5 / 3 - Math.PI / 2);
const HEIGHT = 10;
const DEPTH = 40;
const GROOVE = { from: 20, to: 30, bottom: 6 };
const grooveVolume = (GROOVE.to - GROOVE.from) * DEPTH * (HEIGHT - GROOVE.bottom);

/** The volume of the box of this width with both edges rounded: the front edge (as long as the box is wide) and the side edge (as long as it is deep). */
const rounded = (width: number): number => width * DEPTH * HEIGHT - A * (width + DEPTH) + O;

// What the program says of the red step: the label of its timeline step, the field of its dialog and the hint of its dialog.
const WORDS: Record<Lang, { failed: string; said: string; dialogLost: string; hint: string }> = {
  en: { failed: "Fillet1: failed.", said: "no longer exists at this point of the timeline because an earlier step removed it", dialogLost: "Reference lost", hint: "A chosen edge no longer exists on the body at this point of the timeline. Choose the edges again." },
  de: { failed: "Abrunden1: fehlgeschlagen.", said: "gibt es an dieser Stelle der Zeitleiste nicht mehr, weil ein früherer Schritt sie entfernt hat", dialogLost: "Bezug verloren", hint: "Eine gewählte Kante gibt es am Körper an dieser Stelle der Zeitleiste nicht mehr. Wähle die Kanten neu." },
};

/** The name the program stores for the edge under a world point (what the Fillet dialog would hold for a click there). */
async function edgeNameAt(page: Page, p: V3): Promise<string> {
  const at = await clientNow(page, p);
  const name = await page.evaluate(({ x, y }) => {
    const hooks = (window as unknown as { __halfcube: { viewport: { pick(x: number, y: number): { ref: { kind: string; bodyId: string; edgeId: number } } | null }; model: { getModelView(): { bodies: { id: string; preview: boolean; edges: { name: string; refName?: string }[] }[] } } } }).__halfcube;
    const picked = hooks.viewport.pick(x, y);
    if (!picked || picked.ref.kind !== "edge") return null;
    const edge = hooks.model.getModelView().bodies.find((b) => b.id === picked.ref.bodyId && !b.preview)?.edges[picked.ref.edgeId];
    return edge ? (edge.refName ?? edge.name) : null;
  }, at);
  expect(name, `the edge under ${JSON.stringify(p)} has a stored name`).not.toBeNull();
  return name as string;
}

/** The committed volume of a body, once the model has settled on `expected` (the engine answers asynchronously). */
async function expectVolume(page: Page, body: string, expected: number, what: string): Promise<void> {
  await expect.poll(async () => (await bodies(page)).find((b) => b.id === body)?.volume ?? -1, { message: what, timeout: 30_000 }).toBeCloseTo(expected, 3);
}

/** The persistent names of the faces of a committed body, sorted. */
async function faceNamesOf(page: Page, body: string): Promise<string[]> {
  const b = (await shown(page)).find((x) => x.id === body && !x.preview);
  if (!b) throw new Error(`no committed body ${body}`);
  return [...b.faces].sort();
}

/** The edges the fillet step stores (the stored references, not what they resolve to). */
async function storedEdges(page: Page, fillet: string): Promise<string[]> {
  const f = (await step(page, fillet)) as unknown as { sets: { edges: { body: string; edge: string }[] }[] };
  return f.sets.flatMap((s) => s.edges.map((e) => e.edge));
}

/** The sketch 60 x 40 on the top plane, its corner fixed at the origin, both lengths driven by dimensions; returns the id of the width dimension. */
async function sketchBox(page: Page): Promise<{ sketch: string; widthDimension: string }> {
  await must(page, "sketch.create", { plane: "xy" });
  await must(page, "sketch.rectangle.add", { corner1: { x: 0, y: 0 }, corner2: { x: 60, y: 40 } });
  const view = await readView(page);
  const at = (x: number, y: number) => view.points.find((p) => Math.abs(p.x - x) < 1e-6 && Math.abs(p.y - y) < 1e-6)!.id;
  const between = (a: string, b: string) => view.lines.find((l) => (l.p1 === a && l.p2 === b) || (l.p1 === b && l.p2 === a))!.id;
  const origin = at(0, 0);
  await must(page, "sketch.constraint.add", { kind: "fix", refs: [origin] });
  await must(page, "sketch.dimension.add", { kind: "distance", refs: [between(origin, at(60, 0))], value: "60 mm" });
  await must(page, "sketch.dimension.add", { kind: "distance", refs: [between(origin, at(0, 40))], value: "40 mm" });
  const done = await readView(page);
  expect(done.dof, "the sketch is fully constrained").toBe(0);
  const width = done.dimensions.find((d) => d.value.value === 60)!;
  const finished = await must(page, "sketch.finish", {});
  return { sketch: finished.sketch as string, widthDimension: width.id };
}

/** The sketch dimension `dimension` of the finished sketch set to `value` mm, through the open sketch the way a user edits it. */
async function setDimension(page: Page, sketch: string, dimension: string, value: number): Promise<void> {
  await must(page, "sketch.edit", { sketch });
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await must(page, "sketch.dimension.set", { dimension, value: `${value} mm` });
  await must(page, "sketch.finish", {});
  await expect(page.getByTestId("sketch-palette")).toHaveCount(0, { timeout: 30_000 });
}

for (const lang of LANGS) {
  test(`a fillet keeps its edges when a dimension, a groove and a flush join come before it (${lang})`, async ({ app }) => {
    test.setTimeout(240_000);
    const page = await openMain(app, lang);

    // The box from a sketch, in view.
    const { sketch, widthDimension } = await sketchBox(page);
    const made = await must(page, "extrude.create", { sketch, distance: mm(HEIGHT) });
    const body = made.body as string;
    await bodyShown(page, body);
    await lookFrom(page, [30, 20, 5], FRONT_RIGHT, 170);
    await expectVolume(page, body, 60 * DEPTH * HEIGHT, "the extruded box");

    // Two edges rounded: the front edge on the top and the edge of the right wall on the top.
    const front = await edgeNameAt(page, [30, 0, HEIGHT]);
    const side = await edgeNameAt(page, [60, 20, HEIGHT]);
    expect(front).not.toBe(side);
    const rounding = await must(page, "fillet.create", { sets: [{ edges: [{ body, edge: front }, { body, edge: side }], radius: mm(R) }] });
    const fillet = rounding.feature as string;
    await modelSettled(page);
    await expectVolume(page, body, rounded(60), "the box with both edges rounded");
    const faces60 = await faceNamesOf(page, body);
    expect(faces60).toContain(`${fillet}:fillet:${front}`);
    expect(faces60).toContain(`${fillet}:fillet:${side}`);
    const stored = await storedEdges(page, fillet);
    expect(stored).toEqual([front, side]);

    // 1. The width before the fillet changes: the same edges, the same face names, the volume by the formula.
    await setDimension(page, sketch, widthDimension, 80);
    await modelSettled(page);
    await expectVolume(page, body, rounded(80), "the wider box with the same two edges rounded");
    expect(await faceNamesOf(page, body), "no face was renamed or lost").toEqual(faces60);
    expect(await storedEdges(page, fillet), "the fillet still names the same edges").toEqual(stored);
    await expect(page.getByTestId(`timeline-step-${fillet}`)).not.toHaveAttribute("data-state", "error");

    // 2. A groove inserted before the fillet cuts the front edge in two pieces: both are rounded, each has its own face.
    await must(page, "timeline.rollTo", { before: fillet });
    await expectVolume(page, body, 80 * DEPTH * HEIGHT, "the box without the fillet (the marker is before it)");
    const grooveSketch = await must(page, "sketch.create", { plane: "xz" });
    await must(page, "sketch.rectangle.add", { corner1: { x: GROOVE.from, y: GROOVE.bottom }, corner2: { x: GROOVE.to, y: HEIGHT } });
    await must(page, "sketch.finish", {});
    const groove = await must(page, "extrude.create", { sketch: grooveSketch.sketch, extent: "symmetric", distance: mm(200), operation: "cut", target: body });
    await expectVolume(page, body, 80 * DEPTH * HEIGHT - grooveVolume, "the box with the groove, still without the fillet");
    await must(page, "timeline.rollTo", {});
    await modelSettled(page);
    const ids = (await snapshot(page)).timeline.map((f) => f.id as string);
    expect(ids.indexOf(groove.feature as string), "the groove was made in front of the fillet").toBeLessThan(ids.indexOf(fillet));
    // Both pieces of the front edge are rounded (a fillet of one piece only would leave A * 20 or A * 50 more material).
    await expectVolume(page, body, 80 * DEPTH * HEIGHT - grooveVolume - A * (80 - (GROOVE.to - GROOVE.from) + DEPTH) + O, "the grooved box with both pieces of the front edge rounded");
    const grooved = await faceNamesOf(page, body);
    expect(grooved).toContain(`${fillet}:fillet:${front}#1`);
    expect(grooved).toContain(`${fillet}:fillet:${front}#2`);
    expect(grooved).not.toContain(`${fillet}:fillet:${front}`);
    expect(grooved).toContain(`${fillet}:fillet:${side}`);
    expect(await storedEdges(page, fillet), "the fillet still names the same edges").toEqual(stored);
    await expect(page.getByTestId(`timeline-step-${fillet}`)).not.toHaveAttribute("data-state", "error");

    // 3. A box joined flush against the right wall before the fillet: the wall's top edge is gone inside the joined top face.
    await must(page, "timeline.rollTo", { before: fillet });
    await modelSettled(page);
    await must(page, "box.create", { plane: "xy", width: mm(20), depth: mm(DEPTH), height: mm(HEIGHT), centerX: 90, centerY: 20, operation: "join", targets: [body] });
    await must(page, "timeline.rollTo", {});
    const row = page.getByTestId(`timeline-step-${fillet}`);
    await expect(row).toHaveAttribute("data-state", "error", { timeout: 30_000 });
    await expect(row).toHaveAttribute("aria-label", new RegExp(`^${WORDS[lang].failed}`));
    expect(await row.getAttribute("aria-label")).toContain(WORDS[lang].said);
    // The body is the grooved box with the joined block and no fillet: no other edge was taken in the place of the lost one.
    await expectVolume(page, body, 100 * DEPTH * HEIGHT - grooveVolume, "the body without a fillet: nothing was rounded in the place of the lost edge");
    await row.dblclick();
    await expect(page.getByTestId("fillet-dialog")).toBeVisible({ timeout: 15_000 });
    const field = page.locator("[data-testid^='fillet-edges-'][data-lost]").first();
    await expect(field).toBeVisible({ timeout: 20_000 });
    await expect(field).toContainText(WORDS[lang].dialogLost);
    await expect(page.getByTestId("fillet-hint")).toHaveText(WORDS[lang].hint);
    await page.getByTestId("fillet-cancel").click();
    expect(await storedEdges(page, fillet), "looking at the step changed nothing").toEqual(stored);
    expect(app.errors).toEqual([]);
  });
}

// ------------------------------------------------------------------------------------------------ the chamfer

// The same part with the top front edge chamfered by CHAMFER mm on both faces. The edge ends on the two side faces, so the cut-off is a prism of
// CHAMFER^2 / 2 times the length of the edge, with no corner overlap.
const CHAMFER = 3;
const chamfered = (width: number, edgeLength = width): number => width * DEPTH * HEIGHT - ((CHAMFER * CHAMFER) / 2) * edgeLength;

const CHAMFER_WORDS: Record<Lang, { failed: string }> = {
  en: { failed: "Chamfer1: failed." },
  de: { failed: "Fase1: fehlgeschlagen." },
};

for (const lang of LANGS) {
  test(`a chamfer keeps its edge when a dimension, a groove and a covering block come before it (${lang})`, async ({ app }) => {
    test.setTimeout(240_000);
    const page = await openMain(app, lang);

    const { sketch, widthDimension } = await sketchBox(page);
    const made = await must(page, "extrude.create", { sketch, distance: mm(HEIGHT) });
    const body = made.body as string;
    await bodyShown(page, body);
    await lookFrom(page, [30, 20, 5], FRONT_RIGHT, 170);
    await expectVolume(page, body, 60 * DEPTH * HEIGHT, "the extruded box");

    // The top front edge chamfered.
    const front = await edgeNameAt(page, [30, 0, HEIGHT]);
    const cut = await must(page, "chamfer.create", { sets: [{ edges: [{ body, edge: front }], distance: mm(CHAMFER) }] });
    const chamfer = cut.feature as string;
    await modelSettled(page);
    await expectVolume(page, body, chamfered(60), "the box with its top front edge chamfered");
    const faces60 = await faceNamesOf(page, body);
    expect(faces60).toContain(`${chamfer}:chamfer:${front}`);
    const stored = await storedEdges(page, chamfer);
    expect(stored).toEqual([front]);

    // 1. The width before the chamfer changes: the same edge, the same face names, the volume by the formula.
    await setDimension(page, sketch, widthDimension, 80);
    await modelSettled(page);
    await expectVolume(page, body, chamfered(80), "the wider box with the same edge chamfered");
    expect(await faceNamesOf(page, body), "no face was renamed or lost").toEqual(faces60);
    expect(await storedEdges(page, chamfer), "the chamfer still names the same edge").toEqual(stored);
    await expect(page.getByTestId(`timeline-step-${chamfer}`)).not.toHaveAttribute("data-state", "error");

    // 2. A groove inserted before the chamfer cuts the front edge in two pieces: both are chamfered, each has its own face.
    await must(page, "timeline.rollTo", { before: chamfer });
    await expectVolume(page, body, 80 * DEPTH * HEIGHT, "the box without the chamfer (the marker is before it)");
    const grooveSketch = await must(page, "sketch.create", { plane: "xz" });
    await must(page, "sketch.rectangle.add", { corner1: { x: GROOVE.from, y: GROOVE.bottom }, corner2: { x: GROOVE.to, y: HEIGHT } });
    await must(page, "sketch.finish", {});
    const groove = await must(page, "extrude.create", { sketch: grooveSketch.sketch, extent: "symmetric", distance: mm(200), operation: "cut", target: body });
    await expectVolume(page, body, 80 * DEPTH * HEIGHT - grooveVolume, "the box with the groove, still without the chamfer");
    await must(page, "timeline.rollTo", {});
    await modelSettled(page);
    const ids = (await snapshot(page)).timeline.map((f) => f.id as string);
    expect(ids.indexOf(groove.feature as string), "the groove was made in front of the chamfer").toBeLessThan(ids.indexOf(chamfer));
    // Both pieces of the front edge are chamfered (a chamfer of one piece only would leave material of 10 or 70 mm of the edge).
    await expectVolume(page, body, 80 * DEPTH * HEIGHT - grooveVolume - ((CHAMFER * CHAMFER) / 2) * (80 - (GROOVE.to - GROOVE.from)), "the grooved box with both pieces of the front edge chamfered");
    const grooved = await faceNamesOf(page, body);
    expect(grooved).toContain(`${chamfer}:chamfer:${front}#1`);
    expect(grooved).toContain(`${chamfer}:chamfer:${front}#2`);
    expect(grooved).not.toContain(`${chamfer}:chamfer:${front}`);
    expect(await storedEdges(page, chamfer), "the chamfer still names the same edge").toEqual(stored);
    await expect(page.getByTestId(`timeline-step-${chamfer}`)).not.toHaveAttribute("data-state", "error");

    // 3. A block over the whole box, higher than it, before the chamfer: the top front edge is inside the block and gone.
    await must(page, "timeline.rollTo", { before: chamfer });
    await modelSettled(page);
    await must(page, "box.create", { plane: "xy", width: mm(200), depth: mm(100), height: mm(HEIGHT + 5), centerX: 40, centerY: 20, operation: "join", targets: [body] });
    await must(page, "timeline.rollTo", {});
    const row = page.getByTestId(`timeline-step-${chamfer}`);
    await expect(row).toHaveAttribute("data-state", "error", { timeout: 30_000 });
    await expect(row).toHaveAttribute("aria-label", new RegExp(`^${CHAMFER_WORDS[lang].failed}`));
    expect(await row.getAttribute("aria-label")).toContain(WORDS[lang].said);
    // The body is the block alone, with no chamfer: no other edge was taken in the place of the lost one.
    await expectVolume(page, body, 200 * 100 * (HEIGHT + 5), "the body without a chamfer: nothing was cut off in the place of the lost edge");
    await row.dblclick();
    await expect(page.getByTestId("chamfer-dialog")).toBeVisible({ timeout: 15_000 });
    const field = page.locator("[data-testid^='chamfer-edges-'][data-lost]").first();
    await expect(field).toBeVisible({ timeout: 20_000 });
    await expect(field).toContainText(WORDS[lang].dialogLost);
    await expect(page.getByTestId("chamfer-hint")).toHaveText(WORDS[lang].hint);
    await page.getByTestId("chamfer-cancel").click();
    expect(await storedEdges(page, chamfer), "looking at the step changed nothing").toEqual(stored);
    expect(app.errors).toEqual([]);
  });
}

// ------------------------------------------------------------------------------------------------ the hole

const HOLE = { diameter: 6, depth: 4, deeper: 2, at: { x: 30, y: 20 } };
const holeVolume = (depth: number): number => Math.PI * (HOLE.diameter / 2) ** 2 * depth;

for (const lang of LANGS) {
  test(`a hole and the cut from its floor keep their place and faces when a dimension and a pocket come before them (${lang})`, async ({ app }) => {
    test.setTimeout(240_000);
    const page = await openMain(app, lang);

    const { sketch, widthDimension } = await sketchBox(page);
    const made = await must(page, "extrude.create", { sketch, distance: mm(HEIGHT) });
    const body = made.body as string;
    const extrusion = made.feature as string;
    await bodyShown(page, body);
    await lookFrom(page, [30, 20, 5], FRONT_RIGHT, 170);
    await expectVolume(page, body, 60 * DEPTH * HEIGHT, "the extruded box");

    // A circle on the top face (its centre is the place of the hole) and a blind hole from it.
    await must(page, "sketch.create", { face: { body, face: `${extrusion}:end` } });
    const circle = await must(page, "sketch.circle.add", { center: HOLE.at, diameter: mm(HOLE.diameter) });
    const centre = (circle.added as Record<string, string[]>).points![0]!;
    const onFace = await must(page, "sketch.finish", {});
    const drilled = await must(page, "hole.create", { points: [{ sketch: onFace.sketch as string, point: centre }], body, diameter: mm(HOLE.diameter), depth: mm(HOLE.depth) });
    const hole = drilled.feature as string;
    await modelSettled(page);
    await expectVolume(page, body, 60 * DEPTH * HEIGHT - holeVolume(HOLE.depth), "the box with the blind hole");
    const floor = `${hole}:hole:${centre}:bottom`;
    const wall = `${hole}:hole:${centre}:wall`;
    const faces0 = await faceNamesOf(page, body);
    expect(faces0).toContain(floor);
    expect(faces0).toContain(wall);

    // A step on the floor of the hole: cut deeper from it.
    const deeper = await must(page, "extrude.create", { face: { body, face: floor }, distance: mm(-HOLE.deeper), operation: "cut" });
    await modelSettled(page);
    await expectVolume(page, body, 60 * DEPTH * HEIGHT - holeVolume(HOLE.depth + HOLE.deeper), "the hole cut deeper from its floor");
    const faces60 = await faceNamesOf(page, body);
    const place = async () => ((await step(page, hole)) as unknown as { placement: unknown }).placement;
    const placed = await place();

    // 1. The width before the hole changes: the same place, the same faces, the same two steps without a problem.
    await setDimension(page, sketch, widthDimension, 80);
    await modelSettled(page);
    await expectVolume(page, body, 80 * DEPTH * HEIGHT - holeVolume(HOLE.depth + HOLE.deeper), "the wider box with the same hole");
    expect(await faceNamesOf(page, body), "no face was renamed or lost").toEqual(faces60);
    expect(await place(), "the hole still names the same sketch point").toEqual(placed);
    for (const id of [hole, deeper.feature as string]) await expect(page.getByTestId(`timeline-step-${id}`)).not.toHaveAttribute("data-state", "error");

    // 2. A pocket cut from the underside, inserted before the sketch of the hole: it leaves the top face whole (a groove across the top would cut the
    // face the sketch stands on in two pieces, and a face with pieces is no sketch plane), so the sketch and the hole keep their face and place.
    const pocket = { from: { x: 50, y: 10 }, to: { x: 60, y: 30 }, height: 4 };
    await must(page, "timeline.rollTo", { before: (await snapshot(page)).timeline.find((f) => f.type === "sketch" && f.id !== sketch)!.id as string });
    await expectVolume(page, body, 80 * DEPTH * HEIGHT, "the box without the hole (the marker is before its sketch)");
    const pocketSketch = await must(page, "sketch.create", { plane: "xy" });
    await must(page, "sketch.rectangle.add", { corner1: pocket.from, corner2: pocket.to });
    await must(page, "sketch.finish", {});
    await must(page, "extrude.create", { sketch: pocketSketch.sketch, distance: mm(pocket.height), operation: "cut", target: body });
    await must(page, "timeline.rollTo", {});
    await modelSettled(page);
    const pocketVolume = (pocket.to.x - pocket.from.x) * (pocket.to.y - pocket.from.y) * pocket.height;
    await expectVolume(page, body, 80 * DEPTH * HEIGHT - pocketVolume - holeVolume(HOLE.depth + HOLE.deeper), "the box with the pocket and the hole still in it");
    expect(await faceNamesOf(page, body), "every face of the hole and of the box is still there under its name").toEqual(expect.arrayContaining(faces60));
    expect(await place(), "the hole still names the same sketch point").toEqual(placed);
    for (const id of [hole, deeper.feature as string]) await expect(page.getByTestId(`timeline-step-${id}`)).not.toHaveAttribute("data-state", "error");
    expect(app.errors).toEqual([]);
  });
}
