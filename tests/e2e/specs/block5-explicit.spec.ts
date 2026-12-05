// What the group "Modify" promises beyond one dialog at a time, checked in the real program in both languages: the routes of the tool "Press/Pull" (a sketch area
// gives an extrusion, a rounded face opens its fillet, a flat face gives an offset with a drag arrow, Space starts it again), deleting a body of a step that makes
// several bodies, what the browser tree says of a body a later step took out of the result, a step whose body was ended earlier, the arrows and rings of the move
// tool, copy and paste of bodies and of sketch elements, the combine tool at the rollback marker, a chamfer on the edge of a hole, a split face on a body of two
// parts, and the engine crash window with "Recompute all". Each test opens the real program and drives it with the mouse and the keyboard.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { cameraSettled, clientNow, readSketch, sketchPoint } from "../support/faces.ts";
import { decodePng, pixelAt } from "../support/png.ts";
import { selectIds } from "../support/sketch-drive.ts";
import { bodyShown, box, clickWorld, frameRow, idle, mm, must, openMain, reloadChanged, snapshot, type V3 } from "../support/block4.ts";
import { bodies, bodyRow, documentFacts, FRONT_RIGHT, lookFrom, modelSettled, openModify, planeCandidates, scanFor, setFilters, stepIds, stepTypes, topCentreOf, undoKey, word, words } from "../support/block5.ts";
import { buildPartA, drawBoss, drawPlate, openSketchOnPlane, openSketchOnTop } from "../support/manual-parts.ts";
import type { Lang } from "../support/paths.ts";

const LANGS: readonly Lang[] = ["en", "de"];
const AXIS_X = { kind: "originAxis", axis: "x" } as const;

/** The box of 20 x 20 x 10 mm centred on the origin, the camera on it. */
async function oneBox(page: Page): Promise<string> {
  const a = await box(page, { w: 20, d: 20, h: 10 });
  await bodyShown(page, a.body);
  await lookFrom(page, [0, 0, 5], FRONT_RIGHT, 90);
  return a.body;
}

/** The text of the status line. */
const status = (page: Page) => page.getByTestId("status-message");

// ---- Press/Pull -----------------------------------------------------------------------------------------------------------------------

for (const lang of LANGS) {
  test.describe(`Press/Pull: where a click leads (${lang})`, () => {
    test("a sketch area starts the extrusion", async ({ app }) => {
      const page = await openMain(app, lang);
      await buildPartA(page);
      await openSketchOnTop(page);
      await drawBoss(page, 24);
      await page.getByTestId("finish-sketch").click();
      await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
      await cameraSettled(page);
      await page.getByTestId("tool-pressPull").click();
      await expect(page.getByTestId("press-pull-pick-hint")).toBeVisible();
      await clickWorld(page, [30, 20, 10], "profile");
      await expect(page.getByTestId("extrude-dialog")).toBeVisible();
      await expect(page.getByTestId("press-pull-pick-hint")).toHaveCount(0);
      // The area is the extrusion's profile; OK makes one extrusion step.
      const before = (await stepTypes(page)).length;
      await page.getByTestId("extrude-distance").fill("5");
      await page.getByTestId("extrude-ok").click();
      await expect(page.getByTestId("extrude-dialog")).toHaveCount(0, { timeout: 30_000 });
      expect(await stepTypes(page)).toHaveLength(before + 1);
      expect((await stepTypes(page)).at(-1)).toBe("extrude");
      expect(app.errors).toEqual([]);
    });

    test("a rounded face opens the fillet that made it", async ({ app }) => {
      const page = await openMain(app, lang);
      await oneBox(page);
      await must(page, "fillet.create", { sets: [{ edges: [{ body: (await bodies(page))[0]!.id, edge: await edgeNameAt(page, [-5, -10, 10]) }], radius: mm(3) }] });
      await modelSettled(page);
      const steps = await stepTypes(page);
      await page.getByTestId("tool-pressPull").click();
      await expect(page.getByTestId("press-pull-pick-hint")).toBeVisible();
      // The middle of the rounded strip: the arc's centre is 3 mm inside both faces, the strip's middle lies at 45 degrees.
      const d = 3 - 3 * Math.SQRT1_2;
      await clickWorld(page, [-5, -10 + d, 10 - d], "face");
      await expect(page.getByTestId("fillet-dialog")).toBeVisible();
      await expect(page.getByTestId("offset-face-dialog")).toHaveCount(0);
      await expect(status(page)).not.toHaveText("");
      // The fillet is opened for editing, not a new step.
      expect(await stepTypes(page)).toEqual(steps);
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("fillet-dialog")).toHaveCount(0);
      expect(await stepTypes(page)).toEqual(steps);
      expect(app.errors).toEqual([]);
    });

    test("a flat face gives an offset with a drag arrow, Space starts Press/Pull again", async ({ app }) => {
      const page = await openMain(app, lang);
      await oneBox(page);
      const handle = () => page.evaluate(() => (window as unknown as { __halfcube: { viewport: { paneViewport(slot: number): { handleView: { current: unknown } } } } }).__halfcube.viewport.paneViewport(0).handleView.current !== null);
      await page.getByTestId("tool-pressPull").click();
      await clickWorld(page, [-5, 3, 10], "face");
      await expect(page.getByTestId("offset-face-dialog")).toBeVisible();
      // The arrow of the extrusion stands on the face while the distance reads.
      await page.getByTestId("offset-face-distance").fill("4");
      await expect.poll(handle).toBe(true);
      await page.getByTestId("offset-face-ok").click();
      await expect(page.getByTestId("offset-face-dialog")).toHaveCount(0, { timeout: 30_000 });
      await expect.poll(handle).toBe(false);
      await modelSettled(page);
      expect((await stepTypes(page)).at(-1)).toBe("offsetFace");
      expect((await bodies(page))[0]!.volume).toBeCloseTo(4000 + 4 * 400, 0);
      // Space: the same tool starts again, fresh and waiting for the click.
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press("Space");
      await expect(page.getByTestId("press-pull-pick-hint")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("press-pull-pick-hint")).toHaveCount(0);
      expect(app.errors).toEqual([]);
    });
  });
}

/** The stored name of the edge of the first body at a world point (the program's own pick, then the model's list of edges). */
async function edgeNameAt(page: Page, p: V3): Promise<string> {
  const at = await clientNow(page, p);
  const name = await page.evaluate(({ x, y }) => {
    const hooks = (window as unknown as { __halfcube: { viewport: { pick(x: number, y: number): { ref: { kind: string; bodyId: string; edgeId: number } } | null }; model: { getModelView(): { bodies: { id: string; preview: boolean; edges: { name: string; refName?: string }[] }[] } } } }).__halfcube;
    const picked = hooks.viewport.pick(x, y);
    if (!picked || picked.ref.kind !== "edge") return null;
    const edge = hooks.model.getModelView().bodies.find((b) => b.id === picked.ref.bodyId && !b.preview)?.edges[picked.ref.edgeId];
    return edge ? (edge.refName ?? edge.name) : null;
  }, at);
  expect(name, "the edge has a stored name").not.toBeNull();
  return name as string;
}

// ---- delete, remove, combine in the tree --------------------------------------------------------------------------------------------------

/** Three copies of a box in a row made by one pattern step: the bodies of one step that makes several. */
async function threeInARow(page: Page): Promise<{ source: string; bodies: string[]; feature: string }> {
  const a = await box(page, { w: 10, d: 10, h: 10, x: -20 });
  const made = await must(page, "pattern.create", { source: "bodies", objects: [a.body], layout: "rectangular", direction1: AXIS_X, count1: 3, spacing1: mm(20) });
  await modelSettled(page);
  const all = (await bodies(page)).map((b) => b.id);
  expect(all.length).toBe(3);
  await lookFrom(page, [0, 0, 5], FRONT_RIGHT, 110);
  return { source: a.body, bodies: all, feature: made.feature as string };
}

/** Selects one whole body in the view (only the body filter is on), the way the tool "Delete" wants its selection. */
async function selectWholeBody(page: Page, id: string): Promise<void> {
  await setFilters(page, ["body"]);
  await clickWorld(page, await topCentreOf(page, id));
}

const nameOfStep = async (page: Page, id: string): Promise<string> => String((await snapshot(page)).timeline.find((f) => f.id === id)?.name);

for (const lang of LANGS) {
  test.describe(`deleting and removing bodies (${lang})`, () => {
    test("deleting one body of a step that makes several offers Remove; the body then reads “removed by”", async ({ app }) => {
      const page = await openMain(app, lang);
      const made = await threeInARow(page);
      const target = made.bodies.at(-1)!;
      const before = await documentFacts(page);
      await selectWholeBody(page, target);
      await openModify(page, "delete");
      await expect(page.getByTestId("delete-several-dialog")).toBeVisible();
      // The question names the bodies of the step and the one chosen, and "Remove" is the way to take only that one out.
      const dialog = page.getByRole("alertdialog").or(page.getByRole("dialog")).filter({ has: page.getByTestId("delete-several-dialog") });
      await expect(dialog).toContainText(word(lang, "removeButton"));
      // Cancel changes nothing.
      await dialog.getByRole("button", { name: lang === "en" ? "Cancel" : "Abbrechen" }).click();
      await expect(page.getByTestId("delete-several-dialog")).toHaveCount(0);
      expect(await documentFacts(page)).toBe(before);

      await selectWholeBody(page, target);
      await openModify(page, "delete");
      await expect(page.getByTestId("delete-several-dialog")).toBeVisible();
      await page.getByRole("button", { name: words[lang].removeButton, exact: true }).click();
      await expect(page.getByTestId("delete-several-dialog")).toHaveCount(0);
      await modelSettled(page);
      // One step "Remove"; the other two bodies stay, the pattern step stays in the timeline.
      expect((await stepTypes(page)).at(-1)).toBe("remove");
      expect((await bodies(page)).map((b) => b.id)).toEqual(made.bodies.filter((b) => b !== target));
      const remover = (await stepIds(page)).at(-1)!;
      await expect(bodyRow(page, target)).toContainText(`${words[lang].removedBy} ${await nameOfStep(page, remover)}`);
      // One Undo takes the step back and the body is there again.
      await undoKey(page);
      await modelSettled(page);
      expect(await documentFacts(page)).toBe(before);
      expect((await bodies(page)).map((b) => b.id)).toEqual(made.bodies);
      expect(app.errors).toEqual([]);
    });

    test("a body a combine used as its tool reads “used up by” in the tree", async ({ app }) => {
      const page = await openMain(app, lang);
      const a = await box(page, { w: 20, d: 20, h: 10 });
      const b = await box(page, { w: 10, d: 10, h: 10, x: 8 });
      await bodyShown(page, b.body);
      const combined = await must(page, "combine.create", { target: a.body, tools: [b.body], operation: "join" });
      await modelSettled(page);
      const step = await nameOfStep(page, combined.feature as string);
      await expect(bodyRow(page, b.body)).toContainText(`${words[lang].usedUpBy} ${step}`);
      await expect(bodyRow(page, a.body)).not.toContainText(word(lang, "usedUpBy"));
      expect(app.errors).toEqual([]);
    });
  });
}

// ---- a step on a body that an earlier step ended ----------------------------------------------------------------------------------------------

for (const lang of LANGS) {
  test(`a step whose body was removed before it shows the lost field with “removed by” and offers Choose again (${lang})`, async ({ app }) => {
    const page = await openMain(app, lang);
    const a = await oneBox(page);
    const edge = await edgeNameAt(page, [-5, -10, 10]);
    const made = await must(page, "fillet.create", { sets: [{ edges: [{ body: a, edge }], radius: mm(2) }] });
    await modelSettled(page);
    const removed = await must(page, "remove.create", { bodies: [a] });
    const fillet = made.feature as string;
    const remover = removed.feature as string;
    // The remove step moves in front of the fillet: the fillet works on a body that is gone at that point.
    const reloaded = await reloadChanged(app, lang, (doc) => {
      const i = doc.timeline.findIndex((f) => f.id === remover);
      const [step] = doc.timeline.splice(i, 1);
      doc.timeline.splice(doc.timeline.findIndex((f) => f.id === fillet), 0, step!);
    });
    const row = reloaded.getByTestId(`timeline-step-${fillet}`);
    await expect(row).toHaveAttribute("data-state", "error", { timeout: 30_000 });
    const removerName = await nameOfStep(reloaded, remover);
    // The menu of the red step offers to choose again.
    await row.click({ button: "right" });
    await expect(reloaded.getByTestId("edit-menu-repick")).toBeVisible();
    await reloaded.keyboard.press("Escape");
    // The dialog says which body is gone and which step took it away.
    await row.dblclick();
    await expect(reloaded.getByTestId("fillet-dialog")).toBeVisible({ timeout: 15_000 });
    const lost = reloaded.locator("[data-testid^='fillet-edges-'][data-lost]").first();
    await expect(lost).toBeVisible({ timeout: 20_000 });
    const said = lang === "en" ? `was removed by ${removerName}` : `wurde durch ${removerName} entfernt`;
    await expect(reloaded.getByTestId("fillet-hint")).toContainText(said);
    await expect(reloaded.locator("[data-testid^='fillet-edges-'][data-testid$='-repick']").first()).toBeVisible();
    await reloaded.getByTestId("fillet-cancel").click();
    expect(app.errors).toEqual([]);
  });
}

// ---- the arrows and rings of the move tool -------------------------------------------------------------------------------------------------------

interface HandleFacts {
  shown: boolean;
  data: { start: V3; offset: V3 } | null;
  ringsOpen: boolean;
}

/** The parts of a viewport pane the handle facts read. */
interface HandlePane {
  moveHandles: { data: { start: number[]; offset: number[] } | null; look(): { ringsOpen: boolean } };
  moveView: { group: { visible: boolean } };
}

/** What the 3D view draws for the move handles now: the group's visibility, the data it got and whether the rings are open. */
const handleFacts = (page: Page): Promise<HandleFacts> =>
  page.evaluate(() => {
    const pane = (window as unknown as { __halfcube: { viewport: { paneViewport(slot: number): HandlePane } } }).__halfcube.viewport.paneViewport(0);
    const data = pane.moveHandles.data;
    return { shown: pane.moveView.group.visible, data: data ? { start: [...data.start] as V3, offset: [...data.offset] as V3 } : null, ringsOpen: pane.moveHandles.look().ringsOpen };
  });

/** The page point of the pivot and the unit step on the screen along one world axis (0 = X, 1 = Y, 2 = Z). */
async function pivotAndAxis(page: Page, axis: 0 | 1 | 2): Promise<{ pivot: { x: number; y: number }; along: { x: number; y: number } }> {
  const facts = await handleFacts(page);
  expect(facts.data, "the view has the handles' data").not.toBeNull();
  const at = facts.data!.start.map((v, i) => v + facts.data!.offset[i]!) as V3;
  const next = [...at] as V3;
  next[axis] += 1;
  const [p, q] = [await clientNow(page, at), await clientNow(page, next)];
  const len = Math.hypot(q.x - p.x, q.y - p.y);
  return { pivot: p, along: { x: (q.x - p.x) / len, y: (q.y - p.y) / len } };
}

type Rgb = readonly [number, number, number];
/** The axis colours show as the dominant channel: red X, green Y, blue Z. */
const AXIS_PIXEL: ((c: Rgb) => boolean)[] = [(c) => c[0] - Math.max(c[1], c[2]) > 70, (c) => c[1] - Math.max(c[0], c[2]) > 35, (c) => c[2] - Math.max(c[0], c[1]) > 40];

/** How many pixels of the square around a page point have the colour of the axis. */
async function axisPixels(page: Page, at: { x: number; y: number }, axis: 0 | 1 | 2): Promise<number> {
  const half = 8;
  const png = await page.screenshot({ clip: { x: Math.round(at.x - half), y: Math.round(at.y - half), width: 2 * half, height: 2 * half } });
  const img = decodePng(png);
  let n = 0;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) if (AXIS_PIXEL[axis]!(pixelAt(img, x, y))) n++;
  return n;
}

const along = (p: { x: number; y: number }, u: { x: number; y: number }, px: number) => ({ x: p.x + u.x * px, y: p.y + u.y * px });

for (const lang of LANGS) {
  test.describe(`the handles of the move tool (${lang})`, () => {
    test("arrows are drawn in the axis colours, rings only after the pivot is touched, the X arrow changes only X, Esc takes a drag back", async ({ app }) => {
      const page = await openMain(app, lang);
      await oneBox(page);
      await modelSettled(page);
      await openModify(page, "move");
      await expect(page.getByTestId("move-dialog")).toBeVisible();
      await clickWorld(page, [0, 0, 10], "face");
      await expect(page.getByTestId("move-x")).toBeVisible();
      await page.getByTestId("move-y").fill("2*3");
      await expect.poll(async () => (await handleFacts(page)).shown).toBe(true);
      await idle(page);

      // Arrows: a stretch of each shaft is in the axis colour; with the dialog closed there is less of it (the body behind may have the hue too).
      const samples: { at: { x: number; y: number }; on: number }[] = [];
      for (const axis of [0, 1, 2] as const) {
        const { pivot, along: u } = await pivotAndAxis(page, axis);
        const at = along(pivot, u, 60);
        samples.push({ at, on: await axisPixels(page, at, axis) });
      }
      // Rings are closed until the pivot is touched.
      expect((await handleFacts(page)).ringsOpen).toBe(false);
      const { pivot } = await pivotAndAxis(page, 0);
      await page.mouse.move(pivot.x + 40, pivot.y + 40);
      await page.mouse.move(pivot.x, pivot.y, { steps: 4 });
      await expect.poll(async () => (await handleFacts(page)).ringsOpen).toBe(true);
      await page.mouse.move(pivot.x + 300, pivot.y - 200, { steps: 6 });

      // Drag the X arrow: only X changes; the formula in Y stays as typed.
      const x0 = await page.getByTestId("move-x").inputValue();
      const y0 = await page.getByTestId("move-y").inputValue();
      const z0 = await page.getByTestId("move-z").inputValue();
      expect(y0).toBe("2*3");
      const grip = await pivotAndAxis(page, 0);
      const from = along(grip.pivot, grip.along, 60);
      await page.mouse.move(from.x, from.y, { steps: 3 });
      await page.mouse.down();
      const to = along(from, grip.along, 40);
      await page.mouse.move(to.x, to.y, { steps: 8 });
      await expect.poll(() => page.getByTestId("move-x").inputValue()).not.toBe(x0);
      await page.mouse.up();
      await idle(page);
      const x1 = await page.getByTestId("move-x").inputValue();
      expect(x1).not.toBe(x0);
      expect(await page.getByTestId("move-y").inputValue(), "a formula in Y stays").toBe("2*3");
      expect(await page.getByTestId("move-z").inputValue()).toBe(z0);

      // Esc during a drag: the value is what it was before the drag; the drag ends, the dialog stays.
      const again = await pivotAndAxis(page, 0);
      const start = along(again.pivot, again.along, 60);
      await page.mouse.move(start.x, start.y, { steps: 3 });
      await page.mouse.down();
      const far = along(start, again.along, 50);
      await page.mouse.move(far.x, far.y, { steps: 8 });
      await expect.poll(() => page.getByTestId("move-x").inputValue()).not.toBe(x1);
      await page.keyboard.press("Escape");
      await expect.poll(() => page.getByTestId("move-x").inputValue()).toBe(x1);
      await page.mouse.up();
      expect(await page.getByTestId("move-x").inputValue()).toBe(x1);
      await expect(page.getByTestId("move-dialog")).toBeVisible();

      // Closing the dialog takes the handles away; the colours are gone from the same places.
      await page.getByTestId("move-cancel").click();
      await expect(page.getByTestId("move-dialog")).toHaveCount(0);
      await expect.poll(async () => (await handleFacts(page)).shown).toBe(false);
      await idle(page);
      for (const axis of [0, 1, 2] as const) {
        const off = await axisPixels(page, samples[axis]!.at, axis);
        expect(samples[axis]!.on, `the ${"XYZ"[axis]} arrow is drawn in its colour (${samples[axis]!.on} pixels with, ${off} without)`).toBeGreaterThan(off + 3);
      }
      expect(app.errors).toEqual([]);
    });
  });
}

// ---- Ctrl+C and Ctrl+V ------------------------------------------------------------------------------------------------------------------------

/** The status line's "Selection: ..." part of the footer. */
const footer = (page: Page) => page.locator("footer");

for (const lang of LANGS) {
  test.describe(`copy and paste (${lang})`, () => {
    test("a body copied and pasted on a hovered face makes one step; the copy is chosen and rests on the face; Ctrl+V in a field does nothing", async ({ app }) => {
      const page = await openMain(app, lang);
      const a = await box(page, { w: 20, d: 20, h: 10 });
      const b = await box(page, { w: 10, d: 10, h: 30, x: 40 });
      await bodyShown(page, a.body);
      await bodyShown(page, b.body);
      await frameRow(page, [-10, 0, 0], [45, 0, 0]);
      await modelSettled(page);
      await selectWholeBody(page, a.body);
      const stepsBefore = await stepTypes(page);
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press("Control+c");
      await expect(status(page)).not.toHaveText("");
      // Nothing changed by copying.
      expect(await stepTypes(page)).toEqual(stepsBefore);

      // The top face of the tall box, hovered; Ctrl+V.
      const top = await clientNow(page, [41, 1, 30]);
      await page.mouse.move(top.x - 30, top.y - 30);
      await page.mouse.move(top.x, top.y, { steps: 4 });
      await idle(page);
      await page.keyboard.press("Control+v");
      await expect.poll(async () => (await stepTypes(page)).length).toBe(stepsBefore.length + 1);
      await modelSettled(page);
      expect((await stepTypes(page)).at(-1)).toBe("move");
      const all = await bodies(page);
      expect(all).toHaveLength(3);
      const copy = all.find((x) => x.id !== a.body && x.id !== b.body)!;
      // It sits on the face: its lowest side lies at z = 30, its centre over the point the pointer was on, its size is the original's.
      expect(Math.abs(copy.bbox.min.z - 30)).toBeLessThan(0.05);
      expect(copy.volume).toBeCloseTo(4000, 0);
      expect(Math.abs((copy.bbox.min.x + copy.bbox.max.x) / 2 - 41)).toBeLessThan(2);
      // The copy is the chosen body, and the view marks the face it went to.
      const name = (await snapshot(page)).components.flatMap((c) => c.bodies).find((x) => x.id === copy.id)!.name;
      await expect(footer(page)).toContainText(name);
      expect(
        await page.evaluate(() => (window as unknown as { __halfcube: { viewport: { paneViewport(slot: number): { pasteTarget: { kind: string } | null } } } }).__halfcube.viewport.paneViewport(0).pasteTarget?.kind ?? null),
        "the target face is marked in the view",
      ).toBe("face");

      // Undo takes exactly the paste back.
      await undoKey(page);
      await modelSettled(page);
      expect(await stepTypes(page)).toEqual(stepsBefore);
      expect(await bodies(page)).toHaveLength(2);

      // In a text field Ctrl+V pastes text, never a body: the step rename field of the timeline.
      const first = (await stepIds(page))[0]!;
      await page.getByTestId(`timeline-step-${first}`).focus();
      await page.keyboard.press("F2");
      const rename = page.getByTestId("timeline-rename");
      await expect(rename).toBeFocused();
      await page.mouse.move(top.x, top.y, { steps: 3 });
      await rename.focus();
      await page.keyboard.press("Control+v");
      expect(await stepTypes(page)).toEqual(stepsBefore);
      expect(await bodies(page)).toHaveLength(2);
      await page.keyboard.press("Escape");
      expect(app.errors).toEqual([]);
    });

    test("in an open sketch Ctrl+C with a dimension among the chosen things copies the elements, Ctrl+V puts them in", async ({ app }) => {
      const page = await openMain(app, lang);
      await openSketchOnPlane(page, "xy");
      await drawPlate(page);
      const view = await readSketch(page);
      expect(view.lines).toHaveLength(4);
      const chosen = [...view.lines.map((l) => l.id), view.dimensions[0]!.id];
      await selectIds(page, chosen);
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press("Control+c");
      await expect(status(page)).not.toHaveText("");
      // Pointer in the sketch, far from the rectangle: paste.
      const at = await sketchPoint(page, 100, 20);
      await page.mouse.move(at.x - 20, at.y - 20);
      await page.mouse.move(at.x, at.y, { steps: 4 });
      await page.keyboard.press("Control+v");
      await expect.poll(async () => (await readSketch(page)).lines.length).toBe(8);
      // One Undo of the sketch takes the paste back.
      await undoKey(page);
      await expect.poll(async () => (await readSketch(page)).lines.length).toBe(4);
      expect(app.errors).toEqual([]);
    });
  });
}

// ---- the combine tool at the rollback marker, its operation names ----------------------------------------------------------------------

for (const lang of LANGS) {
  test.describe(`combine (${lang})`, () => {
    test("OK stays locked while a later step still needs a tool that this step would use up; “keep tool bodies” lifts it; the operations carry their names", async ({ app }) => {
      const page = await openMain(app, lang);
      await box(page, { w: 20, d: 20, h: 10 });
      const b = await box(page, { w: 10, d: 10, h: 10, x: 8 });
      await bodyShown(page, b.body);
      // A later step uses the tool body b.
      const moved = await must(page, "move.create", { objects: [b.body], kind: "translate", x: mm(5), y: mm(0), z: mm(0) });
      await must(page, "timeline.rollTo", { before: moved.feature });
      await modelSettled(page);
      await lookFrom(page, [4, 0, 5], FRONT_RIGHT, 95);
      await openModify(page, "combine");
      await expect(page.getByTestId("combine-dialog")).toBeVisible();
      for (const [op, name] of [["join", word(lang, "combineJoin")], ["cut", word(lang, "combineCut")], ["intersect", word(lang, "combineIntersect")]] as const) {
        await expect(page.getByTestId(`combine-${op}`)).toHaveText(name);
      }
      await clickWorld(page, [-5, 0, 10], "face");
      await clickWorld(page, [11, 0, 10], "face");
      const stepName = (await snapshot(page)).timeline.find((f) => f.id === moved.feature)!.name as string;
      await expect(page.getByTestId("combine-hint")).toHaveAttribute("data-invalid", /.*/);
      await expect(page.getByTestId("combine-hint")).toContainText(stepName);
      await expect(page.getByTestId("combine-ok")).toBeDisabled();
      // Keeping the tool bodies is the way out.
      await page.getByTestId("combine-keep-tools").click();
      await expect(page.getByTestId("combine-ok")).toBeEnabled({ timeout: 20_000 });
      await page.getByTestId("combine-keep-tools").click();
      await expect(page.getByTestId("combine-ok")).toBeDisabled();
      await page.getByTestId("combine-cancel").click();
      expect((await stepTypes(page)).filter((x) => x === "combine")).toHaveLength(0);
      expect(app.errors).toEqual([]);
    });

    test("the labels of the pick fields are shown whole and do not run into their buttons", async ({ app }) => {
      const page = await openMain(app, lang);
      await box(page, { w: 20, d: 20, h: 10 });
      await box(page, { w: 10, d: 10, h: 10, x: 8 });
      await lookFrom(page, [4, 0, 5], FRONT_RIGHT, 95);
      await modelSettled(page);
      await openModify(page, "combine");
      await clickWorld(page, [-5, 0, 10], "face");
      await clickWorld(page, [11, 0, 10], "face");
      for (const id of ["combine-target", "combine-tools"]) {
        const facts = await page.getByTestId("combine-panel").locator(`[data-testid=${id}]`).evaluate((btn) => {
          const row = btn.closest("div")!.parentElement!;
          const label = [...row.querySelectorAll("*")].find((e) => e.children.length === 0 && e !== btn && !btn.contains(e) && (e.textContent ?? "").length > 0) as HTMLElement;
          const range = document.createRange();
          range.selectNodeContents(label);
          return { text: range.getBoundingClientRect().right, box: label.getBoundingClientRect().right, button: btn.getBoundingClientRect().left };
        });
        expect(facts.text, `${id}: the label's text ends inside its box`).toBeLessThanOrEqual(facts.box + 0.5);
        expect(facts.text, `${id}: the label's text ends before its button`).toBeLessThanOrEqual(facts.button);
      }
    });
  });
}

// ---- chamfer on the edge of a hole, split face on a body of two parts ----------------------------------------------------------------------

for (const lang of LANGS) {
  test.describe(`edges of a hole and bodies of two parts (${lang})`, () => {
    test("a chamfer on the edge of a hole cuts a cone into the plate", async ({ app }) => {
      const page = await openMain(app, lang);
      const plate = await box(page, { w: 30, d: 30, h: 10 });
      const pin = await must(page, "cylinder.create", { plane: "xy", diameter: mm(12), height: mm(20) });
      await bodyShown(page, pin.body as string);
      await must(page, "combine.create", { target: plate.body, tools: [pin.body], operation: "cut" });
      await modelSettled(page);
      await lookFrom(page, [0, 0, 5], FRONT_RIGHT, 90);
      const before = (await bodies(page))[0]!;
      near(before.volume, 9000 - Math.PI * 36 * 10, 1);
      await openModify(page, "chamfer");
      await clickWorld(page, [6 * Math.SQRT1_2, 6 * Math.SQRT1_2, 10], "edge");
      await page.locator("[data-testid^='chamfer-distance-']").first().fill("1");
      await expect(page.getByTestId("chamfer-ok")).toBeEnabled({ timeout: 20_000 });
      await page.getByTestId("chamfer-ok").click();
      await expect(page.getByTestId("chamfer-dialog")).toHaveCount(0, { timeout: 30_000 });
      await modelSettled(page);
      const after = (await bodies(page))[0]!;
      expect(after.faces).toBe(before.faces + 1);
      // A ring of 1 x 1 mm cross-section triangle around a circle of radius 6 (centre of the triangle at about 6.33 mm).
      near(before.volume - after.volume, 0.5 * 1 * 1 * 2 * Math.PI * (6 + 1 / 3), 1);
      expect((await stepTypes(page)).at(-1)).toBe("chamfer");
      expect(app.errors).toEqual([]);
    });

    test("a face of a body of two parts can be split along a plane", async ({ app }) => {
      const page = await openMain(app, lang);
      const slab = await box(page, { w: 40, d: 20, h: 10 });
      const cutter = await box(page, { w: 4, d: 30, h: 30 });
      await bodyShown(page, cutter.body);
      await must(page, "combine.create", { target: slab.body, tools: [cutter.body], operation: "cut" });
      await modelSettled(page);
      const before = (await bodies(page))[0]!;
      near(before.volume, 8000 - 4 * 20 * 10, 0.5);
      await must(page, "constructionPlane.create", { kind: "offset", plane: { kind: "originPlane", plane: "yz" }, distance: mm(-10) });
      await lookFrom(page, [0, 0, 5], FRONT_RIGHT, 120);
      await openModify(page, "splitFace");
      await expect(page.getByTestId("splitFace-dialog")).toBeVisible();
      await clickWorld(page, [-15, 3, 10], "face");
      await page.getByTestId("splitFace-tool").click();
      await clickWorld(page, await scanFor(page, "construction", planeCandidates(-10)), "construction");
      await expect(page.getByTestId("splitFace-ok")).toBeEnabled({ timeout: 20_000 });
      await page.getByTestId("splitFace-ok").click();
      await expect(page.getByTestId("splitFace-dialog")).toHaveCount(0, { timeout: 30_000 });
      await modelSettled(page);
      const after = await bodies(page);
      expect(after).toHaveLength(1);
      expect(after[0]!.faces).toBe(before.faces + 1);
      near(after[0]!.volume, before.volume, 0.01);
      expect((await stepTypes(page)).at(-1)).toBe("splitFace");
      expect(app.errors).toEqual([]);
    });
  });
}

const near = (value: number, expected: number, tolerance = 0.5): void => {
  expect(Math.abs(value - expected), `${value} is not ${expected} (tolerance ${tolerance})`).toBeLessThanOrEqual(tolerance);
};
