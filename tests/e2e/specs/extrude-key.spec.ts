// The quick key E of the Extrude command, through the real window: outside a sketch it is the toolbar button with what is selected,
// inside a sketch it ends the sketch and extrudes it - also while the sketch is not fully defined (nothing is blocked for that
// reason, no warning). Runs in the Electron program (native engine).
import type { Page } from "@playwright/test";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";

interface Hooks {
  __halfcube?: {
    model: unknown;
    viewport: { worldToClient(p: [number, number, number]): { x: number; y: number } | null; goHome(animate: boolean): void; getSelection(): unknown[] } | null;
    editor: {
      addRectangle(a: unknown, b: unknown): Promise<{ ok: boolean }>;
      addCircle(c: unknown, d: unknown): Promise<{ ok: boolean }>;
      addDimension(kind: string, refs: string[], value: unknown, label: unknown): Promise<{ ok: boolean }>;
      getView(): { dof: number; lines: { id: string }[] };
    } | null;
  };
}

interface ModelState {
  previewVolume: number | null;
  types: string[];
  bodies: string[];
}

async function openMain(app: AppUnderTest): Promise<Page> {
  const { page } = app;
  await app.open("?screen=main&lang=en");
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  return page;
}

const readModel = (page: Page): Promise<ModelState> =>
  page.evaluate(() => {
    type Model = {
      getModelView(): { bodies: { preview: boolean; volume: number }[] };
      document: { getSnapshot(): { timeline: { type: string }[]; components: { bodies: { id: string }[] }[] } };
    };
    const model = (window as unknown as Hooks).__halfcube?.model as Model | undefined;
    if (!model) throw new Error("no model");
    const doc = model.document.getSnapshot();
    return {
      previewVolume: model.getModelView().bodies.find((b) => b.preview)?.volume ?? null,
      types: doc.timeline.map((f) => f.type),
      bodies: (doc.components[0]?.bodies ?? []).map((b) => b.id),
    };
  });

/** A new sketch on the top plane with a 40 x 25 rectangle that is placed by no constraint at all (4 degrees of freedom left). */
async function openSketchWithRectangle(page: Page, extra: "none" | "dimension" | "circle" = "none"): Promise<void> {
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
  const drawn = await page.evaluate(() => (window as unknown as Hooks).__halfcube!.editor!.addRectangle({ x: 0, y: 0 }, { x: 40, y: 25 }));
  expect(drawn.ok).toBe(true);
  if (extra === "dimension") {
    const added = await page.evaluate(() => {
      const editor = (window as unknown as Hooks).__halfcube!.editor!;
      return editor.addDimension("distance", [editor.getView().lines[0]!.id], { value: 40, unit: "mm" }, { x: 20, y: -6 });
    });
    expect(added.ok).toBe(true);
  }
  if (extra === "circle") {
    const circle = await page.evaluate(() => (window as unknown as Hooks).__halfcube!.editor!.addCircle({ x: 80, y: 12 }, { value: 16, unit: "mm" }));
    expect(circle.ok).toBe(true);
  }
  await expect(page.getByTestId("sketch-status")).toHaveAttribute("data-status", "under", { timeout: 15_000 });
  expect(await page.evaluate(() => (window as unknown as Hooks).__halfcube!.editor!.getView().dof)).toBeGreaterThan(0);
}

async function expectPreview(page: Page, volume: number): Promise<void> {
  await expect.poll(async () => (await readModel(page)).previewVolume ?? -1, { message: `the preview body has the volume ${volume}`, timeout: 20_000 }).toBeCloseTo(volume, 3);
}

/** The dialog is open (it starts at 10 mm, selected) with its preview at once and OK makes the body: one extrusion step after the sketch and one body. */
async function confirmExtrusion(page: Page, volume: number): Promise<void> {
  await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("pick-profile-hint")).toHaveCount(0);
  await expect(page.getByTestId("extrude-distance")).toHaveValue("10");
  await expectPreview(page, volume);
  await page.getByTestId("extrude-ok").click();
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
  await expect.poll(async () => (await readModel(page)).types).toEqual(["sketch", "extrude"]);
  expect((await readModel(page)).bodies).toHaveLength(1);
}

test("E in a sketch that is not fully defined ends the sketch and opens the extrusion with its preview; OK makes the body", async ({ app }) => {
  const page = await openMain(app);
  await openSketchWithRectangle(page);
  // The palette keeps saying that the sketch is not fully defined; E does not care.
  await expect(page.getByTestId("sketch-status-word")).toHaveText("Under-defined");
  await page.keyboard.press("e");
  await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
  await confirmExtrusion(page, 40 * 25 * 10);
  expect(app.errors).toEqual([]);
});

test("E in a sketch with only one dimension (still not fully defined) does the same", async ({ app }) => {
  const page = await openMain(app);
  await openSketchWithRectangle(page, "dimension");
  await expect(page.getByTestId("sketch-status")).toHaveAttribute("data-status", "under");
  await page.keyboard.press("e");
  await confirmExtrusion(page, 40 * 25 * 10);
  // A sketch that was finished by E is a finished sketch: one undo step takes the extrusion away, the sketch stays.
  await page.getByTestId("undo").click();
  await expect.poll(async () => (await readModel(page)).types).toEqual(["sketch"]);
  expect(app.errors).toEqual([]);
});

test("E in a sketch with several closed areas ends the sketch and asks for the area", async ({ app }) => {
  const page = await openMain(app);
  await openSketchWithRectangle(page, "circle");
  await page.keyboard.press("e");
  await expect(page.getByTestId("pick-profile-hint")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
  await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("pick-profile-hint")).toHaveCount(0);
  expect((await readModel(page)).types).toEqual(["sketch"]);
  expect(app.errors).toEqual([]);
});

test("E in a sketch without a closed area says so in the status bar and leaves the sketch open", async ({ app }) => {
  const page = await openMain(app);
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press("e");
  await expect(page.getByTestId("status-bar")).toContainText("The sketch has no closed area yet that can be extruded.");
  await expect(page.getByTestId("finish-sketch")).toBeVisible();
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

test("after Finish sketch the selected sketch starts the extrusion with E, the button names the key, and a second E leaves the running command alone", async ({ app }) => {
  const page = await openMain(app);
  await openSketchWithRectangle(page);
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
  await expect(page.getByTestId("tool-extrude")).toBeEnabled({ timeout: 30_000 });
  // The help card of the tool names the key (it replaces the small tooltip of the tools that have a card).
  await page.getByTestId("tool-extrude").hover();
  await expect(page.getByTestId("tool-help-card")).toHaveAttribute("data-tool", "body:extrude");
  await expect(page.getByTestId("tool-help-key")).toHaveText("E");
  await page.mouse.move(2, 2);
  // Select the sketch in the browser tree, then E: its one area is taken, the dialog opens at once.
  await page.getByTestId("tree-row-sketch:f1").click();
  await page.keyboard.press("e");
  await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("pick-profile-hint")).toHaveCount(0);
  await page.getByTestId("extrude-distance").fill("10");
  await expectPreview(page, 40 * 25 * 10);
  // E while the dialog is open does nothing (the focus is in the distance field: it is typing).
  await page.keyboard.press("e");
  await expect(page.getByTestId("extrude-dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
  // Again, and OK this time (Enter in the field).
  await page.keyboard.press("e");
  await confirmExtrusionByEnter(page);
  expect(app.errors).toEqual([]);
});

async function confirmExtrusionByEnter(page: Page): Promise<void> {
  await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
  await page.getByTestId("extrude-distance").fill("10");
  await expectPreview(page, 40 * 25 * 10);
  await page.getByTestId("extrude-distance").press("Enter");
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
  await expect.poll(async () => (await readModel(page)).types).toEqual(["sketch", "extrude"]);
}

test("a selected sketch with several areas: E asks and offers them; with nothing finished E says why", async ({ app }) => {
  const page = await openMain(app);
  // Nothing to extrude yet: the status bar gives the reason of the disabled button.
  await page.keyboard.press("e");
  await expect(page.getByTestId("status-bar")).toContainText("Extruding needs a finished sketch with at least one closed area");
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
  await expect(page.getByTestId("pick-profile-hint")).toHaveCount(0);

  await openSketchWithRectangle(page, "circle");
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("tool-extrude")).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId("tree-row-sketch:f1").click();
  await page.keyboard.press("e");
  await expect(page.getByTestId("pick-profile-hint")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

test("a selected sketch line in the 3D view is the sketch E starts with", async ({ app }) => {
  const page = await openMain(app);
  await openSketchWithRectangle(page);
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("tool-extrude")).toBeEnabled({ timeout: 30_000 });
  // A row without a step selects no step in the tree; a line is selected in the view.
  await page.getByTestId("tree-row-origin").click();
  await page.evaluate(() => (window as unknown as Hooks).__halfcube!.viewport!.goHome(false));
  // Click the front edge of the rectangle until the view reports a selection (the camera may still be settling after the jump).
  await expect
    .poll(
      async () => {
        const edge = await page.evaluate(() => {
          const at = (window as unknown as Hooks).__halfcube!.viewport!.worldToClient([20, 0, 0]);
          return at ? { x: at.x, y: at.y } : null;
        });
        if (!edge) return 0;
        await page.mouse.move(edge.x, edge.y, { steps: 4 });
        await page.mouse.down();
        await page.mouse.up();
        await page.mouse.move(2, 2);
        return page.evaluate(() => (window as unknown as Hooks).__halfcube!.viewport!.getSelection().length);
      },
      { message: "a sketch line is selected in the view", timeout: 15_000 },
    )
    .toBeGreaterThan(0);
  await page.keyboard.press("e");
  await confirmExtrusionByEnter(page);
  expect(app.errors).toEqual([]);
});

test("E leaves a dialog and a text field alone", async ({ app }) => {
  const page = await openMain(app);
  await openSketchWithRectangle(page);
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("tool-extrude")).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId("settings-button").click();
  await expect(page.getByTestId("settings-dialog")).toBeVisible();
  await page.keyboard.press("e");
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
  await expect(page.getByTestId("pick-profile-hint")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("settings-dialog")).toHaveCount(0);
  // Ctrl + E is another shortcut (and the browser's, not ours).
  await page.keyboard.press("Control+e");
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
  await expect(page.getByTestId("pick-profile-hint")).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

// ---------------------------------------------------------------------------------------------------- the camera turns to a 3D view

interface CameraHooks {
  __halfcube?: {
    viewport: {
      getView(): { azimuth: number; elevation: number; distance: number };
      getTargetView(): { azimuth: number; elevation: number };
      setView(view: { target: number[]; azimuth: number; elevation: number; distance: number }, animate?: boolean): void;
      showStandardView(name: string, animate?: boolean): void;
    } | null;
  };
}

const deg = (rad: number): number => (rad * 180) / Math.PI;
const cameraNow = (page: Page) =>
  page.evaluate(() => {
    const v = (window as unknown as CameraHooks).__halfcube!.viewport!;
    const now = v.getView();
    const to = v.getTargetView();
    return { azimuth: now.azimuth, elevation: now.elevation, distance: now.distance, toAzimuth: to.azimuth, toElevation: to.elevation };
  });

/** Waits until the camera has come to rest (a transition ends: the view is where it is heading). */
async function cameraSettled(page: Page): Promise<{ azimuth: number; elevation: number; distance: number }> {
  await expect
    .poll(
      async () => {
        const c = await cameraNow(page);
        return Math.abs(c.azimuth - c.toAzimuth) < 1e-6 && Math.abs(c.elevation - c.toElevation) < 1e-6;
      },
      { message: "the camera came to rest", timeout: 15_000, intervals: [120] },
    )
    .toBe(true);
  return cameraNow(page);
}

/** A view from before the sketch: a free oblique one (azimuth 120 degrees, elevation 25 degrees), set at once. */
const setOblique = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const v = (window as unknown as CameraHooks).__halfcube!.viewport!;
    const now = v.getView();
    v.setView({ target: [0, 0, 0], azimuth: (120 * Math.PI) / 180, elevation: (25 * Math.PI) / 180, distance: now.distance }, false);
  });

test("E in a sketch turns the camera back to the view from before the sketch, where the height can be seen; the preview and the arrow work there", async ({ app }) => {
  const page = await openMain(app);
  await setOblique(page);
  await openSketchWithRectangle(page);
  // The sketch view looks straight onto the plane: the height of an extrusion could not be seen.
  const inSketch = await cameraSettled(page);
  expect(deg(inSketch.elevation)).toBeGreaterThan(88);
  await page.keyboard.press("e");
  await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
  const turned = await cameraSettled(page);
  expect(deg(turned.azimuth)).toBeCloseTo(120, 0);
  expect(deg(turned.elevation)).toBeCloseTo(25, 0);
  // Preview and arrow work from there: a typed length is previewed, OK makes the body.
  await page.getByTestId("extrude-distance").fill("10");
  await expectPreview(page, 40 * 25 * 10);
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
  await expect.poll(async () => (await readModel(page)).types).toEqual(["sketch", "extrude"]);
  expect(app.errors).toEqual([]);
});

test("E in a sketch whose earlier view looked straight onto the plane turns to the isometric view onto its front side", async ({ app }) => {
  const page = await openMain(app);
  await page.evaluate(() => (window as unknown as CameraHooks).__halfcube!.viewport!.showStandardView("top", false));
  await openSketchWithRectangle(page);
  expect(deg((await cameraSettled(page)).elevation)).toBeGreaterThan(88);
  await page.keyboard.press("e");
  await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
  const turned = await cameraSettled(page);
  // Front, right, above: azimuth 45 degrees, elevation 35.26 degrees.
  expect(deg(turned.azimuth)).toBeCloseTo(45, 0);
  expect(deg(turned.elevation)).toBeCloseTo(35.26, 0);
  expect(app.errors).toEqual([]);
});

test("with reduced motion the camera turns at once, without a transition", async ({ app }) => {
  const page = await openMain(app);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await setOblique(page);
  await openSketchWithRectangle(page);
  expect(deg((await cameraSettled(page)).elevation)).toBeGreaterThan(88);
  await page.keyboard.press("e");
  await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
  // No transition: the view is already where it heads (checked without waiting for it to settle).
  await expect
    .poll(async () => {
      const c = await cameraNow(page);
      return deg(c.elevation) < 30 && Math.abs(c.elevation - c.toElevation) < 1e-9 && Math.abs(c.azimuth - c.toAzimuth) < 1e-9;
    }, { timeout: 3000, intervals: [50] })
    .toBe(true);
  expect(app.errors).toEqual([]);
});

test("a plain Finish sketch keeps the camera as it is: still straight onto the plane", async ({ app }) => {
  const page = await openMain(app);
  await setOblique(page);
  await openSketchWithRectangle(page);
  const before = await cameraSettled(page);
  expect(deg(before.elevation)).toBeGreaterThan(88);
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
  await page.waitForTimeout(800);
  const after = await cameraSettled(page);
  expect(deg(after.elevation)).toBeGreaterThan(88);
  expect(after.azimuth).toBeCloseTo(before.azimuth, 3);
  expect(app.errors).toEqual([]);
});
