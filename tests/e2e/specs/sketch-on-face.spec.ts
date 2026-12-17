// A sketch on a flat body face, through the real window and the real engine: "Sketch" asks for a plane or a flat face and a click on
// the top of a box starts the sketch there (the view turns to the face, the grid lies on it, the face's edges are projected geometry);
// a circle drawn there and extruded joins the box to ONE body; a curved face is refused with the reason and the choice stays open; one
// selected flat face starts the sketch at once while a click on a face without "Sketch" never does; the plane of an existing sketch is
// chosen again from the menu of the tree and of the timeline (one undo step, the 2D geometry stays); a sketch that lost its face says
// why and its double-click asks for a new one; a saved file with a face sketch reopens; a sketch on a face opens in a fitting view of
// a multiple-view layout; nothing moves when the hint or a message appears. Runs in the Electron program (native engine).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { test as filesTest } from "../support/files.ts";
import { cameraPose, cameraSettled, clickAt, clientAt, clientNow, committed, committedBodies, faceUnder, homePose, openWith, readModel, readSketch, sketchPoint, sketchSettled, topOf, type Hooks } from "../support/faces.ts";
import { expectNothingMoved, expectTipInsideWindow, snapshot, tipBoxOf, type Targets } from "../support/layout.ts";
import { decodePng, pixelAt } from "../support/png.ts";
import { disc, document as sampleDocument, faceDisc, faceSketchDocument, mmQ, rectangle } from "../../fixtures/engine/cases.ts";
import type { HalfCubeDocument, SketchData } from "../../../app/src/document/types.ts";


/** Where the pictures of the feature are written when a run asks for them (a folder outside the repository). */
const SHOT_DIR = process.env.HALFCUBE_E2E_SHOT_DIR;
async function shoot(page: Page, name: string): Promise<void> {
  const body = await page.screenshot();
  await test.info().attach(name, { body, contentType: "image/png" });
  if (SHOT_DIR) {
    mkdirSync(SHOT_DIR, { recursive: true });
    writeFileSync(join(SHOT_DIR, `${name}.png`), body);
  }
}

const BOX_VOLUME = 60 * 40 * 10;
const TEXT = {
  en: { pickHint: "Choose a plane or a flat face for the sketch", notPlanar: "This face is not flat. Sketches only work on flat faces.", repickHint: (name: string) => `Choose a new face for ${name}`, onFace: "on face of Körper1", faceLabel: "Face of Körper1" },
  de: { pickHint: "Wähle eine Ebene oder eine ebene Fläche für die Skizze", notPlanar: "Diese Fläche ist nicht eben. Skizzen gehen nur auf ebenen Flächen.", repickHint: (name: string) => `Neue Fläche für ${name} wählen`, onFace: "auf Fläche von Körper1", faceLabel: "Fläche von Körper1" },
} as const;

/** The 60 x 40 x 10 box and the page point of its top face; the face under that point is checked to be the top face. */
async function boxTop(page: Page): Promise<{ x: number; y: number }> {
  const box = await committed(page);
  expect(box.volume).toBeCloseTo(BOX_VOLUME, 3);
  const top = await clientAt(page, topOf(box));
  expect(await faceUnder(page, top)).toMatchObject({ kind: "face", body: "b1", name: "f2:end", surface: "plane" });
  return top;
}

/** "Sketch", then a click on the top of the box: the sketch is open on that face and its view has stopped moving. */
async function startOnTop(page: Page): Promise<void> {
  const top = await boxTop(page);
  await page.getByTestId("tool-sketch").click();
  await expect(page.getByTestId("pick-plane-hint")).toBeVisible();
  await clickAt(page, top);
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("pick-plane-hint")).toHaveCount(0);
  await sketchSettled(page);
}

const sketchPlaneOf = async (page: Page, id: string) => (await readModel(page)).sketchPlanes[id];

/** The sketch step of a document and its circles, as the document stores them. */
const documentSketch = (page: Page, id: string): Promise<{ circles: { id: string; radius: number }[]; points: unknown[] } | null> =>
  page.evaluate((sketchId) => {
    type Model = { document: { getSnapshot(): { timeline: { id: string; type: string; sketch?: { circles: { id: string; radius: number }[]; points: unknown[] } }[] } } };
    const model = (window as unknown as Hooks).__halfcube!.model as Model;
    return model.document.getSnapshot().timeline.find((f) => f.id === sketchId)?.sketch ?? null;
  }, id);

/** The failed marks of the tree and the timeline for a step. */
async function expectFailedStep(page: Page, id: string): Promise<void> {
  await expect(page.getByTestId(`timeline-step-${id}`)).toHaveAttribute("aria-label", /failed/i, { timeout: 30_000 });
  await expect(page.getByTestId(`tree-row-sketch:${id}`).getByTestId("step-failed-mark")).toBeVisible();
}

// ---- starting a sketch on a face -------------------------------------------------------------------------------------------------

test("Sketch, then a click on the top of a box: the sketch opens on that face, the view looks at it, its four edges are projected geometry and the grid lies on it", async ({ app }) => {
  const page = await openWith(app, sampleDocument(rectangle(3)));
  const top = await boxTop(page);
  const stepsBefore = (await readModel(page)).types;

  await page.getByTestId("tool-sketch").click();
  await expect(page.getByTestId("pick-plane-hint")).toContainText(TEXT.en.pickHint);
  await expect(page.getByTestId("pick-plane-hint")).toContainText("Esc");
  // Choosing starts no sketch by itself.
  expect((await readModel(page)).types).toEqual(stepsBefore);
  await expect(page.getByTestId("sketch-palette")).toHaveCount(0);
  await clickAt(page, top);

  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("pick-plane-hint")).toHaveCount(0);
  await sketchSettled(page);
  await expect(page.getByTestId("context-plane")).toContainText(TEXT.en.onFace);
  await expect(page.getByTestId("sketch-palette").getByText(TEXT.en.faceLabel, { exact: true })).toBeVisible();

  // The document: a new sketch step on the face "f2:end" of the body "b1" (a bodyFace plane, not an origin plane).
  const model = await readModel(page);
  expect(model.types).toEqual([...stepsBefore, "sketch"]);
  const added = model.ids.at(-1)!;
  expect(await sketchPlaneOf(page, added)).toMatchObject({ kind: "bodyFace", face: { body: "b1", face: "f2:end" } });

  // The view looks straight at the face from outside: the eye stands above the target, on the face's normal (+Z).
  const pose = await cameraPose(page);
  expect(Math.hypot(pose.eye[0] - pose.target[0], pose.eye[1] - pose.target[1])).toBeLessThan(1e-3);
  expect(pose.eye[2]).toBeGreaterThan(pose.target[2] + 1);

  // The four edges of the face are there as fixed geometry: four corners and four lines, in the sketch's own coordinates (the box's
  // 60 x 40 face), and the frame lies on the face at z = 10 with its normal along +Z.
  const view = await readSketch(page);
  expect(view.plane.kind).toBe("bodyFace");
  expect(view.frame.origin.z).toBeCloseTo(10, 6);
  expect(view.frame.normal).toMatchObject({ x: expect.closeTo(0, 6), y: expect.closeTo(0, 6), z: expect.closeTo(1, 6) });
  const projected = view.projected!;
  expect(projected).toBeTruthy();
  expect(projected.lines).toHaveLength(4);
  expect(projected.circles).toHaveLength(0);
  const corners = projected.points.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).sort();
  expect(corners).toEqual(["0,0", "0,40", "60,0", "60,40"]);
  // Every projected line joins two of those corners, and the sketch's own geometry is still empty.
  for (const l of projected.lines) {
    expect(projected.points.some((p) => p.id === l.p1)).toBe(true);
    expect(projected.points.some((p) => p.id === l.p2)).toBe(true);
  }
  expect(view.lines).toHaveLength(0);
  expect(view.circles).toHaveLength(0);
  // The frame's axes map to the screen: u (x) to the right, v (y) upwards, the face fills the middle of the view.
  const o = await sketchPoint(page, 0, 0);
  const x = await sketchPoint(page, 60, 0);
  const y = await sketchPoint(page, 0, 40);
  expect(x.x).toBeGreaterThan(o.x + 50);
  expect(Math.abs(x.y - o.y)).toBeLessThan(2);
  expect(y.y).toBeLessThan(o.y - 30);
  expect(Math.abs(y.x - o.x)).toBeLessThan(2);
  await shoot(page, "face-sketch-light");
  expect(app.errors).toEqual([]);
});

test("the palette checkbox Projected geometry hides the edges of the face and their corners from the view and from picking, and shows them again; the sketch stays as it is", async ({ app }) => {
  const page = await openWith(app, sampleDocument(rectangle(3)));
  await startOnTop(page);
  type Hit = { kind: string; id?: string } | null;
  type LayerHook = { toScreen(u: number, v: number): { x: number; y: number }; pick(x: number, y: number): Hit; hiddenIds(): ReadonlySet<string> };
  /** What the sketch layer picks at a sketch point (the call the tools make), and the ids it leaves out of the view now. */
  const pickAt = (u: number, v: number): Promise<Hit> =>
    page.evaluate(
      ([a, b]) => {
        const layer = (window as unknown as { __halfcube: { layer: LayerHook } }).__halfcube.layer;
        const s = layer.toScreen(a, b);
        const hit = layer.pick(s.x, s.y);
        return hit ? (JSON.parse(JSON.stringify(hit)) as Hit) : null;
      },
      [u, v] as const,
    );
  const hidden = (): Promise<string[]> => page.evaluate(() => [...(window as unknown as { __halfcube: { layer: LayerHook } }).__halfcube.layer.hiddenIds()].sort());
  const projected = (await readSketch(page)).projected!;
  const stepsBefore = (await readModel(page)).types;
  const box = page.getByTestId("show-projected");
  await expect(box).toBeChecked();

  // On: the bottom edge and a corner are picked as projected geometry.
  expect(await hidden()).toEqual([]);
  expect(await pickAt(30, 0)).toMatchObject({ kind: "line" });
  expect((await pickAt(30, 0))?.id).toMatch(/^@edge:/);
  expect((await pickAt(60, 40))?.id).toMatch(/^@vertex:/);

  // Off: every edge and corner of the face is left out; the same points pick nothing of it (the axes and the origin are no projected geometry).
  await box.uncheck();
  await expect.poll(async () => (await hidden()).length).toBe(projected.lines.length + projected.points.length);
  expect((await hidden()).every((id) => id.startsWith("@"))).toBe(true);
  expect(await pickAt(30, 0)).toMatchObject({ kind: "axis" });
  expect(await pickAt(60, 40)).toBeNull();
  expect(await pickAt(30, 40)).toBeNull();
  // Nothing of it changed: the projected geometry of the sketch and the steps of the document are the same.
  expect((await readSketch(page)).projected).toEqual(projected);
  expect((await readModel(page)).types).toEqual(stepsBefore);

  // On again.
  await box.check();
  await expect.poll(async () => (await hidden()).length).toBe(0);
  expect((await pickAt(60, 40))?.id).toMatch(/^@vertex:/);
  expect((await readModel(page)).types).toEqual(stepsBefore);
  expect(app.errors).toEqual([]);
});

test("the grid is drawn on the face the sketch lies on, in front of the face, and a click on a face without Sketch starts nothing", async ({ app }) => {
  const page = await openWith(app, sampleDocument(rectangle(3)));
  // Nothing chosen: a click on the top face selects it and starts no sketch, no hint, no step.
  const top = await boxTop(page);
  await clickAt(page, top);
  await expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcube!.viewport!.getSelection())).toEqual([{ kind: "face", bodyId: "b1", faceId: expect.any(Number) }]);
  await expect(page.getByTestId("sketch-palette")).toHaveCount(0);
  await expect(page.getByTestId("pick-plane-hint")).toHaveCount(0);
  expect((await readModel(page)).types).toEqual(["sketch", "extrude"]);
  // Same with a double click.
  await page.mouse.dblclick(top.x, top.y);
  await page.mouse.move(2, 2);
  await expect(page.getByTestId("sketch-palette")).toHaveCount(0);
  expect((await readModel(page)).types).toEqual(["sketch", "extrude"]);
  // Deselect (empty click away from the box), then start through the toolbar.
  await page.keyboard.press("Escape");
  await expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcube!.viewport!.getSelection().length)).toBe(0);
  await startOnTop(page);

  // The face of the box is one flat colour; the grid draws its lines in front of it. Inside the face (away from every edge) the pixels
  // must vary with the grid on and be one colour with the grid off.
  const inkInsideFace = async (): Promise<number> => {
    const corner = await sketchPoint(page, 10, 10);
    const far = await sketchPoint(page, 50, 30);
    const host = page.getByTestId("viewport-host");
    const box = (await host.boundingBox())!;
    const image = decodePng(await host.screenshot({ animations: "disabled" }));
    const scale = image.width / box.width;
    const base = pixelAt(image, (corner.x - box.x) * scale + 2, (corner.y - box.y) * scale - 2);
    let worst = 0;
    // A scan along the middle of the face, between the inner corners: every grid line it crosses shows up as a deviation.
    const row = (corner.y + far.y) / 2;
    for (let px = corner.x; px < far.x; px += 1 / scale) {
      const p = pixelAt(image, (px - box.x) * scale, (row - box.y) * scale);
      worst = Math.max(worst, Math.abs(p[0] - base[0]), Math.abs(p[1] - base[1]), Math.abs(p[2] - base[2]));
    }
    return worst;
  };
  const gridButton = page.getByTestId("nav-grid");
  if ((await gridButton.getAttribute("aria-pressed")) !== "true") await gridButton.click();
  await expect(gridButton).toHaveAttribute("aria-pressed", "true");
  await expect.poll(inkInsideFace, { message: "the grid lines are visible on the face" }).toBeGreaterThan(6);
  await gridButton.click();
  await expect(gridButton).toHaveAttribute("aria-pressed", "false");
  await expect.poll(inkInsideFace, { message: "without the grid the face is one colour" }).toBeLessThanOrEqual(3);
  expect(app.errors).toEqual([]);
});

test("a circle drawn on the face and extruded joins the box: still one body, volume of the box plus the cylinder", async ({ app }) => {
  const page = await openWith(app, sampleDocument(rectangle(3)));
  await startOnTop(page);
  // Draw with the mouse: the centre in the middle of the face, a diameter of 20 mm typed.
  await page.getByTestId("tool-circle").click();
  await clickAt(page, await sketchPoint(page, 30, 20));
  await page.keyboard.press("2");
  await page.keyboard.type("0");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readSketch(page)).circles.length).toBe(1);
  await page.keyboard.press("Escape");
  const circle = (await readSketch(page)).circles[0]!;
  expect(circle.radius).toBeCloseTo(10, 6);
  // The edges of the face stay the way they were: not dragged, not removed.
  expect((await readSketch(page)).projected!.lines).toHaveLength(4);

  await page.keyboard.press("e");
  await expect(page.getByTestId("failure-dialog")).toHaveCount(0);
  await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
  // Two areas are there (the disc, and the face with the disc cut out), so E asks which one; the disc is chosen.
  await expect(page.getByTestId("pick-profile-hint")).toBeVisible({ timeout: 15_000 });
  await cameraSettled(page);
  const disc = await clientNow(page, [30, 20, 10]);
  await expect.poll(() => page.evaluate(({ x, y }) => (window as unknown as Hooks).__halfcube!.viewport!.pick(x, y)?.ref.kind ?? "nothing", disc)).toBe("profile");
  await clickAt(page, disc);
  const dialog = page.getByTestId("extrude-dialog");
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("extrude-distance")).toHaveValue("10");
  // A sketch on a face joins to that face's body by default.
  await expect(page.getByTestId("extrude-join")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("extrude-target-b1")).toHaveAttribute("aria-checked", "true");
  await expect
    .poll(async () => (await readModel(page)).bodies.find((b) => b.preview)?.volume ?? -1, { message: "the preview is box plus cylinder", timeout: 20_000 })
    .toBeCloseTo(BOX_VOLUME + Math.PI * 10 * 10 * 10, 2);
  await page.getByTestId("extrude-ok").click();
  await expect(dialog).toHaveCount(0);

  await expect.poll(async () => (await readModel(page)).types).toEqual(["sketch", "extrude", "sketch", "extrude"]);
  await expect.poll(async () => (await committedBodies(page)).length).toBe(1);
  await expect.poll(async () => (await committed(page))?.volume, { message: "the committed body is box plus cylinder" }).toBeCloseTo(BOX_VOLUME + Math.PI * 100 * 10, 2);
  const joined = await committed(page);
  expect(joined.bbox.max.z).toBeCloseTo(20, 6);
  expect((await readModel(page)).documentBodies).toEqual(["b1"]);
  // One undo step takes the extrusion away; the box and the sketch stay.
  await page.getByTestId("undo").click();
  await expect.poll(async () => (await readModel(page)).types).toEqual(["sketch", "extrude", "sketch"]);
  await expect.poll(async () => (await committed(page))?.volume).toBeCloseTo(BOX_VOLUME, 3);
  expect(app.errors).toEqual([]);
});

test("Finish sketch, then Extrude and a click on the circle: joins the box into one body (the route through the toolbar)", async ({ app }) => {
  const page = await openWith(app, sampleDocument(rectangle(3)));
  await startOnTop(page);
  const added = await page.evaluate(() => (window as unknown as Hooks).__halfcube!.editor!.addCircle({ x: 30, y: 20 }, { value: 20, unit: "mm" }));
  expect(added.ok).toBe(true);
  await expect.poll(async () => (await readSketch(page)).circles.length).toBe(1);
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
  await page.getByTestId("tool-extrude").click();
  await expect(page.getByTestId("pick-profile-hint")).toBeVisible();
  // The middle of the circle, seen from where the camera stands now.
  const centre = await clientNow(page, [30, 20, 10]);
  await clickAt(page, centre);
  const dialog = page.getByTestId("extrude-dialog");
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("extrude-join")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("extrude-target-b1")).toHaveAttribute("aria-checked", "true");
  await page.getByTestId("extrude-distance").fill("4");
  await expect
    .poll(async () => (await readModel(page)).bodies.find((b) => b.preview)?.volume ?? -1, { message: "the preview is box plus cylinder", timeout: 20_000 })
    .toBeCloseTo(BOX_VOLUME + Math.PI * 100 * 4, 2);
  await page.getByTestId("extrude-distance").press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => (await readModel(page)).types).toEqual(["sketch", "extrude", "sketch", "extrude"]);
  await expect.poll(async () => (await committed(page))?.volume, { message: "the committed body is box plus cylinder" }).toBeCloseTo(BOX_VOLUME + Math.PI * 100 * 4, 2);
  expect(await committedBodies(page)).toHaveLength(1);
  expect((await readModel(page)).documentBodies).toEqual(["b1"]);
  expect((await committed(page)).bbox.max.z).toBeCloseTo(14, 6);
  expect(app.errors).toEqual([]);
});

// ---- an area of a face sketch against the face it lies on (owner's report 2026-11-30: a circle on the top face extruded the whole face) ----
//
// The cause was the route "click into the circle first, then E or Extrude": while selecting, a click there selected the top face of the box
// (the areas of finished sketches were not pickable outside the command), and E then extruded that whole face. Now an area of a shown
// sketch is hovered and selected like in the command: it lies on top of the face, so it wins; outside every area the face is what a click
// takes. Every route below uses the real mouse on real screen points; the circle has radius 5 at (20, 20) on the 60 x 40 top face.

const DISC_AREA = Math.PI * 5 * 5;
type Ref = { kind: string; bodyId?: string; faceId?: number; sketchId?: string; regionId?: string };
const hoverNow = (page: Page): Promise<Ref | null> => page.evaluate(() => (window as unknown as Hooks).__halfcube!.viewport!.getHover());
const selectionNow = (page: Page): Promise<Ref[]> => page.evaluate(() => (window as unknown as Hooks).__halfcube!.viewport!.getSelection());
const extrudeInput = (page: Page): Promise<{ phase: string; profile: { sketchId: string; regionId: string } | null; face: unknown } | null> =>
  page.evaluate(() => {
    type Command = { getState(): { phase: string; profile: { sketchId: string; regionId: string } | null; face: unknown } };
    const s = (window as unknown as { __halfcube: { extrude: Command | null } }).__halfcube.extrude?.getState();
    return s ? { phase: s.phase, profile: s.profile, face: s.face } : null;
  });

/** Moves the real mouse onto a page point and waits until the view highlights something there; returns what it highlights. */
async function hoverAt(page: Page, p: { x: number; y: number }): Promise<Ref> {
  await page.mouse.move(p.x - 30, p.y - 20);
  await page.mouse.move(p.x, p.y, { steps: 5 });
  await expect.poll(() => hoverNow(page), { message: "something is highlighted under the pointer" }).not.toBeNull();
  return (await hoverNow(page))!;
}

/** The hover highlight shows exactly what the click then takes: hover, press and release at the same point, the selection is that thing. */
async function hoverAndSelect(page: Page, p: { x: number; y: number }): Promise<Ref> {
  const hovered = await hoverAt(page, p);
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(() => selectionNow(page)).toEqual([hovered]);
  await page.mouse.move(2, 2);
  return hovered;
}

/** The preview body of the running extrusion has the volume, OK commits it: one body, that volume. */
async function confirmVolume(page: Page, volume: number): Promise<void> {
  await expect(page.getByTestId("extrude-join")).toHaveAttribute("aria-checked", "true");
  await expect.poll(async () => (await readModel(page)).bodies.find((b) => b.preview)?.volume ?? -1, { message: "the preview volume", timeout: 20_000 }).toBeCloseTo(volume, 2);
  await page.getByTestId("extrude-ok").click();
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
  await expect.poll(async () => (await committed(page))?.volume, { message: "the committed volume" }).toBeCloseTo(volume, 2);
  expect(await committedBodies(page)).toHaveLength(1);
}

const isDisc = (r: Ref | null): boolean => r?.kind === "profile" && r.sketchId === "f5" && r.regionId === "c5";
const isRing = (r: Ref | null): boolean => r?.kind === "profile" && r.sketchId === "f5" && r.regionId !== "c5";

test("a click into the circle on the face selects the circle's area, not the face; E then extrudes only the circle and joins it (start view)", async ({ app }) => {
  const page = await openWith(app, faceSketchDocument(faceDisc()));
  const centre = await clientAt(page, [20, 20, 10]);
  expect(isDisc(await hoverAndSelect(page, centre))).toBe(true);
  await expect(page.getByTestId("status-selection")).toContainText(/Area \d · Skizze2/);
  await page.keyboard.press("e");
  await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
  expect(await extrudeInput(page)).toMatchObject({ phase: "dialog", profile: { sketchId: "f5", regionId: "c5" }, face: null });
  // The chosen area stays marked while the dialog is open.
  expect((await selectionNow(page)).map(isDisc)).toEqual([true]);
  await confirmVolume(page, BOX_VOLUME + DISC_AREA * 10);
  expect((await committed(page)).bbox.max.z).toBeCloseTo(20, 6);
  expect(app.errors).toEqual([]);
});

test("the circle drawn with the mouse, Finish sketch, a click into the circle in the face view, then Extrude in the toolbar: only the circle", async ({ app }) => {
  const page = await openWith(app, sampleDocument(rectangle(3)));
  await startOnTop(page);
  await page.getByTestId("tool-circle").click();
  await clickAt(page, await sketchPoint(page, 30, 20));
  await page.keyboard.press("2");
  await page.keyboard.type("0");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readSketch(page)).circles.length).toBe(1);
  await page.keyboard.press("Escape");
  const sketchId = (await readModel(page)).ids.at(-1)!;
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
  // The camera still looks straight down on the face.
  const pose = await cameraPose(page);
  expect(Math.hypot(pose.eye[0] - pose.target[0], pose.eye[1] - pose.target[1])).toBeLessThan(1e-3);
  const hovered = await hoverAndSelect(page, await clientNow(page, [30, 20, 10]));
  expect(hovered).toMatchObject({ kind: "profile", sketchId });
  await page.getByTestId("tool-extrude").click();
  await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
  expect((await extrudeInput(page))!.profile).toEqual({ sketchId, regionId: hovered.regionId });
  await confirmVolume(page, BOX_VOLUME + Math.PI * 10 * 10 * 10);
  expect(app.errors).toEqual([]);
});

test("E in the sketch and at once a mouse click into the circle (no waiting for the camera): only the circle joins the box", async ({ app }) => {
  const page = await openWith(app, sampleDocument(rectangle(3)));
  await startOnTop(page);
  await page.getByTestId("tool-circle").click();
  await clickAt(page, await sketchPoint(page, 30, 20));
  await page.keyboard.press("2");
  await page.keyboard.type("0");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readSketch(page)).circles.length).toBe(1);
  await page.keyboard.press("Escape");
  await page.keyboard.press("e");
  await expect(page.getByTestId("pick-profile-hint")).toBeVisible({ timeout: 15_000 });
  await clickAt(page, await clientNow(page, [30, 20, 10]));
  await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
  expect((await extrudeInput(page))!.face).toBeNull();
  expect((await extrudeInput(page))!.profile?.regionId).toMatch(/^c/);
  await confirmVolume(page, BOX_VOLUME + Math.PI * 10 * 10 * 10);
  expect(app.errors).toEqual([]);
});

test("the circle's line selected first, then E: the command asks (two areas), and a click into the circle takes only the circle", async ({ app }) => {
  const page = await openWith(app, faceSketchDocument(faceDisc()));
  const rim = await clientAt(page, [25, 20, 10]);
  expect(await hoverAndSelect(page, rim)).toMatchObject({ kind: "sketch", sketchId: "f5" });
  await page.keyboard.press("e");
  await expect(page.getByTestId("pick-profile-hint")).toBeVisible({ timeout: 15_000 });
  const centre = await clientNow(page, [20, 20, 10]);
  expect(isDisc(await hoverAt(page, centre))).toBe(true);
  await clickAt(page, centre);
  await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
  expect((await extrudeInput(page))!.profile).toEqual({ sketchId: "f5", regionId: "c5" });
  await confirmVolume(page, BOX_VOLUME + DISC_AREA * 10);
  expect(app.errors).toEqual([]);
});

test("in the choice of Extrude: inside the circle the circle, on the face outside it the face with the hole, a side face stays a face; each click takes what was highlighted", async ({ app }) => {
  const page = await openWith(app, faceSketchDocument(faceDisc()));
  const centre = await clientAt(page, [20, 20, 10]);
  const outside = await clientNow(page, [45, 30, 10]);
  const side = await clientNow(page, [30, 0, 5]);
  await page.getByTestId("tool-extrude").click();
  await expect(page.getByTestId("pick-profile-hint")).toBeVisible();
  expect(isDisc(await hoverAt(page, centre))).toBe(true);
  expect(isRing(await hoverAt(page, outside))).toBe(true);
  expect(await hoverAt(page, side)).toMatchObject({ kind: "face", bodyId: "b1" });
  // The click outside the circle takes the face with the hole: the box grows by the face less the disc.
  const ring = await hoverAt(page, outside);
  await page.mouse.down();
  await page.mouse.up();
  await page.mouse.move(2, 2);
  await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
  expect((await extrudeInput(page))!.profile).toEqual({ sketchId: "f5", regionId: ring.regionId });
  await confirmVolume(page, BOX_VOLUME + (60 * 40 - DISC_AREA) * 10);
  expect(app.errors).toEqual([]);
});

test("while selecting: outside the circle the face with the hole is selected, a side face stays a face; the right-click into the circle is still about the body", async ({ app }) => {
  const page = await openWith(app, faceSketchDocument(faceDisc()));
  const centre = await clientAt(page, [20, 20, 10]);
  const outside = await clientNow(page, [45, 30, 10]);
  const side = await clientNow(page, [30, 0, 5]);
  expect(await hoverAndSelect(page, side)).toMatchObject({ kind: "face", bodyId: "b1" });
  expect(isRing(await hoverAndSelect(page, outside))).toBe(true);
  // The menu of the right mouse button names the body under the area (see-through of a body), it does not lose it to the area.
  await page.mouse.move(centre.x, centre.y, { steps: 4 });
  await page.mouse.click(centre.x, centre.y, { button: "right" });
  await expect(page.getByTestId("transparency-menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("transparency-menu")).toHaveCount(0);
  // E with the face with the hole selected extrudes that area, joined to the box.
  expect(isRing(await hoverAndSelect(page, outside))).toBe(true);
  await page.keyboard.press("e");
  await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
  await confirmVolume(page, BOX_VOLUME + (60 * 40 - DISC_AREA) * 10);
  expect(app.errors).toEqual([]);
});

test("while selecting the areas draw no fill at rest, only under the pointer; the choice is the same on a see-through body", async ({ app }) => {
  const plain = faceSketchDocument(faceDisc());
  const page = await openWith(app, plain);
  const centre = await clientAt(page, [20, 20, 10]);
  const outside = await clientNow(page, [45, 30, 10]);
  const pixels = async (): Promise<{ inside: number[]; out: number[] }> => {
    await page.evaluate(() => (window as unknown as Hooks).__halfcube!.viewport!.whenIdle());
    const host = page.getByTestId("viewport-host");
    const box = (await host.boundingBox())!;
    const image = decodePng(await host.screenshot({ animations: "disabled" }));
    const scale = image.width / box.width;
    const at = (p: { x: number; y: number }) => [...pixelAt(image, (p.x - box.x) * scale, (p.y - box.y) * scale)];
    return { inside: at(centre), out: at(outside) };
  };
  const diff = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));
  // Wait until the areas are there (the hover finds the circle), then move away: at rest inside and outside the circle are one face colour.
  expect(isDisc(await hoverAt(page, centre))).toBe(true);
  await page.mouse.move(2, 2);
  await expect.poll(() => hoverNow(page)).toBeNull();
  const rest = await pixels();
  expect(diff(rest.inside, rest.out), "no permanent fill of an area").toBeLessThanOrEqual(3);
  // Under the pointer the circle is highlighted, the face around it is not.
  await page.mouse.move(centre.x, centre.y, { steps: 4 });
  await expect.poll(() => hoverNow(page).then(isDisc)).toBe(true);
  await page.mouse.move(centre.x + 1, centre.y);
  const hovered = await pixels();
  expect(diff(hovered.inside, rest.inside), "the hovered circle is highlighted").toBeGreaterThan(6);
  expect(diff(hovered.out, rest.out)).toBeLessThanOrEqual(3);

  // The same document with the box 60 % see-through: the same things are picked, at rest and in the command.
  const seeThrough = structuredClone(plain);
  seeThrough.components[0]!.bodies[0]!.transparency = 60;
  const again = await openWith(app, seeThrough);
  const c2 = await clientAt(again, [20, 20, 10]);
  const o2 = await clientNow(again, [45, 30, 10]);
  const s2 = await clientNow(again, [30, 0, 5]);
  expect(isDisc(await hoverAt(again, c2))).toBe(true);
  expect(isRing(await hoverAt(again, o2))).toBe(true);
  expect(await hoverAt(again, s2)).toMatchObject({ kind: "face", bodyId: "b1" });
  await again.mouse.move(2, 2);
  await again.getByTestId("tool-extrude").click();
  await expect(again.getByTestId("pick-profile-hint")).toBeVisible();
  expect(isDisc(await hoverAt(again, c2))).toBe(true);
  expect(isRing(await hoverAt(again, o2))).toBe(true);
  expect(await hoverAt(again, s2)).toMatchObject({ kind: "face", bodyId: "b1" });
  expect(app.errors).toEqual([]);
});

// ---- the used sketch is hidden; an area of a sketch gives a new sketch its plane (owner's decisions of 2026-11-30) ----------------------

const sketchVisible = (page: Page, id: string): Promise<boolean | undefined> =>
  page.evaluate((sketchId) => {
    type Model = { document: { getSnapshot(): { timeline: { id: string; type: string; visible?: boolean }[] } } };
    return ((window as unknown as Hooks).__halfcube!.model as Model).document.getSnapshot().timeline.find((f) => f.id === sketchId && f.type === "sketch")?.visible;
  }, id);

type Vec = { x: number; y: number; z: number };
type Frame = { origin: Vec; u: Vec; v: Vec; normal: Vec };

/** The frame the model holds for a sketch (where it lies now), in world mm. */
const frameOf = (page: Page, id: string): Promise<Frame | null> =>
  page.evaluate((sketchId) => {
    type Model = { sketchPlane(id: string): { state: string; frame?: { origin: Vec; u: Vec; v: Vec; normal: Vec } } | null };
    const state = ((window as unknown as Hooks).__halfcube!.model as Model).sketchPlane(sketchId);
    return state?.state === "resolved" ? state.frame! : null;
  }, id);

const toWorld = (f: Frame, x: number, y: number): [number, number, number] => [
  f.origin.x + f.u.x * x + f.v.x * y,
  f.origin.y + f.u.y * x + f.v.y * y,
  f.origin.z + f.u.z * x + f.v.z * y,
];

test("a rectangle drawn on the top plane and extruded hides its sketch: the bottom face is a face again; undo shows the sketch, redo hides it; the Extrude command still offers its area", async ({ app }) => {
  const { page } = app;
  await app.open("?screen=main&lang=en", { "settings.startProjection": "perspective" });
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await sketchSettled(page);
  const sketchId = (await readModel(page)).ids.at(-1)!;
  // The rectangle with the mouse: from the origin to (60, 40).
  await page.getByTestId("tool-rectangle").click();
  await clickAt(page, await sketchPoint(page, 0, 0));
  const middle = await sketchPoint(page, 30, 20);
  await page.mouse.move(middle.x, middle.y, { steps: 4 });
  await clickAt(page, await sketchPoint(page, 60, 40));
  await expect.poll(async () => (await readSketch(page)).lines.length).toBe(4);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  // E: one area, so the dialog opens at once; OK makes the box.
  await page.keyboard.press("e");
  await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
  await page.getByTestId("extrude-ok").click();
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
  await expect.poll(async () => (await committedBodies(page)).length).toBe(1);
  const box = (await committedBodies(page))[0]!;

  // The sketch is hidden: in the document and at its eye in the tree.
  expect(await sketchVisible(page, sketchId)).toBe(false);
  await expect(page.getByTestId(`tree-eye-sketch:${sketchId}`)).toHaveAttribute("data-shown", "false");
  // From below, a click on the bottom of the box selects that face (the hidden sketch's area under it is not offered while selecting).
  await page.evaluate(() => (window as unknown as Hooks).__halfcube!.viewport!.showStandardView("bottom", false));
  await cameraSettled(page);
  // Off the middle of the face: the drag arrow of an open extrusion starts in the middle of its area and takes the pointer there.
  const at = (fx: number, fy: number): [number, number, number] => [box.bbox.min.x + (box.bbox.max.x - box.bbox.min.x) * fx, box.bbox.min.y + (box.bbox.max.y - box.bbox.min.y) * fy, 0];
  const bottom = await clientNow(page, at(0.25, 0.3));
  expect(await hoverAndSelect(page, bottom)).toMatchObject({ kind: "face", bodyId: box.id });
  await page.keyboard.press("Escape");

  // In the Extrude command the area of the hidden sketch is still offered (it wins over the face it lies on, as before); Esc ends it.
  await page.getByTestId("tool-extrude").click();
  await expect(page.getByTestId("pick-profile-hint")).toBeVisible();
  expect(await hoverAt(page, bottom)).toMatchObject({ kind: "profile", sketchId });
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("pick-profile-hint")).toHaveCount(0);
  await page.mouse.move(2, 2);
  // Editing the extrusion (double-click in the timeline) offers the area of its hidden sketch as well.
  const stepId = (await readModel(page)).ids.at(-1)!;
  await page.getByTestId(`timeline-step-${stepId}`).dblclick();
  await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
  expect(await hoverAt(page, bottom)).toMatchObject({ kind: "profile", sketchId });
  await page.mouse.move(2, 2);
  await page.getByTestId("extrude-cancel").click();
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
  expect(await sketchVisible(page, sketchId)).toBe(false);

  // Undo: the step goes and the sketch is shown again; redo: both come back the way OK made them.
  await page.getByTestId("undo").click();
  await expect.poll(() => sketchVisible(page, sketchId)).toBe(true);
  await expect(page.getByTestId(`tree-eye-sketch:${sketchId}`)).toHaveAttribute("data-shown", "true");
  await expect.poll(async () => (await committedBodies(page)).length).toBe(0);
  await page.getByTestId("redo").click();
  await expect.poll(() => sketchVisible(page, sketchId)).toBe(false);
  await expect.poll(async () => (await committedBodies(page)).length).toBe(1);

  // The eye brings it back (one undo step); then its area lies on the bottom face and wins over it while selecting, too.
  await page.getByTestId(`tree-eye-sketch:${sketchId}`).click();
  await expect.poll(() => sketchVisible(page, sketchId)).toBe(true);
  await page.evaluate(() => (window as unknown as Hooks).__halfcube!.viewport!.showStandardView("bottom", false));
  await cameraSettled(page);
  expect(await hoverAndSelect(page, bottom)).toMatchObject({ kind: "profile", sketchId });
  await page.keyboard.press("Escape");
  await page.getByTestId("undo").click();
  await expect.poll(() => sketchVisible(page, sketchId)).toBe(false);
  expect(app.errors).toEqual([]);
});

test("a circle on the top face extruded hides the face sketch only; its eye shows it again; with an area of it selected, Sketch starts at once on the same plane, and a point there is where it was", async ({ app }) => {
  const page = await openWith(app, sampleDocument(rectangle(3)));
  await startOnTop(page);
  const faceSketch = (await readModel(page)).ids.at(-1)!;
  await page.getByTestId("tool-circle").click();
  await clickAt(page, await sketchPoint(page, 30, 20));
  await page.keyboard.press("2");
  await page.keyboard.type("0");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readSketch(page)).circles.length).toBe(1);
  await page.keyboard.press("Escape");
  await page.keyboard.press("e");
  await expect(page.getByTestId("pick-profile-hint")).toBeVisible({ timeout: 15_000 });
  await cameraSettled(page);
  await clickAt(page, await clientNow(page, [30, 20, 10]));
  await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
  await confirmVolume(page, BOX_VOLUME + Math.PI * 10 * 10 * 10);
  // The face sketch is hidden; the sketch of the box (f1, an older document that shows it) keeps its eye.
  expect(await sketchVisible(page, faceSketch)).toBe(false);
  expect(await sketchVisible(page, "f1")).toBe(true);

  // Its eye in the tree shows it again.
  await page.getByTestId(`tree-eye-sketch:${faceSketch}`).click();
  await expect.poll(() => sketchVisible(page, faceSketch)).toBe(true);
  const oldFrame = (await frameOf(page, faceSketch))!;
  expect(oldFrame).not.toBeNull();
  // The face with the hole (on the top face outside the cylinder) is selected with the mouse; Sketch starts on its plane at once.
  const ring = await hoverAndSelect(page, await clientAt(page, [52, 34, 10]));
  expect(ring).toMatchObject({ kind: "profile", sketchId: faceSketch });
  const before = (await readModel(page)).ids;
  await page.getByTestId("tool-sketch").click();
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("pick-plane-hint")).toHaveCount(0);
  await sketchSettled(page);
  const model = await readModel(page);
  const added = model.ids.find((id) => !before.includes(id))!;
  expect(model.sketchPlanes[added]).toEqual(model.sketchPlanes[faceSketch]);
  const view = await readSketch(page);
  for (const axis of ["origin", "u", "v", "normal"] as const) {
    for (const c of ["x", "y", "z"] as const) expect(view.frame[axis][c], `${axis}.${c}`).toBeCloseTo(oldFrame[axis][c], 9);
  }
  // A circle centred with the mouse on the spot where the old circle's centre is: its centre has the same sketch coordinates, so the same place in space.
  type Stored = { points: { id: string; x: number; y: number }[]; circles: { center: string }[] };
  const old = (await documentSketch(page, faceSketch)) as unknown as Stored;
  const oldCentre = old.points.find((p) => p.id === old.circles[0]!.center)!;
  const world = toWorld(oldFrame, oldCentre.x, oldCentre.y);
  await page.getByTestId("tool-circle").click();
  await clickAt(page, await clientNow(page, world));
  await page.keyboard.press("8");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await readSketch(page)).circles.length).toBe(1);
  const drawn = (await readSketch(page)) as unknown as Stored;
  const centre = drawn.points.find((p) => p.id === drawn.circles[0]!.center)!;
  const drawnWorld = toWorld(view.frame, centre.x, centre.y);
  for (let i = 0; i < 3; i++) expect(Math.abs(drawnWorld[i]! - world[i]!), `world coordinate ${i}`).toBeLessThan(0.5);
  expect(app.errors).toEqual([]);
});

test("a rectangle drawn at a corner of the face, its first corner snapped onto the projected corner, is a closed area", async ({ app }) => {
  const page = await openWith(app, sampleDocument(rectangle(3)));
  await startOnTop(page);
  await page.getByTestId("tool-rectangle").click();
  await clickAt(page, await sketchPoint(page, 0, 0));
  await page.mouse.move((await sketchPoint(page, 10, 8)).x, (await sketchPoint(page, 10, 8)).y, { steps: 4 });
  await clickAt(page, await sketchPoint(page, 20, 15));
  await expect.poll(async () => (await readSketch(page)).lines.length).toBe(4);
  const view = await readSketch(page);
  // The first corner is tied to the projected corner of the face, not placed next to it.
  expect(view.constraints.some((c) => c.kind === "coincident" && c.refs.some((r) => r.startsWith("@vertex:")))).toBe(true);
  // Touching a projected edge does not take the area away: the rectangle is a closed area the Extrude command offers.
  await expect.poll(async () => (await readSketch(page)).profiles.length, { message: "the rectangle at the corner is a closed area" }).toBeGreaterThan(0);
  expect(app.errors).toEqual([]);
});

// ---- own geometry meeting the edges of the face --------------------------------------------------------------------------------------

/** A line across the top face from the left edge to the right edge, halfway up (the ends snap onto the projected edges). */
async function drawLineAcross(page: Page): Promise<void> {
  await page.getByTestId("tool-line").click();
  await clickAt(page, await sketchPoint(page, 0, 20));
  const end = await sketchPoint(page, 60, 20);
  await page.mouse.move(end.x - 100, end.y, { steps: 4 });
  await clickAt(page, end);
  await expect.poll(async () => (await readSketch(page)).lines.length).toBe(1);
  // The first Esc ends the line in progress, the second leaves the tool (the select tool is what is left).
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("tool-line")).toHaveAttribute("aria-pressed", "false");
}

test("a line across the top face from edge to edge makes two areas; E asks for the area and one half joins the box", async ({ app }) => {
  const page = await openWith(app, sampleDocument(rectangle(3)));
  await startOnTop(page);
  await drawLineAcross(page);
  // The ends lie on the projected edges and are tied to them; the face is split into two halves of 60 x 20.
  const view = await readSketch(page);
  expect(view.constraints.filter((c) => c.kind === "pointOnCurve" || c.kind === "coincident").length).toBeGreaterThanOrEqual(2);
  await expect.poll(async () => (await readSketch(page)).profiles.length, { message: "two areas" }).toBe(2);
  const areas = (await readSketch(page)).profiles.map((p) => p.area).sort((a, b) => a - b);
  expect(areas[0]).toBeCloseTo(1200, 3);
  expect(areas[1]).toBeCloseTo(1200, 3);

  // E ends the sketch and asks which area (two are there); the lower half is chosen and joins the box.
  await page.keyboard.press("e");
  await expect(page.getByTestId("failure-dialog")).toHaveCount(0);
  await expect(page.getByTestId("pick-profile-hint")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
  await cameraSettled(page);
  const lower = await clientNow(page, [30, 10, 10]);
  await expect.poll(() => page.evaluate(({ x, y }) => (window as unknown as Hooks).__halfcube!.viewport!.pick(x, y)?.ref.kind ?? "nothing", lower)).toBe("profile");
  // The half under the pointer is highlighted while the area is chosen (picture).
  await page.mouse.move(lower.x, lower.y, { steps: 4 });
  await page.evaluate(() => (window as unknown as { __halfcube: { viewport: { whenIdle(): Promise<void> } } }).__halfcube.viewport.whenIdle());
  await shoot(page, "face-sketch-split");
  await clickAt(page, lower);
  const dialog = page.getByTestId("extrude-dialog");
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("extrude-join")).toHaveAttribute("aria-checked", "true");
  await page.getByTestId("extrude-distance").fill("5");
  await expect
    .poll(async () => (await readModel(page)).bodies.find((b) => b.preview)?.volume ?? -1, { message: "the preview is box plus one half", timeout: 20_000 })
    .toBeCloseTo(BOX_VOLUME + 1200 * 5, 2);
  await page.getByTestId("extrude-distance").press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => (await committed(page))?.volume, { message: "box plus one half, one body" }).toBeCloseTo(BOX_VOLUME + 1200 * 5, 2);
  expect(await committedBodies(page)).toHaveLength(1);
  expect((await committed(page)).bbox.max.z).toBeCloseTo(15, 6);
  expect(app.errors).toEqual([]);
});

test("a circle that touches an edge of the face is an area of its own", async ({ app }) => {
  const page = await openWith(app, sampleDocument(rectangle(3)));
  await startOnTop(page);
  // Radius 10, centre 10 mm from the left edge: it touches that edge in one point.
  const added = await page.evaluate(() => (window as unknown as Hooks).__halfcube!.editor!.addCircle({ x: 10, y: 20 }, { value: 20, unit: "mm" }));
  expect(added.ok).toBe(true);
  await expect.poll(async () => (await readSketch(page)).circles.length).toBe(1);
  await expect
    .poll(async () => (await readSketch(page)).profiles.some((p) => Math.abs(p.area - Math.PI * 100) < 0.5), { message: "the circle is a closed area of pi * 10^2 mm2" })
    .toBe(true);
  expect(app.errors).toEqual([]);
});

/** Dimension tool: the bottom edge of the face, then a click beside it. */
async function dimensionEdge(page: Page): Promise<void> {
  await page.getByTestId("tool-dimension").click();
  await clickAt(page, await sketchPoint(page, 30, 0));
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "dimensionLine");
  await clickAt(page, await sketchPoint(page, 30, 8));
}

test("a dimension on an edge of the face is a reference dimension at once, with its notice: no value box, no contradiction dialog, one undo step", async ({ app }) => {
  const page = await openWith(app, sampleDocument(rectangle(3)));
  await startOnTop(page);
  const before = (await readSketch(page)).dimensions.length;
  await dimensionEdge(page);
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "fixedReference");
  await expect(page.getByTestId("sketch-prompt")).toContainText("added as a reference dimension");
  await expect(page.getByTestId("sketch-reject-dialog")).toHaveCount(0);
  await expect(page.getByTestId("dim-box")).toHaveCount(0);
  await expect.poll(async () => (await readSketch(page)).dimensions.length).toBe(before + 1);
  const made = (await readSketch(page)).dimensions.at(-1)!;
  expect(made.driving).toBe(false);
  expect(made.kind).toBe("distance");
  expect(made.refs[0]).toMatch(/^@edge:/);
  expect(made.measured).toBeCloseTo(60, 6);
  // The edges did not move.
  expect((await readSketch(page)).projected!.points.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).sort()).toEqual(["0,0", "0,40", "60,0", "60,40"]);
  await page.getByTestId("undo").click();
  await expect.poll(async () => (await readSketch(page)).dimensions.length).toBe(before);
  expect(app.errors).toEqual([]);
});

test("the constraint Horizontal on an edge of the face says why nothing happens and adds nothing", async ({ app }) => {
  const page = await openWith(app, sampleDocument(rectangle(3)));
  await startOnTop(page);
  const before = (await readSketch(page)).constraints.length;
  await page.getByTestId("tool-horizontal").click();
  await clickAt(page, await sketchPoint(page, 30, 40));
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "fixedConstraint");
  await expect(page.getByTestId("sketch-prompt")).toContainText("The constraint needs an element of the sketch itself");
  await expect(page.getByTestId("sketch-reject-dialog")).toHaveCount(0);
  expect((await readSketch(page)).constraints.length).toBe(before);
  expect(app.errors).toEqual([]);
});

// ---- faces that cannot carry a sketch --------------------------------------------------------------------------------------------

for (const lang of ["en", "de"] as const) {
  test(`a curved face while choosing: the status line says why (${lang}), no sketch starts, the choice stays open and Esc ends it`, async ({ app }) => {
    const page = await openWith(app, sampleDocument(disc(), { region: "c1" }), `?screen=main&lang=${lang}`);
    const cylinder = await committed(page);
    expect(cylinder.faces.some((f) => f.surface === "cylinder")).toBe(true);
    const radius = (cylinder.bbox.max.x - cylinder.bbox.min.x) / 2;
    const centre = { x: (cylinder.bbox.max.x + cylinder.bbox.min.x) / 2, y: (cylinder.bbox.max.y + cylinder.bbox.min.y) / 2 };
    const pose = await homePose(page);
    const toEye = { x: pose.eye[0] - centre.x, y: pose.eye[1] - centre.y };
    const len = Math.hypot(toEye.x, toEye.y);
    const side = await clientAt(page, [centre.x + (radius * toEye.x) / len, centre.y + (radius * toEye.y) / len, (cylinder.bbox.min.z + cylinder.bbox.max.z) / 2]);
    expect(await faceUnder(page, side)).toMatchObject({ kind: "face", body: "b1", surface: "cylinder" });

    await page.getByTestId("tool-sketch").click();
    await expect(page.getByTestId("pick-plane-hint")).toContainText(TEXT[lang].pickHint);
    await clickAt(page, side);
    await expect(page.getByTestId("status-message")).toHaveText(TEXT[lang].notPlanar);
    await expect(page.getByTestId("status-message")).toHaveAttribute("data-tone", "warning");
    // The whole sentence is shown, not cut off.
    expect(await page.getByTestId("status-message").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await expect(page.getByTestId("sketch-palette")).toHaveCount(0);
    await expect(page.getByTestId("pick-plane-hint")).toBeVisible();
    expect((await readModel(page)).types).toEqual(["sketch", "extrude"]);
    // The choice is still open: the flat end of the cylinder is accepted afterwards.
    // Not the exact centre: the origin (its point and the Z axis) lies there and is picked before the face.
    const end = await clientAt(page, [centre.x - radius * 0.6, centre.y - radius * 0.4, cylinder.bbox.max.z]);
    expect(await faceUnder(page, end)).toMatchObject({ kind: "face", surface: "plane" });
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("pick-plane-hint")).toHaveCount(0);
    await expect(page.getByTestId("sketch-palette")).toHaveCount(0);
    expect((await readModel(page)).types).toEqual(["sketch", "extrude"]);
    expect(app.errors).toEqual([]);
  });
}

test("after a refusal the choice goes on: the flat end of the cylinder still starts the sketch", async ({ app }) => {
  const page = await openWith(app, sampleDocument(disc(), { region: "c1" }));
  const cylinder = await committed(page);
  const radius = (cylinder.bbox.max.x - cylinder.bbox.min.x) / 2;
  const centre = { x: (cylinder.bbox.max.x + cylinder.bbox.min.x) / 2, y: (cylinder.bbox.max.y + cylinder.bbox.min.y) / 2 };
  const pose = await homePose(page);
  const toEye = { x: pose.eye[0] - centre.x, y: pose.eye[1] - centre.y };
  const len = Math.hypot(toEye.x, toEye.y);
  const side = await clientAt(page, [centre.x + (radius * toEye.x) / len, centre.y + (radius * toEye.y) / len, (cylinder.bbox.min.z + cylinder.bbox.max.z) / 2]);
  // Not the exact centre: the origin (its point and the Z axis) lies there and is picked before the face.
    const end = await clientAt(page, [centre.x - radius * 0.6, centre.y - radius * 0.4, cylinder.bbox.max.z]);
  expect(await faceUnder(page, end)).toMatchObject({ kind: "face", surface: "plane" });
  await page.getByTestId("tool-sketch").click();
  await clickAt(page, side);
  await expect(page.getByTestId("status-message")).toHaveText(TEXT.en.notPlanar);
  await clickAt(page, end);
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("context-plane")).toContainText(TEXT.en.onFace);
  // A circle's end face has a circle as its edge: it is projected geometry too.
  const view = await readSketch(page);
  expect(view.projected!.circles).toHaveLength(1);
  expect(view.projected!.circles[0]!.radius).toBeCloseTo(15, 6);
  expect(app.errors).toEqual([]);
});

// ---- Sketch with a face selected -------------------------------------------------------------------------------------------------

test("exactly one flat face selected: Sketch starts there at once, without a hint; a curved face selected opens the choice", async ({ app }) => {
  const page = await openWith(app, sampleDocument(rectangle(3)));
  const top = await boxTop(page);
  await clickAt(page, top);
  await expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcube!.viewport!.getSelection())).toEqual([{ kind: "face", bodyId: "b1", faceId: expect.any(Number) }]);
  await expect(page.getByTestId("sketch-palette")).toHaveCount(0);
  await page.getByTestId("tool-sketch").click();
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("pick-plane-hint")).toHaveCount(0);
  await expect(page.getByTestId("context-plane")).toContainText(TEXT.en.onFace);
  const added = (await readModel(page)).ids.at(-1)!;
  expect(await sketchPlaneOf(page, added)).toMatchObject({ kind: "bodyFace", face: { body: "b1", face: "f2:end" } });
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

test("a curved face selected does not start a sketch: Sketch opens the choice instead", async ({ app }) => {
  const page = await openWith(app, sampleDocument(disc(), { region: "c1" }));
  const cylinder = await committed(page);
  const radius = (cylinder.bbox.max.x - cylinder.bbox.min.x) / 2;
  const centre = { x: (cylinder.bbox.max.x + cylinder.bbox.min.x) / 2, y: (cylinder.bbox.max.y + cylinder.bbox.min.y) / 2 };
  const pose = await homePose(page);
  const toEye = { x: pose.eye[0] - centre.x, y: pose.eye[1] - centre.y };
  const len = Math.hypot(toEye.x, toEye.y);
  const side = await clientAt(page, [centre.x + (radius * toEye.x) / len, centre.y + (radius * toEye.y) / len, (cylinder.bbox.min.z + cylinder.bbox.max.z) / 2]);
  expect(await faceUnder(page, side)).toMatchObject({ kind: "face", surface: "cylinder" });
  await clickAt(page, side);
  await expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcube!.viewport!.getSelection().length)).toBe(1);
  await page.getByTestId("tool-sketch").click();
  await expect(page.getByTestId("pick-plane-hint")).toBeVisible();
  await expect(page.getByTestId("sketch-palette")).toHaveCount(0);
  expect((await readModel(page)).types).toEqual(["sketch", "extrude"]);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("pick-plane-hint")).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

// ---- choosing the plane of an existing sketch again -------------------------------------------------------------------------------

/** The box with the sketch f5 (a circle) on its top face; nothing extruded from it. */
const circleOnTop = (): HalfCubeDocument => faceSketchDocument(faceDisc());

/** A page point on a side face of the 60 x 40 x 10 box that the start view shows. */
async function sideOfBox(page: Page): Promise<{ x: number; y: number; face: string }> {
  for (const [world, face] of [
    [[30, 0, 5], "f2:side:l1"],
    [[60, 20, 5], "f2:side:l2"],
    [[30, 40, 5], "f2:side:l3"],
    [[0, 20, 5], "f2:side:l4"],
  ] as const) {
    const at = await clientAt(page, [...world]);
    const found = await faceUnder(page, at);
    if (found.kind === "face" && found.name === face) return { ...at, face };
  }
  throw new Error("The start view shows no side face of the box.");
}

for (const where of ["tree", "timeline"] as const) {
  test(`${where}: right-click on the sketch, "Choose sketch plane again", another face: one undo step, the circle stays`, async ({ app }) => {
    const page = await openWith(app, circleOnTop());
    expect(await sketchPlaneOf(page, "f5")).toMatchObject({ kind: "bodyFace", face: { face: "f2:end" } });
    const circlesBefore = (await documentSketch(page, "f5"))!.circles;
    expect(circlesBefore).toHaveLength(1);
    const row = where === "tree" ? page.getByTestId("tree-row-sketch:f5") : page.getByTestId("timeline-step-f5");
    await row.click({ button: "right" });
    const menu = page.getByTestId("sketch-plane-menu");
    await expect(menu).toBeVisible();
    const entry = page.getByTestId("sketch-plane-menu-repick");
    await expect(entry).toHaveText("Choose sketch plane again");
    await expect(entry).not.toHaveAttribute("aria-disabled", "true");
    await entry.click();
    await expect(menu).toHaveCount(0);
    await expect(page.getByTestId("pick-plane-hint")).toContainText(TEXT.en.repickHint("Skizze2"));
    // No sketch opens, nothing changes yet.
    await expect(page.getByTestId("sketch-palette")).toHaveCount(0);
    expect(await sketchPlaneOf(page, "f5")).toMatchObject({ face: { face: "f2:end" } });

    const side = await sideOfBox(page);
    await clickAt(page, side);
    await expect(page.getByTestId("pick-plane-hint")).toHaveCount(0);
    await expect.poll(async () => (await sketchPlaneOf(page, "f5"))?.face?.face, { message: "the sketch lies on the side face now" }).toBe(side.face);
    // Not opened by the choice, the 2D geometry is the same, the model has no failure.
    await expect(page.getByTestId("sketch-palette")).toHaveCount(0);
    expect(await documentSketch(page, "f5")).toMatchObject({ circles: circlesBefore });
    expect((await readModel(page)).types).toEqual(["sketch", "extrude", "sketch"]);
    await expect(page.getByTestId("step-failed-mark")).toHaveCount(0);

    // ONE undo step brings the old plane back, the circle is still there.
    await page.getByTestId("undo").click();
    await expect.poll(async () => (await sketchPlaneOf(page, "f5"))?.face?.face).toBe("f2:end");
    expect(await documentSketch(page, "f5")).toMatchObject({ circles: circlesBefore });
    expect((await readModel(page)).types).toEqual(["sketch", "extrude", "sketch"]);
    // ...and Ctrl+Z / redo run the same way: a second undo goes behind the sketch (not a second plane step).
    await page.keyboard.press("Control+Shift+z");
    await expect.poll(async () => (await sketchPlaneOf(page, "f5"))?.face?.face).toBe(side.face);
    await page.keyboard.press("Control+z");
    await expect.poll(async () => (await sketchPlaneOf(page, "f5"))?.face?.face).toBe("f2:end");
    expect(app.errors).toEqual([]);
  });
}

test("the plane of a sketch can be chosen again onto an origin plane: from the view and from the tree's plane row", async ({ app }) => {
  const page = await openWith(app, circleOnTop());
  // Through the tree's plane row.
  await page.getByTestId("tree-row-sketch:f5").click({ button: "right" });
  await page.getByTestId("sketch-plane-menu-repick").click();
  await expect(page.getByTestId("pick-plane-hint")).toBeVisible();
  await page.getByTestId("tree-row-plane:xz").click();
  await expect(page.getByTestId("pick-plane-hint")).toHaveCount(0);
  await expect.poll(async () => (await sketchPlaneOf(page, "f5"))?.kind).toBe("originPlane");
  expect(await sketchPlaneOf(page, "f5")).toMatchObject({ kind: "originPlane", plane: "xz" });
  expect(((await documentSketch(page, "f5"))!).circles).toHaveLength(1);
  await expect(page.getByTestId("step-failed-mark")).toHaveCount(0);
  // And back onto a face: the top of the box, again through the menu.
  await page.getByTestId("timeline-step-f5").click({ button: "right" });
  await page.getByTestId("sketch-plane-menu-repick").click();
  const top = await boxTop(page);
  await clickAt(page, top);
  await expect.poll(async () => (await sketchPlaneOf(page, "f5"))?.kind).toBe("bodyFace");
  expect(await sketchPlaneOf(page, "f5")).toMatchObject({ face: { body: "b1", face: "f2:end" } });
  // Two choices: two undo steps, each one back to the earlier plane.
  await page.getByTestId("undo").click();
  await expect.poll(async () => (await sketchPlaneOf(page, "f5"))?.kind).toBe("originPlane");
  await page.getByTestId("undo").click();
  await expect.poll(async () => (await sketchPlaneOf(page, "f5"))?.kind).toBe("bodyFace");
  expect(app.errors).toEqual([]);
});

/** The box with the circle sketch f5 on its top face, and afterwards (after the sketch) a second body b2 made from that top face. */
function laterBodyDocument(): HalfCubeDocument {
  const doc = circleOnTop();
  return {
    ...doc,
    components: [{ ...doc.components[0]!, bodies: [...doc.components[0]!.bodies, { id: "b2", name: "Körper2", createdBy: "f6", visible: true }] }],
    timeline: [
      ...doc.timeline,
      { id: "f6", type: "extrude", name: "Extrusion3", component: "root", face: { body: "b1", face: "f2:end" }, extent: "oneSide", distance: mmQ(5), operation: "newBody", body: "b2" },
    ],
  };
}

test("choosing the plane again onto a face of a later body: refused in the status line, the choice stays open, a good plane still works", async ({ app }) => {
  const page = await openWith(app, laterBodyDocument());
  await expect.poll(async () => (await committedBodies(page)).length).toBe(2);
  const later = await committed(page, "b2");
  const topOfLater = await clientAt(page, topOf(later));
  expect(await faceUnder(page, topOfLater)).toMatchObject({ kind: "face", body: "b2", surface: "plane" });
  await page.getByTestId("tree-row-sketch:f5").click({ button: "right" });
  await page.getByTestId("sketch-plane-menu-repick").click();
  await expect(page.getByTestId("pick-plane-hint")).toBeVisible();
  await clickAt(page, topOfLater);
  await expect(page.getByTestId("status-message")).toHaveText("This face is only made by this or a later step. Choose a face that exists before the sketch.");
  await expect(page.getByTestId("status-message")).toHaveAttribute("data-tone", "warning");
  await expect(page.getByTestId("pick-plane-hint")).toBeVisible();
  expect(await sketchPlaneOf(page, "f5")).toMatchObject({ face: { body: "b1", face: "f2:end" } });
  await expect(page.getByTestId("failure-dialog")).toHaveCount(0);
  // The choice goes on: an origin plane in the tree is taken.
  await page.getByTestId("tree-row-plane:yz").click();
  await expect(page.getByTestId("pick-plane-hint")).toHaveCount(0);
  await expect.poll(async () => (await sketchPlaneOf(page, "f5"))?.kind).toBe("originPlane");
  expect(app.errors).toEqual([]);
});

test("Esc ends choosing the plane again and changes nothing; so does the right mouse button in the view", async ({ app }) => {
  const page = await openWith(app, circleOnTop());
  const undoBefore = await page.getByTestId("undo").isEnabled();
  await page.getByTestId("tree-row-sketch:f5").click({ button: "right" });
  await page.getByTestId("sketch-plane-menu-repick").click();
  await expect(page.getByTestId("pick-plane-hint")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("pick-plane-hint")).toHaveCount(0);
  expect(await sketchPlaneOf(page, "f5")).toMatchObject({ face: { face: "f2:end" } });
  expect(await page.getByTestId("undo").isEnabled()).toBe(undoBefore);
  // Again, ended by a right-click in the view.
  await page.getByTestId("timeline-step-f5").click({ button: "right" });
  await page.getByTestId("sketch-plane-menu-repick").click();
  await expect(page.getByTestId("pick-plane-hint")).toBeVisible();
  await page.mouse.click(300, 400, { button: "right" });
  await expect(page.getByTestId("pick-plane-hint")).toHaveCount(0);
  expect(await sketchPlaneOf(page, "f5")).toMatchObject({ face: { face: "f2:end" } });
  expect(app.errors).toEqual([]);
});

test("while a sketch is open the menu entry stays but is off, with its reason; clicking it does nothing", async ({ app }) => {
  const page = await openWith(app, circleOnTop());
  await page.getByTestId("tree-row-sketch:f5").dblclick();
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("tree-row-sketch:f5").click({ button: "right" });
  const entry = page.getByTestId("sketch-plane-menu-repick");
  await expect(entry).toBeVisible();
  await expect(entry).toHaveAttribute("aria-disabled", "true");
  const reason = "Finish the open sketch first, then the sketch plane can be chosen again.";
  await expect(entry).toHaveAttribute("data-tip", reason);
  await expect(entry).toHaveAttribute("aria-description", reason);
  // Playwright treats aria-disabled as not enabled; the click goes through on purpose, to prove it does nothing.
  await entry.click({ force: true });
  await expect(page.getByTestId("pick-plane-hint")).toHaveCount(0);
  // The menu is still there (the entry is reachable, it only does nothing); Esc closes it and the sketch stays open.
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("sketch-plane-menu")).toHaveCount(0);
  await expect(page.getByTestId("sketch-palette")).toBeVisible();
  // The timeline's menu says the same.
  await page.getByTestId("timeline-step-f5").click({ button: "right" });
  await expect(page.getByTestId("sketch-plane-menu-repick")).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Escape");
  expect(app.errors).toEqual([]);
});

// ---- a sketch that lost its face -------------------------------------------------------------------------------------------------

/**
 * The box (b1), a face extrusion of its top face that makes its own body (f3, b2), and a sketch f5 on the box's top face f2:end. The
 * face exists while f3 makes its own body; joining f3 to the box merges that face away.
 */
function lostFaceDocument(): HalfCubeDocument {
  const doc = faceSketchDocument(faceDisc());
  const timeline = [...doc.timeline];
  const sketch = timeline.pop()!;
  timeline.push(
    {
      id: "f3",
      type: "extrude",
      name: "Extrusion2",
      component: "root",
      face: { body: "b1", face: "f2:end" },
      extent: "oneSide",
      distance: mmQ(5),
      operation: "newBody",
      body: "b2",
    },
    sketch,
  );
  return { ...doc, components: [{ ...doc.components[0]!, bodies: [...doc.components[0]!.bodies, { id: "b2", name: "Körper2", createdBy: "f3", visible: true }] }], timeline, nextId: 100 };
}

test("a sketch that lost its face: failed mark with the cause in the tree and the timeline; the double-click asks for a new face instead of failing", async ({ app }) => {
  const page = await openWith(app, lostFaceDocument());
  await expect(page.getByTestId("step-failed-mark")).toHaveCount(0);
  await expect.poll(async () => (await readModel(page)).bodies.filter((b) => !b.preview).length).toBe(2);

  // An earlier step is changed so that the face goes away: f3 joins its extruded part to the box, which merges the top face into the body.
  const edited = await page.evaluate(() => {
    type Model = { commands: { run(id: string, params: unknown): Promise<{ ok: boolean; error?: { message: string } }> } };
    return (window as unknown as Hooks).__halfcube!.model && ((window as unknown as Hooks).__halfcube!.model as Model).commands.run("extrude.edit", { feature: "f3", operation: "join", target: "b1" });
  });
  expect(edited, "extrude.edit f3 -> join").toMatchObject({ ok: true });
  await expectFailedStep(page, "f5");
  const mark = page.getByTestId("tree-row-sketch:f5").getByTestId("step-failed-mark");
  await expect(mark).toHaveAttribute("aria-label", /Failed\./);
  const label = await page.getByTestId("timeline-step-f5").getAttribute("aria-label");
  expect(label).toMatch(/Choose sketch plane again/);
  // The cause is named in words, never as an internal id.
  expect(label).not.toMatch(/\b[fkb]\d+:/);
  // One failed step is "1 problem" (a singular, and a word that is true for failures and warnings alike).
  await expect(page.getByTestId("status-problems")).toHaveText("1 problem in the timeline");

  // The reason is also a visible tooltip, in the tree and in the timeline, and each lies fully inside the window, whole (never cut).
  const win = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  const markLabel = await mark.getAttribute("aria-label");
  await mark.hover();
  await expectTipInsideWindow(mark, win, "tooltip of the warning mark in the browser tree", /Failed\./);
  expect((await tipBoxOf(mark)).text, "the tooltip says what the mark says").toBe(markLabel);
  const step = page.getByTestId("timeline-step-f5");
  await step.hover();
  await expectTipInsideWindow(step, win, "tooltip of the failed step in the timeline", /Choose sketch plane again/);
  const stepTip = await tipBoxOf(step);
  expect(stepTip.text, "the tooltip says what the step says").toBe(label);
  expect(stepTip.bottom, "the tooltip of the timeline lies above the step").toBeLessThanOrEqual((await step.boundingBox())!.y);
  await page.mouse.move(2, 2);

  // Double-click on the sketch: no error dialog, no sketch; the choice opens for it.
  await page.getByTestId("tree-row-sketch:f5").dblclick();
  await expect(page.getByTestId("pick-plane-hint")).toContainText(TEXT.en.repickHint("Skizze2"));
  await expect(page.getByTestId("sketch-palette")).toHaveCount(0);
  await expect(page.getByTestId("failure-dialog")).toHaveCount(0);
  // The new top face (the joined body's end face of f3) repairs the sketch.
  const joined = await committed(page);
  expect(joined.faces.some((f) => f.name === "f3:end")).toBe(true);
  const top = await clientAt(page, [30, 20, joined.bbox.max.z]);
  expect(await faceUnder(page, top)).toMatchObject({ kind: "face", body: "b1", name: "f3:end", surface: "plane" });
  await clickAt(page, top);
  await expect(page.getByTestId("pick-plane-hint")).toHaveCount(0);
  await expect.poll(async () => (await sketchPlaneOf(page, "f5"))?.face?.face).toBe("f3:end");
  await expect(page.getByTestId("step-failed-mark")).toHaveCount(0, { timeout: 30_000 });
  expect(app.errors).toEqual([]);
});

test("the timeline's double-click on a sketch that lost its face asks for a new face too", async ({ app }) => {
  const page = await openWith(app, lostFaceDocument());
  await page.evaluate(() => {
    type Model = { commands: { run(id: string, params: unknown): Promise<unknown> } };
    return ((window as unknown as Hooks).__halfcube!.model as Model).commands.run("extrude.edit", { feature: "f3", operation: "join", target: "b1" });
  });
  await expectFailedStep(page, "f5");
  await page.getByTestId("timeline-step-f5").dblclick();
  await expect(page.getByTestId("pick-plane-hint")).toContainText(TEXT.en.repickHint("Skizze2"));
  await expect(page.getByTestId("sketch-palette")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("pick-plane-hint")).toHaveCount(0);
  // Cancelled: the sketch is still the failed one.
  await expect(page.getByTestId("timeline-step-f5")).toHaveAttribute("aria-label", /failed/i);
  expect(app.errors).toEqual([]);
});

// ---- the circle extruded from a face sketch and the layout --------------------------------------------------------------------------

// While a plane is chosen the tree opens its Origin node (the plane rows are the targets of the choice), so the rows below it move down
// by design; everything above them, the bars, the view and the status line stay.
test("nothing moves when the hint over the view, a refusal and the open sketch's palette appear: bars, tree, timeline and tool row keep their place", async ({ app }) => {
  const page = await openWith(app, sampleDocument(disc(), { region: "c1" }));
  const targets: Targets = {
    toolbar: page.getByTestId("tool-sketch"),
    undo: page.getByTestId("undo"),
    viewport: page.getByTestId("viewport-host"),
    statusBar: page.getByTestId("status-bar"),
    statusMessage: page.getByTestId("status-message"),
    statusUnit: page.getByTestId("status-unit"),
    statusSelection: page.getByTestId("status-selection"),
    treeUnits: page.getByTestId("tree-row-units"),
    treeComponent: page.getByTestId("tree-row-component:root"),
    treeOrigin: page.getByTestId("tree-row-origin"),
    timelineStep: page.getByTestId("timeline-step-f2"),
    navbar: page.getByTestId("navbar"),
  };
  const before = await snapshot(page, targets);
  // The hint appears over the view.
  await page.getByTestId("tool-sketch").click();
  await expect(page.getByTestId("pick-plane-hint")).toBeVisible();
  const withHint = await snapshot(page, targets);
  expectNothingMoved(before, withHint, "the hint over the view appeared");

  // The refusal appears in the status line.
  const cylinder = await committed(page);
  const radius = (cylinder.bbox.max.x - cylinder.bbox.min.x) / 2;
  const centre = { x: (cylinder.bbox.max.x + cylinder.bbox.min.x) / 2, y: (cylinder.bbox.max.y + cylinder.bbox.min.y) / 2 };
  const pose = await homePose(page);
  const toEye = { x: pose.eye[0] - centre.x, y: pose.eye[1] - centre.y };
  const len = Math.hypot(toEye.x, toEye.y);
  const side = await clientNow(page, [centre.x + (radius * toEye.x) / len, centre.y + (radius * toEye.y) / len, (cylinder.bbox.min.z + cylinder.bbox.max.z) / 2]);
  expect(await faceUnder(page, side)).toMatchObject({ kind: "face", surface: "cylinder" });
  await clickAt(page, side);
  await expect(page.getByTestId("status-message")).toHaveText(TEXT.en.notPlanar);
  const withMessage = await snapshot(page, targets);
  // The message box itself has no height while it is empty; what must not move is everything around it.
  expectNothingMoved(before, withMessage, "the refusal appeared in the status line", { all: ["statusMessage"] });
  // The hint disappears again: back to the first picture.
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("pick-plane-hint")).toHaveCount(0);
  expectNothingMoved(before, await snapshot(page, targets), "the choice ended", { all: ["statusMessage"] });
  expect(app.errors).toEqual([]);
});

test("nothing moves when the menu of a sketch opens and closes, and its hint is narrower than the narrowest window", async ({ app }) => {
  const page = await openWith(app, circleOnTop());
  const width = await app.setWidth(960);
  const targets: Targets = {
    toolbar: page.getByTestId("tool-sketch"),
    viewport: page.getByTestId("viewport-host"),
    statusBar: page.getByTestId("status-bar"),
    treeOrigin: page.getByTestId("tree-row-origin"),
    timelineStep: page.getByTestId("timeline-step-f5"),
    navbar: page.getByTestId("navbar"),
  };
  const before = await snapshot(page, targets);
  await page.getByTestId("tree-row-sketch:f5").click({ button: "right" });
  await expect(page.getByTestId("sketch-plane-menu")).toBeVisible();
  // The menu lies inside the window, whole.
  const box = (await page.getByTestId("sketch-plane-menu").boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
  expect(box.y + box.height).toBeLessThanOrEqual(900);
  expectNothingMoved(before, await snapshot(page, targets), "the menu opened");
  await page.getByTestId("sketch-plane-menu-repick").click();
  await expect(page.getByTestId("pick-plane-hint")).toBeVisible();
  expectNothingMoved(before, await snapshot(page, targets), "the hint for choosing again appeared");
  // The hint lies inside the view.
  const hint = (await page.getByTestId("pick-plane-hint").boundingBox())!;
  expect(hint.x).toBeGreaterThanOrEqual(0);
  expect(hint.x + hint.width).toBeLessThanOrEqual(width);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("pick-plane-hint")).toHaveCount(0);
  expectNothingMoved(before, await snapshot(page, targets), "the choice ended");
  expect(app.errors).toEqual([]);
});

// ---- looks: light and dark, and the pictures --------------------------------------------------------------------------------------

for (const mode of ["light", "dark"] as const) {
  test(`${mode}: the face sketch shows the grid on the face, the projected edges and a circle; the menu of the sketch`, async ({ app }) => {
    const page = await openWith(app, circleOnTop(), `?screen=main&lang=en&theme=praezision&mode=${mode}`);
    await page.getByTestId("tree-row-sketch:f5").dblclick();
    await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
    await sketchSettled(page);
    await expect(page.getByTestId("context-plane")).toContainText(TEXT.en.onFace);
    expect((await readSketch(page)).projected!.lines).toHaveLength(4);
    expect((await readSketch(page)).circles).toHaveLength(1);
    await shoot(page, `face-sketch-${mode}`);
    await page.getByTestId("finish-sketch").click();
    await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
    await page.getByTestId("tree-row-sketch:f5").click({ button: "right" });
    await expect(page.getByTestId("sketch-plane-menu")).toBeVisible();
    await shoot(page, `face-sketch-menu-${mode}`);
    // The menu entry's text against the menu's surface: body text needs 4.5:1.
    const ratio = await page.getByTestId("sketch-plane-menu-repick").evaluate((el) => {
      const parse = (c: string): [number, number, number] => {
        const m = c.match(/[\d.]+/g)!.map(Number);
        return [m[0]!, m[1]!, m[2]!];
      };
      const lum = ([r, g, b]: [number, number, number]) => {
        const f = (v: number) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const text = parse(getComputedStyle(el.querySelector("span:last-child")!).color);
      const surface = parse(getComputedStyle(el.parentElement!).backgroundColor);
      const [a, b] = [lum(text), lum(surface)];
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    });
    expect(ratio).toBeGreaterThanOrEqual(4.5);
    await page.keyboard.press("Escape");
    expect(app.errors).toEqual([]);
  });
}

// ---- multiple views ---------------------------------------------------------------------------------------------------------------

/** A box turned 30 degrees about Z (60 x 40 x 10): its side faces are flat but face along no axis. */
function turnedBox(): HalfCubeDocument {
  const a = (30 * Math.PI) / 180;
  const turn = (x: number, y: number) => ({ x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) });
  const corners = [turn(0, 0), turn(60, 0), turn(60, 40), turn(0, 40)];
  const sketch: SketchData = {
    points: corners.map((c, i) => ({ id: `p${i + 1}`, x: c.x, y: c.y })),
    lines: [1, 2, 3, 4].map((i) => ({ id: `l${i}`, p1: `p${i}`, p2: `p${(i % 4) + 1}`, construction: false })),
    circles: [],
    constraints: [],
  };
  return sampleDocument(sketch);
}

test("multiple views: a sketch on the top face opens in the top view; one on a face along no axis opens in a view that is free to turn", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await openWith(app, sampleDocument(rectangle(3)));
  await page.getByTestId("nav-views").click();
  await page.getByTestId("nav-layout-four").click();
  await expect(page.getByTestId("viewport")).toHaveAttribute("data-layout", "four");
  await expect(page.getByTestId("nav-views-card")).toHaveCount(0);
  const ready = () =>
    page.evaluate(() => {
      const g = (window as unknown as Hooks & { __halfcube: { viewport: { paneCount(): number; paneViewport(i: number): unknown } } }).__halfcube.viewport;
      return g.paneCount() === 4 && [0, 1, 2, 3].every((i) => g.paneViewport(i) !== null);
    });
  await expect.poll(ready, { timeout: 30_000 }).toBe(true);
  type Group = { getSketchSlot(): number | null; activate(slot: number): void; getActiveSlot(): number; paneViewport(i: number): { worldToClient(p: number[]): { x: number; y: number } | null; pick(x: number, y: number): { ref: { kind: string; bodyId?: string; faceId?: number } } | null; whenIdle(): Promise<void> } };

  // The top face, picked in the top view (slot 0, looking along Z).
  await page.evaluate(() => (window as unknown as { __halfcube: { viewport: Group } }).__halfcube.viewport.activate(0));
  await page.evaluate(() => (window as unknown as { __halfcube: { viewport: Group } }).__halfcube.viewport.paneViewport(0).whenIdle());
  const topPoint = await page.evaluate(() => {
    const g = (window as unknown as { __halfcube: { viewport: Group } }).__halfcube.viewport;
    const c = g.paneViewport(0).worldToClient([30, 20, 10]);
    if (!c) throw new Error("no point in the top view");
    const hit = g.paneViewport(0).pick(c.x, c.y);
    return { ...c, kind: hit?.ref.kind ?? "nothing" };
  });
  expect(topPoint.kind).toBe("face");
  await page.getByTestId("tool-sketch").click();
  await expect(page.getByTestId("pick-plane-hint")).toBeVisible();
  await clickAt(page, topPoint);
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("view-pane-0")).toHaveAttribute("data-sketch", "true");
  expect(await page.evaluate(() => (window as unknown as { __halfcube: { viewport: Group } }).__halfcube.viewport.getSketchSlot())).toBe(0);
  await expect(page.getByTestId("sketch-prompt")).toHaveCount(1);
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __halfcube: { viewport: Group } }).__halfcube.viewport.getSketchSlot())).toBeNull();
  expect(app.errors).toEqual([]);
});

test("multiple views: a sketch on a face that faces along no axis opens in the free view, the coupled top view keeps looking down", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await openWith(app, turnedBox());
  await page.getByTestId("nav-views").click();
  await page.getByTestId("nav-layout-four").click();
  await expect(page.getByTestId("viewport")).toHaveAttribute("data-layout", "four");
  type Group = { getSketchSlot(): number | null; activate(slot: number): void; paneViewport(i: number): { getView(): { elevation: number }; whenIdle(): Promise<void> }; paneCount(): number };
  await expect
    .poll(() => page.evaluate(() => {
      const g = (window as unknown as { __halfcube: { viewport: Group } }).__halfcube.viewport;
      return g.paneCount() === 4 && [0, 1, 2, 3].every((i) => g.paneViewport(i) !== null);
    }), { timeout: 30_000 })
    .toBe(true);
  // Select the turned box's first side face in the perspective view (slot 1), then make the top view the active one and start the sketch.
  const found = await page.evaluate(() => {
    type Pane = { worldToClient(p: number[]): { x: number; y: number } | null; pick(x: number, y: number): { ref: { kind: string; faceId?: number } } | null };
    const g = (window as unknown as { __halfcube: { viewport: { paneViewport(i: number): Pane } } }).__halfcube.viewport;
    const pane = g.paneViewport(1);
    const a = (30 * Math.PI) / 180;
    // Mid-points of the four turned side faces, halfway up.
    const mids: [number, number][] = [[30, 0], [60, 20], [30, 40], [0, 20]];
    for (const [x, y] of mids) {
      const wx = x * Math.cos(a) - y * Math.sin(a);
      const wy = x * Math.sin(a) + y * Math.cos(a);
      const c = pane.worldToClient([wx, wy, 5]);
      if (!c) continue;
      const hit = pane.pick(c.x, c.y);
      if (hit?.ref.kind === "face") return c;
    }
    return null;
  });
  expect(found, "a side face of the turned box in the perspective view").not.toBeNull();
  await clickAt(page, found!);
  await expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcube!.viewport!.getSelection().length)).toBe(1);
  await page.evaluate(() => (window as unknown as { __halfcube: { viewport: Group } }).__halfcube.viewport.activate(0));
  await page.getByTestId("tool-sketch").click();
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  const slot = await page.evaluate(() => (window as unknown as { __halfcube: { viewport: Group } }).__halfcube.viewport.getSketchSlot());
  expect(slot, "the sketch is not in the coupled top view").not.toBe(0);
  expect(slot).toBe(1);
  await expect(page.getByTestId("view-pane-1")).toHaveAttribute("data-sketch", "true");
  await expect(page.getByTestId("view-pane-0")).not.toHaveAttribute("data-sketch", "true");
  const top = await page.evaluate(() => (window as unknown as { __halfcube: { viewport: Group } }).__halfcube.viewport.paneViewport(0).getView());
  expect(top.elevation).toBeCloseTo(Math.PI / 2, 6);
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

// ---- save and open ----------------------------------------------------------------------------------------------------------------

filesTest("a project with a sketch on a face is saved and opened again: same plane, same projected edges, the circle extrudes to one body", async ({ app, files }) => {
  const page = await openWith(app, faceSketchDocument(faceDisc(), { region: "c5" }));
  await expect.poll(async () => (await committed(page))?.volume).toBeCloseTo(BOX_VOLUME + Math.PI * 25 * 5, 2);
  const target = files.path("face-sketch.hcube");
  await files.answerSave(target);
  await page.keyboard.press("Control+s");
  await expect(page.getByTestId("document-name")).toHaveText("face-sketch.hcube", { timeout: 30_000 });
  // A new document, then the file.
  await page.getByTestId("file-menu-button").click();
  await page.getByTestId("file-menu-new").click();
  await expect.poll(async () => (await readModel(page)).types).toEqual([]);
  await files.answerOpen(target);
  await page.keyboard.press("Control+o");
  await expect(page.getByTestId("document-name")).toHaveText("face-sketch.hcube", { timeout: 30_000 });
  await expect.poll(async () => (await readModel(page)).types).toEqual(["sketch", "extrude", "sketch", "extrude"]);
  expect(await sketchPlaneOf(page, "f5")).toMatchObject({ kind: "bodyFace", face: { body: "b1", face: "f2:end" } });
  await expect.poll(async () => (await committedBodies(page)).length).toBe(1);
  await expect.poll(async () => (await committed(page))?.volume).toBeCloseTo(BOX_VOLUME + Math.PI * 25 * 5, 2);
  await expect(page.getByTestId("step-failed-mark")).toHaveCount(0);
  // The sketch opens and has its projected edges again.
  await page.getByTestId("tree-row-sketch:f5").dblclick();
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await sketchSettled(page);
  const view = await readSketch(page);
  expect(view.projected!.lines).toHaveLength(4);
  expect(view.circles).toHaveLength(1);
  await expect(page.getByTestId("context-plane")).toContainText(TEXT.en.onFace);
  await page.getByTestId("finish-sketch").click();
  expect(app.errors).toEqual([]);
});
