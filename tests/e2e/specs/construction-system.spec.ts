// The user coordinate system and the regressions of the construction review, against the real engine in the suite's Electron program.
//   system   made in its dialog from three clicks (origin, X, second axis), its frame; a tilted one from three corners; how it shows at rest, under the
//            pointer, selected and as a whole; its planes appear only on demand (under the pointer, while a plane is asked for) and are never in the way
//            otherwise; a sketch on each of its planes; the eye of the whole (the parts have none); rename; delete with what depends on it; Undo and Redo.
//   regress  a chosen crossing stays when the rim is notched; a circular pattern about a tilted cylinder never turns the other way through a whole turn
//            of the plane; the top and a side of a box with a rounded vertical edge thickened to the volume worked out by hand; a coil started on a plane
//            of a coordinate system stands on it.
// The twelve other tools are in construction-more.spec.ts. Every test builds the scene of tests/e2e/support/construction-more.ts through the program's own
// commands and drives dialogs with the mouse where a user would.
import type { Locator, Page } from "@playwright/test";
import { expect, fileMenu, saveAs, test } from "../support/files.ts";
import { box, mm, must, openFromMenu, openMain, snapshot } from "../support/block4.ts";
import { clientNow } from "../support/faces.ts";
import { bodies, lookFrom, modelSettled, stepIds } from "../support/block5.ts";
import {
  buildScene,
  clickThe,
  confirm,
  confirmSystem,
  CYL,
  cylinderRim,
  cross,
  csDialog,
  csField,
  datumOf,
  dist,
  dot,
  edgeOf,
  expectAt,
  foundAt,
  frameOf,
  frameScene,
  makeSystem,
  norm,
  rimOf,
  startSystem,
  startTool,
  unit,
  boxEdge,
  type Scene,
  type V3,
} from "../support/construction-more.ts";

const timelineStep = (page: Page, id: string): Locator => page.getByTestId(`timeline-step-${id}`);
const treeRow = (page: Page, id: string): Locator => page.getByTestId(`tree-row-${id}`);
const disc = (page: Page, system: string, axis: "x" | "y" | "z"): Locator => page.getByTestId(`ucs-${system}-disc-${axis}`);
const tag = (page: Page, system: string): Locator => page.getByTestId(`ucs-${system}-tag`);

/** The origin of the scene's system (the centre of the cylinder's top rim). */
const ORIGIN: V3 = [CYL.x, CYL.y, CYL.h];
const at = (d: V3, o: V3 = ORIGIN): V3 => [o[0] + d[0], o[1] + d[1], o[2] + d[2]];

/** The pointer on a world point, and then away from the view (nothing is hovered). */
async function pointerOn(page: Page, p: V3): Promise<void> {
  const a = await clientNow(page, p);
  await page.mouse.move(a.x, a.y, { steps: 4 });
}
const pointerAway = (page: Page): Promise<void> => page.mouse.move(2, 2);

/** What the view's pick finds at a world point of the scene, as the step of a construction part ("f5:xz") or null. */
async function partAt(page: Page, p: V3): Promise<string | null> {
  const found = await foundAt(page, await clientNow(page, p));
  return found?.kind === "construction" ? (found.step ?? null) : null;
}

/** Waits until the three discs of a system have these states. */
async function expectDiscs(page: Page, system: string, states: [string, string, string]): Promise<void> {
  for (const [i, axis] of (["x", "y", "z"] as const).entries()) await expect(disc(page, system, axis), `disc ${axis}`).toHaveAttribute("data-state", states[i]!);
}

async function openConstructionFolder(page: Page): Promise<void> {
  const folder = treeRow(page, "folder:construction");
  await expect(folder).toBeVisible();
  if ((await folder.getAttribute("aria-expanded")) === "false") await folder.click();
  await expect(folder).toHaveAttribute("aria-expanded", "true");
}

/** The three corners of the box that make a tilted system: origin at the bottom front left, X to the top front right, Y towards the top back left. */
function tiltedSystem(s: Scene) {
  const corner = (name: string) => ({ kind: "bodyVertex", vertex: { body: s.box.body, vertex: `${s.box.feature}:vertex:${name}` } });
  return { kind: "threePoints", origin: corner("bottom-front-left"), xPoint: corner("top-front-right"), planePoint: corner("top-back-left") };
}
/** Its frame worked out from the box's lengths (x -20..20, y 20..60, z 0..20): X along (40, 0, 20), Y perpendicular to it towards (0, 40, 20), Z = X x Y. */
function tiltedFrame() {
  const x = unit([40, 0, 20]);
  const toPlane: V3 = [0, 40, 20];
  const along = dot(toPlane, x);
  const y = unit([toPlane[0] - along * x[0], toPlane[1] - along * x[1], toPlane[2] - along * x[2]]);
  return { origin: [-20, 20, 0] as V3, x, y, z: cross(x, y) };
}

// ---- making it --------------------------------------------------------------------------------------------------------------

test("a coordinate system from three clicks: origin at the rim's centre, X along an edge, Y along another; the frame, the tag, the tree, the timeline, Undo and Redo", async ({ app }) => {
  test.setTimeout(120_000);
  const page = await openMain(app, "en");
  const scene = await buildScene(page);
  await startSystem(page);
  await frameScene(page);
  // OK waits for all three references.
  await expect(page.getByTestId("coordinate-system-ok")).toBeDisabled();
  await clickThe(page, rimOf(scene), cylinderRim());
  await expect(csField(page, "origin")).toHaveAttribute("data-chosen", "true");
  await expect(page.getByTestId("coordinate-system-ok")).toBeDisabled();
  await clickThe(page, edgeOf(scene, "top-front"), boxEdge.topFront());
  await clickThe(page, edgeOf(scene, "top-left"), boxEdge.topLeft());
  for (const key of ["origin", "xAxis", "secondAxis"]) await expect(csField(page, key), key).toHaveAttribute("data-chosen", "true");
  const id = await confirmSystem(page);

  // The frame: origin at the centre of the rim, the axes the box's edges give (the direction of an edge is the engine's choice, so either way round).
  const frame = await frameOf(page, id);
  expectAt(frame.origin, ORIGIN, "the origin");
  expect(Math.abs(dot(frame.x, [1, 0, 0]))).toBeCloseTo(1, 9);
  expect(Math.abs(dot(frame.y, [0, 1, 0]))).toBeCloseTo(1, 9);
  expectAt(cross(frame.x, frame.y), frame.z, "Z = X x Y: right-handed", 1e-9);

  // The timeline and the tree show it, and the view names it at its origin.
  await expect(timelineStep(page, id)).toHaveAttribute("data-state", "ok");
  await openConstructionFolder(page);
  await expect(treeRow(page, `datum:${id}`)).toBeVisible();
  await expect(tag(page, id)).toHaveText("Coordinate system 1");
  await expectDiscs(page, id, ["rest", "rest", "rest"]);
  for (const axis of ["x", "y", "z"] as const) await expect(disc(page, id, axis)).toHaveText(axis.toUpperCase());

  // One Undo takes it away with its marks, one Redo brings it back the same.
  await page.getByTestId("undo").click();
  await expect(timelineStep(page, id)).toHaveCount(0);
  await expect(page.getByTestId(`ucs-${id}`)).toHaveCount(0);
  await page.getByTestId("redo").click();
  await expect(timelineStep(page, id)).toBeVisible();
  expectAt((await frameOf(page, id)).origin, ORIGIN, "the origin after Redo", 1e-9);
  await expect(tag(page, id)).toBeVisible();
  expect(app.errors).toEqual([]);
});

test("Cancel and Esc leave no system behind, and the dialog's second axis can be Z", async ({ app }) => {
  test.setTimeout(120_000);
  const page = await openMain(app, "en");
  const scene = await buildScene(page);
  const before = await stepIds(page);
  await startSystem(page);
  await frameScene(page);
  await clickThe(page, rimOf(scene), cylinderRim());
  await page.getByTestId("coordinate-system-cancel").click();
  await expect(csDialog(page)).toHaveCount(0);
  expect(await stepIds(page)).toEqual(before);
  await startSystem(page);
  await page.keyboard.press("Escape");
  await expect(csDialog(page)).toHaveCount(0);
  expect(await stepIds(page)).toEqual(before);

  // The second axis as Z: the edge going up gives Z, Y follows by the right-hand rule.
  await startSystem(page);
  await frameScene(page);
  await page.getByTestId("coordinate-system-second-z").click();
  await clickThe(page, rimOf(scene), cylinderRim());
  await clickThe(page, edgeOf(scene, "top-front"), boxEdge.topFront());
  await clickThe(page, edgeOf(scene, "front-right"), boxEdge.frontRight());
  const id = await confirmSystem(page);
  const frame = await frameOf(page, id);
  expect(Math.abs(dot(frame.z, [0, 0, 1]))).toBeCloseTo(1, 9);
  expect(Math.abs(dot(frame.x, [1, 0, 0]))).toBeCloseTo(1, 9);
  expectAt(cross(frame.x, frame.y), frame.z, "right-handed", 1e-9);
  expect(app.errors).toEqual([]);
});

test("a tilted system from three corners of the box, and a sketch on each of its planes lies where the schema says", async ({ app }) => {
  test.setTimeout(180_000);
  const page = await openMain(app, "en");
  const scene = await buildScene(page, { sketch: false });
  const made = await must(page, "coordinateSystem.create", tiltedSystem(scene));
  const id = made.feature as string;
  const want = tiltedFrame();
  const frame = await frameOf(page, id);
  expectAt(frame.origin, want.origin, "the origin", 1e-6);
  expectAt(frame.x, want.x, "X", 1e-9);
  expectAt(frame.y, want.y, "Y", 1e-9);
  expectAt(frame.z, want.z, "Z", 1e-9);
  expect(dot(frame.x, frame.y), "X and Y are perpendicular").toBeCloseTo(0, 9);
  expect(norm(frame.z)).toBeCloseTo(1, 9);

  // A sketch on a plane takes the coordinate system's origin and axes: xy: u X, v Y; xz: u X, v Z (normal -Y); yz: u Y, v Z (normal X).
  const planes = {
    xy: { u: want.x, v: want.y },
    xz: { u: want.x, v: want.z },
    yz: { u: want.y, v: want.z },
  } as const;
  for (const part of ["xy", "xz", "yz"] as const) {
    const sketch = await must(page, "sketch.create", { coordinateSystemPlane: { step: id, part } });
    await must(page, "sketch.line.add", { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } });
    const done = await must(page, "sketch.finish", {});
    const sketchId = (done.sketch ?? sketch.sketch) as string;
    await expect(timelineStep(page, sketchId)).toHaveAttribute("data-state", "ok", { timeout: 30_000 });
    const f = await frameOf(page, sketchId);
    expectAt(f.origin, want.origin, `${part}: the sketch's origin is the system's origin`, 1e-6);
    expectAt(f.x, planes[part].u, `${part}: u`, 1e-9);
    expectAt(f.y, planes[part].v, `${part}: v`, 1e-9);
    expectAt(cross(f.x, f.y), f.z, `${part}: right-handed`, 1e-9);
  }
  expect(app.errors).toEqual([]);
});

// ---- how it shows --------------------------------------------------------------------------------------------------------------

test("at rest, under the pointer and selected: the discs and the tag say which part, the planes come only on demand and are never picked otherwise", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await openMain(app, "en");
  const scene = await buildScene(page, { sketch: false });
  const id = await makeSystem(page, scene);
  await frameScene(page);
  await pointerAway(page);

  // At rest: three quiet discs, the name, and the planes are neither drawn nor picked (a click through them reaches whatever lies behind).
  await expectDiscs(page, id, ["rest", "rest", "rest"]);
  await expect(tag(page, id)).toHaveText("Coordinate system 1");
  const planeSpots = { xz: at([14, 0, 14]), yz: at([0, 14, 14]) };
  for (const [name, p] of Object.entries(planeSpots)) expect(await partAt(page, p), `${name} at rest`).not.toBe(`${id}:${name}`);

  // Under the pointer: the disc of the axis takes the hover colour, the tag names the part, and the planes appear and can be picked.
  await pointerOn(page, at([20, 0, 0]));
  await expectDiscs(page, id, ["hover", "rest", "rest"]);
  await expect(tag(page, id)).toHaveText("Coordinate system 1 · X axis");
  await expect.poll(() => partAt(page, planeSpots.xz), { message: "the plane xz is picked while the pointer is on the system" }).toBe(`${id}:xz`);
  await expect.poll(() => partAt(page, planeSpots.yz)).toBe(`${id}:yz`);

  // Away again: the planes go, the tag has its plain name.
  await pointerAway(page);
  await expectDiscs(page, id, ["rest", "rest", "rest"]);
  await expect(tag(page, id)).toHaveText("Coordinate system 1");
  await expect.poll(() => partAt(page, planeSpots.xz)).not.toBe(`${id}:xz`);

  // A click selects the part: its disc takes the selection colour and stays so with the pointer away; the planes are gone again.
  await pointerOn(page, at([0, 20, 0]));
  await page.mouse.down();
  await page.mouse.up();
  await pointerAway(page);
  await expectDiscs(page, id, ["rest", "selected", "rest"]);
  await expect(tag(page, id)).toHaveText("Coordinate system 1 · Y axis");
  await expect.poll(() => partAt(page, planeSpots.xz)).not.toBe(`${id}:xz`);

  // The whole system selected (by the view's own selection, as a dialog does it): all discs, the name alone, the planes shown and picked without the pointer.
  await page.evaluate((step) => {
    (window as unknown as { __halfcube: { viewport: { setSelection(refs: unknown[]): void } } }).__halfcube.viewport.setSelection([{ kind: "construction", stepId: step }]);
  }, id);
  await pointerAway(page);
  await expectDiscs(page, id, ["selected", "selected", "selected"]);
  await expect(tag(page, id)).toHaveText("Coordinate system 1");
  await expect.poll(() => partAt(page, planeSpots.xz)).toBe(`${id}:xz`);
  await expect.poll(() => partAt(page, planeSpots.yz)).toBe(`${id}:yz`);

  // The plane xy from above: shown under the pointer like the others.
  await page.evaluate(() => (window as unknown as { __halfcube: { viewport: { setSelection(refs: unknown[]): void } } }).__halfcube.viewport.setSelection([]));
  await lookFrom(page, ORIGIN, [0.02, -0.3, 1], 130);
  await pointerOn(page, at([20, 0, 0]));
  await expect.poll(() => partAt(page, at([14, 14, 0]))).toBe(`${id}:xy`);
  expect(app.errors).toEqual([]);
});

test("the planes of the system are asked for while a sketch plane is chosen, and a click on one starts the sketch on it", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await openMain(app, "en");
  const scene = await buildScene(page, { sketch: false });
  const id = await makeSystem(page, scene);
  await frameScene(page);
  await pointerAway(page);
  const spot = at([14, 0, 14]);
  expect(await partAt(page, spot), "at rest the plane is not there").not.toBe(`${id}:xz`);

  await page.getByTestId("tool-sketch").click();
  await pointerAway(page);
  await expect.poll(() => partAt(page, spot), { message: "while a plane is asked for the planes of the system are shown and picked" }).toBe(`${id}:xz`);
  const a = await clientNow(page, spot);
  await page.mouse.move(a.x, a.y, { steps: 4 });
  await page.mouse.down();
  await page.mouse.up();
  await expect(page.getByTestId("finish-sketch")).toBeVisible();
  const sketch = (await snapshot(page)).timeline.find((f) => f.type === "sketch")!;
  expect(sketch.plane).toMatchObject({ kind: "coordinateSystem", step: id, part: "xz" });
  await must(page, "sketch.line.add", { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } });
  await page.getByTestId("finish-sketch").click();
  await expect(timelineStep(page, sketch.id as string)).toHaveAttribute("data-state", "ok", { timeout: 30_000 });
  // The sketch's origin is the system's origin, its u is X and its v is Z.
  const f = await frameOf(page, sketch.id as string);
  expectAt(f.origin, ORIGIN, "the sketch's origin", 1e-6);
  expect(Math.abs(dot(f.x, [1, 0, 0]))).toBeCloseTo(1, 9);
  expect(Math.abs(dot(f.y, [0, 0, 1]))).toBeCloseTo(1, 9);
  expect(app.errors).toEqual([]);
});

// ---- eyes, name, delete ----------------------------------------------------------------------------------------------------------

test("the eye belongs to the whole system: it hides the discs, the tag and the planes together; the parts have no eye of their own", async ({ app }) => {
  test.setTimeout(120_000);
  const page = await openMain(app, "en");
  const scene = await buildScene(page, { sketch: false });
  const id = await makeSystem(page, scene);
  await openConstructionFolder(page);
  const eye = page.getByTestId(`tree-eye-datum:${id}`);
  await expect(eye).toBeVisible();
  await expect(page.getByTestId(`ucs-${id}`)).toHaveCount(1);

  // The parts of the system are rows under it, without an eye.
  await treeRow(page, `datum:${id}`).getByRole("button").first().click();
  for (const part of ["xy", "xz", "yz", "x", "y", "z", "origin"]) {
    await expect(treeRow(page, `datum:${id}:${part}`), part).toBeVisible();
    await expect(page.getByTestId(`tree-eye-datum:${id}:${part}`), `${part}: no eye of its own`).toHaveCount(0);
  }

  await eye.click();
  await expect.poll(async () => (await snapshot(page)).timeline.find((f) => f.id === id)?.visible).toBe(false);
  await expect(page.getByTestId(`ucs-${id}`)).toHaveCount(0);
  await eye.click();
  await expect.poll(async () => (await snapshot(page)).timeline.find((f) => f.id === id)?.visible).toBe(true);
  await expect(tag(page, id)).toBeVisible();

  // The eye of the folder switches every construction step at once.
  const folderEye = page.getByTestId("tree-eye-folder:construction");
  await folderEye.click();
  await expect.poll(async () => (await snapshot(page)).timeline.find((f) => f.id === id)?.visible).toBe(false);
  await expect(page.getByTestId(`ucs-${id}`)).toHaveCount(0);
  await folderEye.click();
  await expect.poll(async () => (await snapshot(page)).timeline.find((f) => f.id === id)?.visible).toBe(true);
  await expect(tag(page, id)).toBeVisible();
  expect(app.errors).toEqual([]);
});

test("rename in the timeline changes the tag in the view and the tree; delete lists the sketch that lies on a plane of it, and one Undo brings both back", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await openMain(app, "en");
  const scene = await buildScene(page, { sketch: false });
  const id = await makeSystem(page, scene);
  await openConstructionFolder(page);

  await timelineStep(page, id).click({ button: "right" });
  await page.getByTestId("edit-menu-rename").click();
  const name = page.getByTestId("timeline-rename");
  await expect(name).toBeVisible();
  await name.fill("Base system");
  await page.keyboard.press("Enter");
  await expect(tag(page, id)).toHaveText("Base system");
  await expect(treeRow(page, `datum:${id}`)).toContainText("Base system");

  const sketch = await must(page, "sketch.create", { coordinateSystemPlane: { step: id, part: "xy" } });
  await must(page, "sketch.line.add", { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } });
  const done = await must(page, "sketch.finish", {});
  const sketchId = (done.sketch ?? sketch.sketch) as string;
  const sketchName = (await snapshot(page)).timeline.find((f) => f.id === sketchId)!.name as string;

  await timelineStep(page, id).click({ button: "right" });
  await page.getByTestId("edit-menu-delete").click();
  const question = page.getByRole("alertdialog");
  await expect(question).toContainText("Delete “Base system” and 1 step that depends on it?");
  await expect(page.getByTestId("delete-dependents").locator("li")).toHaveText([sketchName]);
  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);
  expect(await stepIds(page)).toContain(id);

  await timelineStep(page, id).click({ button: "right" });
  await page.getByTestId("edit-menu-delete").click();
  await question.getByRole("button", { name: "Delete" }).click();
  await expect(question).toHaveCount(0);
  await expect.poll(async () => await stepIds(page)).not.toContain(id);
  await expect.poll(async () => await stepIds(page)).not.toContain(sketchId);
  await expect(page.getByTestId(`ucs-${id}`)).toHaveCount(0);

  await page.getByTestId("undo").click();
  await expect.poll(async () => await stepIds(page)).toEqual(expect.arrayContaining([id, sketchId]));
  await expect(tag(page, id)).toHaveText("Base system");
  expect(app.errors).toEqual([]);
});

test("Save and Open bring the system and a sketch on one of its planes back", async ({ app, files }) => {
  test.setTimeout(150_000);
  await openMain(app, "en");
  const page = app.page;
  const scene = await buildScene(page, { sketch: false });
  const id = await makeSystem(page, scene);
  const sketch = await must(page, "sketch.create", { coordinateSystemPlane: { step: id, part: "yz" } });
  await must(page, "sketch.line.add", { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } });
  const done = await must(page, "sketch.finish", {});
  const sketchId = (done.sketch ?? sketch.sketch) as string;
  const before = await frameOf(page, sketchId);
  const ids = await stepIds(page);
  await saveAs(page, files, files.path("system.hcube"));
  await fileMenu(page, "new");
  await expect.poll(async () => (await stepIds(page)).length).toBe(0);
  await files.answerOpen(files.path("system.hcube"));
  await fileMenu(page, "open");
  await expect(page.getByTestId("document-name")).toHaveText("system.hcube");
  await expect.poll(() => stepIds(page)).toEqual(ids);
  await modelSettled(page);
  await expect(tag(page, id)).toHaveText("Coordinate system 1");
  const after = await frameOf(page, sketchId);
  expectAt(after.origin, before.origin, "the sketch's origin after Open", 1e-9);
  expectAt(after.x, before.x, "u after Open", 1e-9);
  expectAt(after.y, before.y, "v after Open", 1e-9);
  expect(app.errors).toEqual([]);
});

// ---- the regressions of the review ------------------------------------------------------------------------------------------------

test.describe("a chosen crossing stays the same point", () => {
  // The rim of the cylinder and a plane through its axis (x = 50) cross at (50, 30, 30) and (50, 50, 30); the second is chosen, then a notch is cut
  // through the cylinder before the step: one that takes the start of the rim (angle 0, at x = 60) away, one next to the crossing.
  for (const variant of [
    { name: "when a notch takes the start of the rim away", from: { x: CYL.x + CYL.r - 3, y: CYL.y - 3 }, to: { x: CYL.x + CYL.r + 3, y: CYL.y + 3 } },
    { name: "when a notch cuts the rim next to the crossing", from: { x: CYL.x + 3, y: CYL.y + CYL.r - 3 }, to: { x: CYL.x + 8, y: CYL.y + CYL.r + 3 } },
  ]) {
    test(variant.name, async ({ app }) => {
      test.setTimeout(150_000);
      const page = await openMain(app, "en");
      const scene = await buildScene(page);
      const level = await must(page, "constructionPlane.create", { kind: "offset", plane: { kind: "originPlane", plane: "yz" }, distance: mm(CYL.x) });
      await expect(timelineStep(page, level.feature as string)).toHaveAttribute("data-state", "ok", { timeout: 30_000 });
      await startTool(page, "curvePlane");
      await frameScene(page);
      await clickThe(page, rimOf(scene), cylinderRim());
      const candidates: V3[] = [];
      for (let y = 8; y <= 70; y += 6) for (let z = 4; z <= 40; z += 4) candidates.push([CYL.x, y, z]);
      await clickThe(page, { kind: "construction", step: level.feature as string }, candidates);
      await page.getByTestId("construction-which").getByTestId("browse-next").click();
      const id = await confirm(page);
      const chosen = (await datumOf(page, id)).origin;
      expect(chosen[2]).toBeCloseTo(CYL.h, 6);
      expect(Math.abs(chosen[1] - CYL.y)).toBeCloseTo(CYL.r, 6);

      // The notch goes in before the step (the marker goes back to it and on to the end again).
      await must(page, "timeline.rollTo", { before: id });
      await must(page, "sketch.create", { plane: "xy" });
      await must(page, "sketch.rectangle.add", { corner1: variant.from, corner2: variant.to });
      const notch = await must(page, "sketch.finish", {});
      await must(page, "extrude.create", { sketch: notch.sketch, extent: "oneSide", distance: mm(CYL.h + 5), operation: "cut", target: scene.cylinder.body });
      await must(page, "timeline.rollTo", {});
      await modelSettled(page);
      await expect(timelineStep(page, id), "the step still builds").toHaveAttribute("data-state", "ok", { timeout: 30_000 });
      const after = (await datumOf(page, id)).origin;
      expect(dist(after, chosen), `the crossing moved from ${JSON.stringify(chosen)} to ${JSON.stringify(after)}`).toBeLessThan(1e-6);
      expect(app.errors).toEqual([]);
    });
  }
});

test("a circular pattern about the axis of a tilted cylinder turns the same way at every tilt of the plane, through a whole turn", async ({ app }) => {
  test.setTimeout(420_000);
  const page = await openMain(app, "en");
  // A small block off the axis is the thing to copy; the cylinder stands on a plane tilted about the X axis by `tilt`.
  const small = await box(page, { w: 4, d: 4, h: 4, x: 30, y: 0 });
  const plane = await must(page, "constructionPlane.create", {
    kind: "angle",
    plane: { kind: "originPlane", plane: "xy" },
    axis: { kind: "originAxis", axis: "x" },
    angle: { value: 0, unit: "deg" },
  });
  const planeId = plane.feature as string;
  await must(page, "sketch.create", { constructionPlane: planeId });
  await must(page, "sketch.circle.add", { center: { x: 0, y: 0 }, diameter: "10 mm" });
  const sketch = await must(page, "sketch.finish", {});
  const pole = await must(page, "extrude.create", { sketch: sketch.sketch, distance: mm(20), operation: "newBody" });
  await modelSettled(page);
  const faces = await page.evaluate(
    (body) => {
      const view = (window as unknown as { __halfcube: { model: { getModelView(): { bodies: { id: string; preview: boolean; faces: { name: string; surface: string }[] }[] } } } }).__halfcube.model.getModelView();
      return view.bodies.find((b) => b.id === body && !b.preview)?.faces ?? [];
    },
    pole.body as string,
  );
  const side = faces.find((f) => f.surface === "cylinder");
  expect(side, "the cylinder has its round face").toBeDefined();
  const axis = await must(page, "constructionAxis.create", { face: { body: pole.body, face: side!.name } });
  const around = await must(page, "pattern.create", {
    objects: [small.body],
    layout: "circular",
    axis: { kind: "construction", step: axis.feature },
    distribution: "spacing",
    count1: 2,
    spacing1: { value: 90, unit: "deg" },
  });
  const centreOf = async (body: string): Promise<V3> => {
    const found = (await bodies(page)).find((b) => b.id === body);
    if (!found) throw new Error(`no body ${body}`);
    return [(found.bbox.min.x + found.bbox.max.x) / 2, (found.bbox.min.y + found.bbox.max.y) / 2, (found.bbox.min.z + found.bbox.max.z) / 2];
  };

  let reference: number | null = null;
  const seen: string[] = [];
  for (let tilt = 0; tilt < 360; tilt += 30) {
    await must(page, "constructionPlane.edit", { feature: planeId, angle: { value: tilt, unit: "deg" } });
    await modelSettled(page);
    await expect(timelineStep(page, around.feature as string)).toHaveAttribute("data-state", "ok", { timeout: 60_000 });
    const direction = (await datumOf(page, axis.feature as string)).direction!;
    // The axis runs along the extrusion, the normal of the plane: (0, -sin, cos) of the tilt.
    const rad = (tilt * Math.PI) / 180;
    expectAt(direction, [0, -Math.sin(rad), Math.cos(rad)], `the axis at ${tilt} degrees`, 1e-6);
    // The copy stands a quarter turn round the axis from the block, on one side of it; which side is the same at every tilt.
    const copy = (await bodies(page)).filter((b) => b.id !== small.body && b.id !== (pole.body as string));
    expect(copy.length, `one copy at ${tilt} degrees`).toBe(1);
    const original = await centreOf(small.body);
    const placed = await centreOf(copy[0]!.id);
    const turned = dot(cross(direction, original), placed);
    const sideOfTurn = Math.sign(turned);
    expect(Math.abs(turned), `the copy is a quarter turn away at ${tilt} degrees`).toBeGreaterThan(1);
    if (reference === null) reference = sideOfTurn;
    seen.push(`${tilt}:${sideOfTurn}`);
    expect(sideOfTurn, `the copy turns the same way at ${tilt} degrees (${seen.join(" ")})`).toBe(reference);
  }
  // The right-hand rule about the axis: the copy is counter-clockwise from the block seen along the axis.
  expect(reference).toBe(1);
  expect(app.errors).toEqual([]);
});

test.describe("thicken the top and a side of a box whose neighbouring vertical edge is rounded", () => {
  // The box is 60 x 40 x 10 with the vertical edge at the front left rounded by 6: the front is 54 long, the left 34, the top has 60 x 40 less what the
  // rounding takes. The volume of a wall of the thickness t outside: the top gives A t, every side L t (H + t) (the top's slab covers its upper end).
  const W = 60;
  const D = 40;
  const H = 10;
  const R = 6;
  const AREA = W * D - R * R * (1 - Math.PI / 4);
  const LENGTH = { front: W - R, left: D - R, back: W, right: D };
  for (const t of [0.5, 2, 5]) {
    for (const sides of [["front"], ["left"], ["front", "left"]] as const) {
      test(`${sides.join(" and ")} with the top, thickness ${t} mm: the new body has the volume worked out by hand`, async ({ app }) => {
        test.setTimeout(120_000);
        const page = await openMain(app, "en");
        const b = await box(page, { w: W, d: D, h: H });
        await must(page, "fillet.create", { sets: [{ edges: [{ body: b.body, edge: `${b.feature}:edge:front-left` }], radius: mm(R) }] });
        await modelSettled(page);
        const made = await must(page, "thicken.create", {
          faces: [b.feature + ":top", ...sides.map((s) => `${b.feature}:${s}`)].map((face) => ({ body: b.body, face })),
          thickness: mm(t),
          side: "outside",
          operation: "newBody",
        });
        await modelSettled(page);
        await expect(timelineStep(page, made.feature as string)).toHaveAttribute("data-state", "ok", { timeout: 30_000 });
        const expected = AREA * t + sides.reduce((sum, s) => sum + LENGTH[s] * t * (H + t), 0);
        const volume = (await bodies(page)).find((x) => x.id === made.body)?.volume;
        expect(volume, `the volume of ${sides.join(" and ")} with the top at ${t} mm`).toBeCloseTo(expected, 4);
        expect(app.errors).toEqual([]);
      });
    }
  }
});

/** Starts the coil tool and chooses the plane xy of the system in the view (from above); the dialog then holds the coil on that plane. */
async function coilOnSystem(page: Page, system: string): Promise<void> {
  await frameScene(page);
  await openFromMenu(page, "create", "coil");
  await expect(page.getByTestId("coil-dialog")).toBeVisible();
  await expect(page.getByTestId("coil-plane")).toContainText("Top (XY)");
  // The planes of the system are asked for while the plane is chosen: from above the plane xy of the system is picked.
  await lookFrom(page, ORIGIN, [0.02, -0.3, 1], 130);
  await pointerAway(page);
  await expect.poll(() => partAt(page, at([14, 14, 0])), { message: "the plane xy of the system can be picked while the coil asks for its plane" }).toBe(`${system}:xy`);
  const a = await clientNow(page, at([14, 14, 0]));
  await page.mouse.move(a.x, a.y, { steps: 4 });
  await page.mouse.down();
  await page.mouse.up();
  await expect(page.getByTestId("coil-plane")).toContainText("Coordinate system 1");
}

test("a coil started on a plane of a coordinate system stands on it, round the system's axis", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await openMain(app, "en");
  const scene = await buildScene(page, { sketch: false });
  const id = await makeSystem(page, scene);
  await coilOnSystem(page, id);
  await expect(page.getByTestId("coil-ok")).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId("coil-ok").click();
  // This test is about the body; how long OK takes is the next test's business.
  await expect(page.getByTestId("coil-dialog")).toHaveCount(0, { timeout: 90_000 });
  await modelSettled(page);
  const coil = (await snapshot(page)).timeline.find((f) => f.type === "coil")!;
  await expect(timelineStep(page, coil.id as string)).toHaveAttribute("data-state", "ok", { timeout: 30_000 });
  expect(coil.plane).toMatchObject({ kind: "coordinateSystem", step: id, part: "xy" });
  // The default coil: 3 turns, 10 mm across, 10 mm high, a wire of 1 mm, round the origin of the system and up from it.
  const made = (await bodies(page)).find((b) => b.volume < 200);
  expect(made, "the coil is a body of its own").toBeDefined();
  const { min, max } = made!.bbox;
  expect((min.x + max.x) / 2, "centred on the system's origin along X").toBeCloseTo(ORIGIN[0], 0);
  expect((min.y + max.y) / 2, "centred on the system's origin along Y").toBeCloseTo(ORIGIN[1], 0);
  expect(min.z, "it starts at the plane").toBeGreaterThan(ORIGIN[2] - 1);
  expect(max.z, "it rises along the system's Z").toBeGreaterThan(ORIGIN[2] + 9);
  expect(max.z).toBeLessThan(ORIGIN[2] + 12);
  expect(app.errors).toEqual([]);
});

test("OK of a coil on a plane of a coordinate system closes the dialog as fast as on an origin plane (a few seconds at most)", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await openMain(app, "en");
  const scene = await buildScene(page, { sketch: false });
  const id = await makeSystem(page, scene);
  await coilOnSystem(page, id);
  await expect(page.getByTestId("coil-ok")).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId("coil-ok").click();
  // On an origin plane, a construction plane or a face the dialog closes within about 0.3 s of the click.
  await expect(page.getByTestId("coil-dialog"), "the dialog closes after OK").toHaveCount(0, { timeout: 5_000 });
  expect(app.errors).toEqual([]);
});

test("plane at an angle with a system standing on the box: its planes are there for the plane field and never in the way of picking the line", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await openMain(app, "en");
  const scene = await buildScene(page, { sketch: false });
  // The system's origin is the box's top front left corner, its X runs along the top front edge and Y along the top left edge: its planes lie on and
  // around the box, its Y axis along the top left edge.
  const corner = (name: string) => ({ kind: "bodyVertex", vertex: { body: scene.box.body, vertex: `${scene.box.feature}:vertex:${name}` } });
  const made = await must(page, "coordinateSystem.create", { kind: "threePoints", origin: corner("top-front-left"), xPoint: corner("top-front-right"), planePoint: corner("top-back-left") });
  const id = made.feature as string;
  await expect(timelineStep(page, id)).toHaveAttribute("data-state", "ok", { timeout: 30_000 });
  await openFromMenu(page, "construct", "constructionPlane-angle");
  await expect(page.getByTestId("construction-dialog")).toBeVisible();
  await frameScene(page);
  await pointerAway(page);

  // The plane field asks for planes: those of the system are shown and picked (the plane yz, standing up from the box's left edge, in the air).
  const inPlane: V3[] = [];
  for (let y = 24; y <= 56; y += 4) for (let z = 24; z <= 40; z += 4) inPlane.push([-20, y, z]);
  await expect.poll(async () => (await Promise.all(inPlane.map((p) => partAt(page, p)))).includes(`${id}:yz`), { message: "the plane field can take the plane yz of the system" }).toBe(true);
  await clickThe(page, { kind: "construction", step: `${id}:yz` }, inPlane);
  await pointerAway(page);
  await expect(page.getByTestId("construction-plane")).toHaveAttribute("data-chosen", "true");

  // The line field takes no plane: nothing of the system but its axis (and the box's edge) answers on the left top edge; no plane is in the way.
  const along: V3[] = [];
  for (const y of [28, 34, 40, 46, 52]) along.push([-20, y, 20]);
  const found: string[] = [];
  for (const p of along) {
    const hit = await foundAt(page, await clientNow(page, p));
    found.push(JSON.stringify(hit));
    expect(hit?.kind === "edge" || (hit?.kind === "construction" && hit.step === `${id}:y`), `the line field finds the edge or the system's Y axis at ${JSON.stringify(p)}, found ${JSON.stringify(hit)}`).toBe(true);
  }
  await clickThe(page, { kind: "edge", body: scene.box.body, name: `${scene.box.feature}:edge:top-left` }, along).catch(async () => {
    await clickThe(page, { kind: "construction", step: `${id}:y` }, along);
  });
  await expect(page.getByTestId("construction-axis")).toHaveAttribute("data-chosen", "true");
  const step = await confirm(page);
  const datum = await datumOf(page, step);
  expect(datum.kind).toBe("plane");
  expect(app.errors).toEqual([]);
});
