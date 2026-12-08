// The twelve extended construction tools (planes: tangent, tangent at an angle, normal to a curve, through two lines, along a path; axes: normal to a face,
// through two planes; points: at a centre, through two curves, through three planes, at a curve and a plane, along a path) against the real engine: each tool
// from its entry in the toolbar's menu, through the clicks in the 3D view that choose its references, to OK; the result in the browser tree and the timeline
// with the tool's own symbol and the numbers the engine made (worked out from the scene's lengths here); Cancel, Esc and editing; Undo and Redo; Save and
// Open. The crossings of "point through two curves" and of "point at a curve and a plane": the bar that pages through them and the mark in the view, one
// crossing and none. A point beyond the end of the curve in "normal to a curve": the card under the dialog and the marks in the tree and the timeline.
// The coordinate system and the regressions of the review are in construction-system.spec.ts.
// Every test builds the scene of tests/e2e/support/construction-more.ts through the program's own commands and drives the dialog with the mouse.
import type { Locator, Page } from "@playwright/test";
import { expect, fileMenu, saveAs, test } from "../support/files.ts";
import { must, openFromMenu, openMain, snapshot } from "../support/block4.ts";
import { clientNow } from "../support/faces.ts";
import { documentFacts, modelSettled, stepIds } from "../support/block5.ts";
import {
  acrossPoints,
  answerOf,
  apartPoints,
  boxEdge,
  buildScene,
  circlePoints,
  clickThe,
  confirm,
  curveOf,
  CYL,
  cylinderRim,
  datumOf,
  dialog,
  dist,
  edgeOf,
  expectAt,
  field,
  frameScene,
  readyToConfirm,
  rimOf,
  startTool,
  TOOLS,
  uprightPoints,
  type Method,
  type Scene,
  type V3,
} from "../support/construction-more.ts";
import { PLANS } from "../support/construction-plans.ts";

const METHODS = Object.keys(PLANS) as Method[];

const timelineStep = (page: Page, id: string): Locator => page.getByTestId(`timeline-step-${id}`);
const treeRow = (page: Page, id: string): Locator => page.getByTestId(`tree-row-datum:${id}`);
/** The drawing of a symbol: the shapes with their geometry, whatever order the browser lists the attributes in. Two symbols are the same when it is. */
const symbolOf = (where: Locator): Promise<string[]> =>
  where
    .locator("svg")
    .first()
    .evaluate((svg) =>
      [...svg.children].map((shape) => `${shape.tagName} ${["d", "cx", "cy", "r", "stroke-width", "stroke-dasharray"].map((name) => shape.getAttribute(name) ?? "").join("|")}`),
    );

/** Opens the folder "Construction" of the browser tree when it is closed. */
async function openConstructionFolder(page: Page): Promise<void> {
  const folder = page.getByTestId("tree-row-folder:construction");
  await expect(folder).toBeVisible();
  if ((await folder.getAttribute("aria-expanded")) === "false") await folder.click();
  await expect(folder).toHaveAttribute("aria-expanded", "true");
}

/** Makes the step of a method the way a user does and returns its id. */
async function make(page: Page, scene: Scene, method: Method): Promise<string> {
  await startTool(page, method);
  await frameScene(page);
  await PLANS[method].click(page, scene);
  for (const key of PLANS[method].fields) await expect(field(page, key), `${method}: ${key}`).toHaveAttribute("data-chosen", "true");
  return confirm(page);
}

test.describe("each extended tool: from the menu through the clicks to OK", () => {
  for (const method of METHODS) {
    test(`${method}: the clicks fill the fields, OK makes the step with the numbers the scene says, in the tree and the timeline; Undo and Redo`, async ({ app }) => {
      test.setTimeout(120_000);
      const page = await openMain(app, "en");
      const scene = await buildScene(page);
      const plan = PLANS[method];
      await startTool(page, method);
      await frameScene(page);
      await plan.click(page, scene);
      for (const key of plan.fields) await expect(field(page, key), key).toHaveAttribute("data-chosen", "true");
      const dialogSymbol = await symbolOf(dialog(page).locator("h2"));
      const id = await confirm(page);
      const datum = await datumOf(page, id);
      plan.verify(datum, scene);

      // The timeline: the step, built, with the symbol of the tool; the tree: its row in the folder of the construction.
      await expect(timelineStep(page, id)).toHaveAttribute("data-state", "ok");
      expect(await symbolOf(timelineStep(page, id)), "the timeline shows the tool's symbol").toEqual(dialogSymbol);
      await openConstructionFolder(page);
      await expect(treeRow(page, id)).toBeVisible();

      // One undo step takes the step away, one redo brings it back with the same numbers.
      await page.getByTestId("undo").click();
      await expect(timelineStep(page, id)).toHaveCount(0);
      await expect(treeRow(page, id)).toHaveCount(0);
      await page.getByTestId("redo").click();
      await expect(timelineStep(page, id)).toBeVisible();
      const again = await datumOf(page, id);
      expectAt(again.origin, datum.origin, "the origin after Redo", 1e-9);
      if (datum.direction) expectAt(again.direction!, datum.direction, "the direction after Redo", 1e-9);
      expect(app.errors).toEqual([]);
    });
  }
});

test("the menu of the group offers the twelve tools, each with a symbol (tangent and tangent at an angle share theirs), and the ones that need a body say so while there is none", async ({ app }) => {
  const page = await openMain(app, "en");
  await page.getByTestId("toolgroup-construct-menu").click();
  const symbols = new Map<Method, string>();
  for (const method of METHODS) {
    const entry = page.getByTestId(`toolmenu-${TOOLS[method].id}`);
    await expect(entry, method).toBeVisible();
    symbols.set(method, (await symbolOf(entry)).join(" / "));
  }
  // Eleven different drawings: the two tangent planes have one.
  expect(symbols.get("tangent")).toBe(symbols.get("tangentAngle"));
  expect(new Set(symbols.values()).size).toBe(METHODS.length - 1);
  // No body in the document yet: the tools that work on a face of a body cannot start, the others can.
  for (const method of ["tangent", "tangentAngle", "normalToFace"] as const) await expect(page.getByTestId(`toolmenu-${TOOLS[method].id}`), method).toBeDisabled();
  for (const method of ["normalToCurve", "twoLines", "planeAlongPath", "twoPlanes", "at", "twoCurves", "threePlanes", "curvePlane", "pointAlongPath"] as const) {
    await expect(page.getByTestId(`toolmenu-${TOOLS[method].id}`), method).toBeEnabled();
  }
  expect(app.errors).toEqual([]);
});

test.describe("editing, cancelling and Esc", () => {
  for (const method of ["tangentAngle", "planeAlongPath", "pointAlongPath"] as const) {
    test(`${method}: a double click reopens the dialog with its choices; Cancel and Esc change nothing, OK changes the number in one undo step`, async ({ app }) => {
      test.setTimeout(120_000);
      const page = await openMain(app, "en");
      const scene = await buildScene(page);
      const plan = PLANS[method];
      const change = plan.change!;
      const id = await make(page, scene, method);
      plan.verify(await datumOf(page, id), scene);
      const before = await documentFacts(page);

      const reopen = async () => {
        await timelineStep(page, id).dblclick();
        await expect(dialog(page)).toBeVisible();
        for (const key of plan.fields) await expect(field(page, key), `${method}: ${key} is chosen again`).toHaveAttribute("data-chosen", "true");
      };
      // Cancel: a typed number is dropped.
      await reopen();
      await field(page, change.field).fill(change.text);
      await readyToConfirm(page);
      await page.getByTestId("construction-cancel").click();
      await expect(dialog(page)).toHaveCount(0);
      expect(await documentFacts(page)).toBe(before);
      // Esc: the same.
      await reopen();
      await field(page, change.field).fill(change.text);
      await readyToConfirm(page);
      await page.keyboard.press("Escape");
      await expect(dialog(page)).toHaveCount(0);
      expect(await documentFacts(page)).toBe(before);
      plan.verify(await datumOf(page, id), scene);
      // OK: the number changes, the step stays the same step.
      await reopen();
      await field(page, change.field).fill(change.text);
      await readyToConfirm(page);
      await page.getByTestId("construction-ok").click();
      await expect(dialog(page)).toHaveCount(0);
      await expect.poll(async () => (await documentFacts(page)) === before).toBe(false);
      expect(await stepIds(page)).toContain(id);
      change.verify(await datumOf(page, id), scene);
      // One undo step takes the change back, one redo repeats it.
      await page.getByTestId("undo").click();
      await expect.poll(async () => (await documentFacts(page)) === before).toBe(true);
      plan.verify(await datumOf(page, id), scene);
      await page.getByTestId("redo").click();
      await expect.poll(async () => (await documentFacts(page)) === before).toBe(false);
      change.verify(await datumOf(page, id), scene);
      expect(app.errors).toEqual([]);
    });
  }

  test("Esc, Cancel and the same tool again each leave a new tool without a step behind", async ({ app }) => {
    test.setTimeout(120_000);
    const page = await openMain(app, "en");
    const scene = await buildScene(page);
    const before = await documentFacts(page);
    for (const way of ["escape", "cancel", "tool"] as const) {
      await startTool(page, "twoLines");
      await frameScene(page);
      await PLANS.twoLines.click(page, scene);
      await expect(field(page, "line2")).toHaveAttribute("data-chosen", "true");
      if (way === "escape") await page.keyboard.press("Escape");
      else if (way === "cancel") await page.getByTestId("construction-cancel").click();
      else await openFromMenu(page, "construct", TOOLS.twoLines.id);
      await expect(dialog(page)).toHaveCount(0);
      expect(await documentFacts(page), way).toBe(before);
    }
    expect(app.errors).toEqual([]);
  });
});

test("all twelve tools in one document: Save, New and Open bring back every step with the same numbers", async ({ app, files }) => {
  test.setTimeout(300_000);
  const { page } = app;
  await openMain(app, "en");
  const scene = await buildScene(page);
  const made = new Map<Method, string>();
  for (const method of METHODS) made.set(method, await make(page, scene, method));
  const datums = new Map<Method, Awaited<ReturnType<typeof datumOf>>>();
  for (const [method, id] of made) {
    datums.set(method, await datumOf(page, id));
    PLANS[method].verify(datums.get(method)!, scene);
  }
  const ids = await stepIds(page);

  await saveAs(page, files, files.path("tools.hcube"));
  await fileMenu(page, "new");
  await expect.poll(async () => (await stepIds(page)).length).toBe(0);
  await files.answerOpen(files.path("tools.hcube"));
  await fileMenu(page, "open");
  await expect(page.getByTestId("document-name")).toHaveText("tools.hcube");
  await expect.poll(() => stepIds(page)).toEqual(ids);
  await modelSettled(page);
  for (const [method, id] of made) {
    await expect(timelineStep(page, id), method).toHaveAttribute("data-state", "ok");
    const now = await datumOf(page, id);
    expectAt(now.origin, datums.get(method)!.origin, `${method}: the origin after Open`, 1e-9);
    if (now.direction) expectAt(now.direction, datums.get(method)!.direction!, `${method}: the direction after Open`, 1e-9);
    expect(now.crossings, method).toBe(datums.get(method)!.crossings);
  }
  expect(app.errors).toEqual([]);
});

// ---- the crossings ------------------------------------------------------------------------------------------------------------

const bar = (page: Page): Locator => page.getByTestId("construction-which");
/** The text the eye reads in the bar (the status role also holds a hidden spoken copy for screen readers). */
const position = (page: Page): Locator => bar(page).getByTestId("browse-position").locator('span[aria-hidden="true"]:not([data-reserve])');
const hint = (page: Page): Locator => page.getByTestId("construction-hint");

/** The chosen crossing's mark lies where the engine's point is on the screen (a few px off at most). */
async function expectMarkAt(page: Page, number: number, world: V3): Promise<void> {
  const mark = page.getByTestId(`crossing-${number}`);
  await expect(mark).toHaveAttribute("data-chosen", "true");
  const at = await clientNow(page, world);
  const box = (await mark.locator("span").first().boundingBox())!;
  // The first child of the mark is its halo, 26 px wide and centred on the crossing.
  expect(Math.abs(box.x + box.width / 2 - at.x), `the mark ${number} sits at the crossing (x)`).toBeLessThan(3);
  expect(Math.abs(box.y + box.height / 2 - at.y), `the mark ${number} sits at the crossing (y)`).toBeLessThan(3);
}

/** The point the engine made for the preview of the open dialog (the datum of the step being made). */
async function previewPoint(page: Page): Promise<V3> {
  await modelSettled(page);
  const point = await page.evaluate(() => {
    const view = (window as unknown as { __halfcube: { model: { getModelView(): { steps: { state: string; datum?: { kind: string; origin: { x: number; y: number; z: number } } }[] } } } }).__halfcube.model.getModelView();
    const last = [...view.steps].reverse().find((s) => s.datum?.kind === "point");
    return last?.datum ? ([last.datum.origin.x, last.datum.origin.y, last.datum.origin.z] as V3) : null;
  });
  if (!point) throw new Error("the preview made no point");
  return point;
}

test.describe("the crossings", () => {
  test("point through two curves: the bar pages through two crossings in a circle and the mark in the view follows", async ({ app }) => {
    test.setTimeout(120_000);
    const page = await openMain(app, "en");
    const scene = await buildScene(page);
    await startTool(page, "twoCurves");
    await frameScene(page);
    // Before the curves are chosen the bar waits: nothing to page, no mark.
    await expect(bar(page).getByTestId("browse-prev")).toBeDisabled();
    await expect(bar(page).getByTestId("browse-next")).toBeDisabled();
    await expect(page.getByTestId("crossing-labels")).toHaveCount(0);
    await clickThe(page, curveOf(scene, scene.circle), circlePoints());
    await clickThe(page, curveOf(scene, scene.across), acrossPoints());
    await expect(position(page)).toHaveText("1 of 2");
    await expect(hint(page)).toHaveText("Crossing 1 of 2, counted along the first curve.");
    await expect(bar(page).getByTestId("browse-prev")).toBeEnabled();
    await expect(bar(page).getByTestId("browse-next")).toBeEnabled();
    await readyToConfirm(page);
    // The preview is the first crossing; its mark is the number 1.
    const first = await previewPoint(page);
    expect(Math.abs(first[0])).toBeCloseTo(15, 6);
    await expectMarkAt(page, 1, first);

    await bar(page).getByTestId("browse-next").click();
    await expect(position(page)).toHaveText("2 of 2");
    await expect(page.getByTestId("crossing-2")).toHaveAttribute("data-chosen", "true");
    await expect(page.getByTestId("crossing-1")).toHaveCount(0);
    const second = await previewPoint(page);
    expect(second[0]).toBeCloseTo(-first[0], 6);
    await expectMarkAt(page, 2, second);
    // The forward button of the last crossing goes round to the first, the back button of the first to the last.
    await bar(page).getByTestId("browse-next").click();
    await expect(position(page)).toHaveText("1 of 2");
    await bar(page).getByTestId("browse-prev").click();
    await expect(position(page)).toHaveText("2 of 2");
    await readyToConfirm(page);
    const id = await confirm(page);
    // The second crossing is stored (counted from 0) and built; the mark is gone with the dialog.
    const step = (await snapshot(page)).timeline.find((f) => f.id === id) as unknown as { definition: { kind: string; which?: number } };
    expect(step.definition).toMatchObject({ kind: "twoCurves", which: 1 });
    expectAt((await datumOf(page, id)).origin, second, "the second crossing is the point", 1e-6);
    await expect(page.getByTestId("crossing-labels")).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });

  test("point through two curves: one crossing cannot be paged, none says so and OK waits, the reason stands under the window", async ({ app }) => {
    test.setTimeout(120_000);
    const page = await openMain(app, "en");
    const scene = await buildScene(page);
    await startTool(page, "twoCurves");
    await frameScene(page);
    // The two lines of the sketch cross once.
    await clickThe(page, curveOf(scene, scene.across), acrossPoints());
    await clickThe(page, curveOf(scene, scene.upright), uprightPoints());
    await expect(position(page)).toHaveText("1 of 1");
    await expect(hint(page)).toHaveText("The curves cross only once.");
    await expect(bar(page).getByTestId("browse-prev")).toBeDisabled();
    await expect(bar(page).getByTestId("browse-next")).toBeDisabled();
    await readyToConfirm(page);
    await expectMarkAt(page, 1, [0, -30, 0]);
    // The line that misses the circle: no crossing, no mark, OK cannot be pressed, and the reason stands under the window.
    await page.getByTestId("construction-curve1-clear").click();
    await clickThe(page, curveOf(scene, scene.circle), circlePoints());
    await page.getByTestId("construction-curve2-clear").click();
    await clickThe(page, curveOf(scene, scene.apart), apartPoints());
    await expect(position(page)).toHaveText("No crossing");
    await expect(hint(page)).toHaveText("There is no crossing. The reason is shown under the window.");
    await expect(bar(page).getByTestId("browse-prev")).toBeDisabled();
    await expect(bar(page).getByTestId("browse-next")).toBeDisabled();
    await expect(page.getByTestId("construction-failure")).toBeVisible();
    await expect(page.getByTestId("crossing-labels")).toHaveCount(0);
    await expect(page.getByTestId("construction-ok")).toBeDisabled();
    expect(app.errors).toEqual([]);
  });

  test("point at a curve and a plane: the rim of the cylinder and a plane through its axis cross twice, the bar and the mark work the same", async ({ app }) => {
    test.setTimeout(120_000);
    const page = await openMain(app, "en");
    const scene = await buildScene(page);
    // A plane through the axis of the cylinder (the YZ plane moved by the cylinder's x), made by the command; the dialog picks it in the view.
    const level = await must(page, "constructionPlane.create", { kind: "offset", plane: { kind: "originPlane", plane: "yz" }, distance: { value: CYL.x, unit: "mm" } });
    await expect(timelineStep(page, level.feature as string)).toHaveAttribute("data-state", "ok", { timeout: 30_000 });
    await startTool(page, "curvePlane");
    await frameScene(page);
    await clickThe(page, rimOf(scene), cylinderRim());
    const candidates: V3[] = [];
    for (let y = 8; y <= 70; y += 6) for (let z = 4; z <= 40; z += 4) candidates.push([CYL.x, y, z]);
    await clickThe(page, { kind: "construction", step: level.feature as string }, candidates);
    await expect(position(page)).toHaveText("1 of 2");
    await expect(hint(page)).toHaveText("Crossing 1 of 2, counted along the curve.");
    await readyToConfirm(page);
    const first = await previewPoint(page);
    await expectMarkAt(page, 1, first);
    await bar(page).getByTestId("browse-next").click();
    await expect(position(page)).toHaveText("2 of 2");
    const second = await previewPoint(page);
    // The two crossings lie on the rim, one on each side of the axis, in the plane x = 50 at the height of the rim.
    expect(first[0]).toBeCloseTo(CYL.x, 6);
    expect(second[0]).toBeCloseTo(CYL.x, 6);
    expect(dist(first, second)).toBeCloseTo(2 * CYL.r, 6);
    expect(first[2]).toBeCloseTo(CYL.h, 6);
    await expectMarkAt(page, 2, second);
    expect(app.errors).toEqual([]);
  });
});

// ---- a point beyond the end of the curve ----------------------------------------------------------------------------------------

test.describe("normal to a curve with a point beyond its end", () => {
  for (const lang of ["en", "de"] as const) {
    test(`the plane is built through the foot at the end, the card says so under the window, and the tree and the timeline mark the step (${lang})`, async ({ app }) => {
      test.setTimeout(120_000);
      const page = await openMain(app, lang);
      const scene = await buildScene(page);
      await startTool(page, "normalToCurve");
      await frameScene(page);
      await clickThe(page, edgeOf(scene, "top-front"), boxEdge.topFront());
      // The centre of the cylinder's top rim lies at x = 50: beyond the end of the edge at x = 20.
      await clickThe(page, rimOf(scene), cylinderRim());
      await expect(field(page, "point")).toHaveAttribute("data-chosen", "true");
      await readyToConfirm(page);
      const card = page.getByTestId("construction-warning");
      await expect(card).toBeVisible();
      await expect(card).toContainText(lang === "de" ? "Ebene mit Hinweis gebaut" : "Plane built with a note");
      await expect(card).toHaveAttribute("data-code", "HC-CONSTRUCT-DATUM_POINT_BEYOND_CURVE");
      // The card stands under the window and takes nothing of the dialog's room: OK is still inside the window.
      const ok = (await page.getByTestId("construction-ok").boundingBox())!;
      const panel = (await page.getByTestId("construction-dialog").boundingBox())!;
      const cardBox = (await card.boundingBox())!;
      expect(cardBox.y).toBeGreaterThanOrEqual(panel.y + panel.height - 1);
      expect(ok.y + ok.height).toBeLessThanOrEqual(panel.y + panel.height);
      const id = await confirm(page);
      expect((await answerOf(page, id)).state).toBe("warning");
      // The plane stands at the foot on the edge: its end at x = 20, the normal along the edge.
      const datum = await datumOf(page, id);
      expectAt(datum.origin, [20, 20, 20], "the foot at the end of the edge");
      await expect(timelineStep(page, id)).toHaveAttribute("data-state", "warning");
      await expect(timelineStep(page, id).getByTestId("timeline-warning-mark")).toBeVisible();
      await openConstructionFolder(page);
      await expect(treeRow(page, id)).toHaveAttribute("data-state", "warning");
      expect(app.errors).toEqual([]);
    });
  }
});
