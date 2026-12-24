// Captures the figures of the sketch chapters of the user manual (docs/handbuch/de and docs/handbuch/en, folder "bilder"): chapter 2 (first
// steps), 4 (drawing sketches), 5 (dimensions and constraints) and 6 (sketches on body faces).
// Runs only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder):
//   HALFCUBE_MANUAL_SHOTS=1 npm run test:e2e -- manual-screenshots-sketch
// The program is the suite's Electron program (inactive window on the secondary monitor); the figures are captured through the DevTools
// protocol at 1280 x 800 CSS pixels and scale 2, theme "Präzision", light, the program in the language of the manual, made-up demo
// parts only (tests/e2e/support/manual-parts.ts). A figure that fails does not stop the others; the test names every failed one at the end.
import type { Locator, Page } from "@playwright/test";
import { de } from "../../../app/src/i18n/de.ts";
import { en } from "../../../app/src/i18n/en.ts";
import { serializeDocument } from "../../../app/src/document/validate.ts";
import { expect, test } from "../support/fixtures.ts";
import {
  around, aroundAll, badge, capture, clearMarks, compose, composeGrid, figureRunner, frame, frameAt, languages, manualDisabled, openMain, padded, pointerAway, restImageDone, saver, settle,
  sketchAt, sketchCrop, union, worldPoint, zoomSketchAt, type Piece, type Point, type Rect,
} from "../support/manual-shots.ts";
import { buildPartA, buildPartB, drawPlate, localizeNames, lostFaceDocument, openSketchOnPlane, overConstrainedDocument, openSketchOnTop } from "../support/manual-parts.ts";
import { command, readView, type DriveView } from "../support/sketch-drive.ts";

const catalogue = { de, en } as const;

/** The 3D view's box on the page (the work area without the browser and the timeline). */
const viewBox = async (page: Page) => (await page.getByTestId("viewport-host").boundingBox())!;

/** A click with the real mouse that leaves the pointer where it is (drawing goes on). */
async function click(page: Page, at: Point): Promise<void> {
  await page.mouse.move(at.x, at.y, { steps: 4 });
  await page.mouse.down();
  await page.mouse.up();
}

const off = (p: Point, dx: number, dy: number): Point => ({ x: p.x + dx, y: p.y + dy });

/** The pointer to a page point in a few steps. */
const pointerTo = (page: Page, at: Point): Promise<void> => page.mouse.move(at.x, at.y, { steps: 8 });

/** Moves the pointer over an origin plane in the 3D view until the view reports it as hovered. */
async function hoverOriginPlane(page: Page, plane: "xy" | "xz" | "yz"): Promise<void> {
  const origin = await worldPoint(page, [0, 0, 0]);
  for (let r = 6; r <= 140; r += 6) {
    for (let a = 0; a < 360; a += 30) {
      const p = { x: origin.x + r * Math.cos((a * Math.PI) / 180), y: origin.y + r * Math.sin((a * Math.PI) / 180) };
      await page.mouse.move(p.x, p.y);
      const hover = await page.evaluate(() => (window as unknown as { __halfcube: { viewport: { getHover(): { kind: string; plane?: string } | null } } }).__halfcube.viewport.getHover());
      if (hover?.kind === "plane" && hover.plane === plane) return;
    }
  }
  throw new Error(`no point over the origin plane ${plane} found`);
}

/** The dimension tool: the key D, a click on the line at (u, v), a click for the label (dx, dy) pixels away; the value field is open afterwards. */
async function startDimension(page: Page, u: number, v: number, dx: number, dy: number): Promise<void> {
  await page.keyboard.press("d");
  await expect(page.getByTestId("tool-dimension")).toHaveAttribute("aria-pressed", "true");
  const on = await sketchAt(page, u, v);
  await click(page, on);
  await click(page, off(on, dx, dy));
  await expect(page.getByTestId("dim-input")).toBeVisible();
}

/** The dimension tool on the diagonal of the plate (origin corner to the opposite corner); the value is typed and confirmed when given. */
async function startDiagonal(page: Page, value: number | null): Promise<void> {
  await page.keyboard.press("d");
  await expect(page.getByTestId("tool-dimension")).toHaveAttribute("aria-pressed", "true");
  await click(page, await sketchAt(page, 0, 0));
  await click(page, await sketchAt(page, 60, 40));
  // The place of the label: inside the plate, at a spot that no constraint symbol covers (a symbol takes the click).
  const free = async (p: Point): Promise<boolean> =>
    page.evaluate(([x, y]) => !document.elementsFromPoint(x, y).some((e) => e.closest("button[data-testid^='constraint-']") !== null), [p.x, p.y] as const);
  let label = await sketchAt(page, 36, 14);
  for (const [u, v] of [[36, 14], [42, 22], [30, 24], [46, 10], [24, 12], [40, 30]] as [number, number][]) {
    label = await sketchAt(page, u, v);
    if (await free(label)) break;
  }
  await click(page, label);
  await expect(page.getByTestId("dim-input")).toBeVisible();
  if (value === null) return;
  await page.getByTestId("dim-input").fill(String(value));
  await page.getByTestId("dim-input").press("Enter");
}

/** The pointer at about 40 mm from the origin, slightly upwards (a drawing line follows it and a digit then opens the fields; the typed length ends the line before the pointer, so the pointer stays visible next to the fields). */
async function pointerToEnd(page: Page): Promise<void> {
  const start = await sketchAt(page, 20, 4);
  await page.mouse.move(start.x, start.y, { steps: 4 });
  const target = await sketchAt(page, 56, 22);
  await page.mouse.move(target.x, target.y, { steps: 6 });
}

/** Both dimensions of the plate that drawPlate left out. */
async function drawMissingDimensions(page: Page): Promise<void> {
  const ok = await page.evaluate(async () => {
    type View = { points: { id: string; x: number; y: number }[]; lines: { id: string; p1: string; p2: string }[] };
    const editor = (window as unknown as { __halfcube: { editor: { getView(): View; addDimension(k: string, r: string[], v: unknown, l: unknown): Promise<{ ok: boolean }> } } }).__halfcube.editor;
    const view = editor.getView();
    const at = (id: string) => view.points.find((p) => p.id === id)!;
    const bottom = view.lines.find((l) => at(l.p1).y === 0 && at(l.p2).y === 0)!;
    const left = view.lines.find((l) => at(l.p1).x === 0 && at(l.p2).x === 0)!;
    if (!(await editor.addDimension("distance", [bottom.id], { value: 60, unit: "mm" }, { x: 30, y: -8 })).ok) return false;
    return (await editor.addDimension("distance", [left.id], { value: 40, unit: "mm" }, { x: -8, y: 20 })).ok;
  });
  expect(ok).toBe(true);
}

/** A circle of 30 mm with its centre on the right side of the plate, dimensioned to the origin. */
async function drawCircleOnSide(page: Page): Promise<void> {
  const ok = await page.evaluate(async () => {
    type Editor = { addCircle(c: unknown, d: unknown): Promise<{ ok: boolean }>; getView(): { circles: { center: string }[] }; addDimension(k: string, r: string[], v: unknown, l: unknown): Promise<{ ok: boolean }> };
    const editor = (window as unknown as { __halfcube: { editor: Editor } }).__halfcube.editor;
    if (!(await editor.addCircle({ x: 60, y: 20 }, { value: 30, unit: "mm" })).ok) return false;
    const centre = editor.getView().circles[0]!.center;
    if (!(await editor.addDimension("distanceX", ["@origin", centre], { value: 60, unit: "mm" }, { x: 30, y: -24 })).ok) return false;
    return (await editor.addDimension("distanceY", ["@origin", centre], { value: 20, unit: "mm" }, { x: -26, y: 10 })).ok;
  });
  expect(ok).toBe(true);
}

test.describe("manual figures: sketches", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(900_000);

  for (const lang of languages) {
    test(`figures of the sketch chapters (${lang})`, async ({ app }) => {
      const { page } = app;
      const save = saver(lang);
      const figures = figureRunner();
      const cdp = await page.context().newCDPSession(page);
      await page.emulateMedia({ reducedMotion: "reduce" });
      const text = catalogue[lang];
      const open = (options: Parameters<typeof openMain>[4] = {}, search = "") => openMain(app, cdp, lang, search, options);
      const ready = async () => {
        await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
        await expect.poll(() => page.evaluate(() => Boolean((window as unknown as { __halfcube?: { viewport?: unknown } }).__halfcube?.viewport)), { timeout: 30_000 }).toBe(true);
      };
      const freshSketch = async (options: Parameters<typeof openMain>[4] = {}) => {
        await open(options);
        await ready();
        await openSketchOnPlane(page);
      };

      try {
        // Chapter 2.1: the first page of the welcome screen.
        await figures.run("start-willkommen", async () => {
          await open({}, "demo=welcome");
          await expect(page.getByTestId("welcome-picture")).toBeVisible();
          await page.waitForLoadState("networkidle");
          await pointerAway(page);
          save("start-willkommen", await around(cdp, page.getByRole("dialog"), 14));
        });

        // Chapter 2.3: the finished rectangle with dimensions, fully constrained; no drawing tool, the pointer outside.
        await figures.run("start-skizze-bemasst", async () => {
          await freshSketch();
          await drawPlate(page);
          await restImageDone(page);
          await pointerAway(page);
          await frame(page, page.getByTestId("sketch-status-word"));
          save("start-skizze-bemasst", await capture(cdp, await viewBox(page)));
        });

        // Chapter 2.4: from the open sketch with the key E: the dialog "Extrude" with the selected distance and the preview body.
        await figures.run("start-extrudieren-dialog", async () => {
          await freshSketch();
          await drawPlate(page);
          await page.keyboard.press("e");
          await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
          await expect(page.getByTestId("extrude-distance")).toHaveValue(/^10/);
          await expect
            .poll(() => page.evaluate(() => (window as unknown as { __halfcube: { model: { getModelView(): { bodies: { preview: boolean }[] } } } }).__halfcube.model.getModelView().bodies.some((b) => b.preview)), { timeout: 30_000 })
            .toBe(true);
          await restImageDone(page);
          await pointerAway(page);
          await frame(page, page.getByTestId("extrude-distance").locator(".."));
          save("start-extrudieren-dialog", await capture(cdp, await viewBox(page)));
        });

        // Chapter 4.1: choosing a plane, the pointer on "Top (XY)" with its tooltip.
        await figures.run("skizze-ebene-waehlen", async () => {
          await open();
          await ready();
          await page.getByTestId("tool-sketch").click();
          await expect(page.getByTestId("pick-plane-hint")).toBeVisible();
          await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
          await hoverOriginPlane(page, "xy");
          await expect(page.getByTestId("origin-hover-tip")).toBeVisible();
          await settle(page);
          const hint = page.getByTestId("pick-plane-hint");
          const tip = page.getByTestId("origin-hover-tip");
          await frame(page, hint);
          await frame(page, tip);
          const origin = await worldPoint(page, [0, 0, 0]);
          const region = union([(await page.getByTestId("tool-sketch").boundingBox())!, (await hint.boundingBox())!, (await tip.boundingBox())!, { x: origin.x - 20, y: origin.y - 150, width: 240, height: 200 }]);
          save("skizze-ebene-waehlen", await capture(cdp, padded(region, 10)));
        });

        // Chapter 4.4: the toolbar of the tab "Sketch" with numbered groups. All five badges sit in the empty tab row, centred above their
        // group (above the button for "Finish sketch"), so no text is covered; the first group is wider than its tool row needs and starts
        // under the tabs, so its badge stands over its right part, clear of the tab names.
        await figures.run("skizze-werkzeugleiste", async () => {
          await freshSketch();
          await pointerAway(page);
          const row = page.getByTestId("tool-row");
          const group = (name: string): Locator => row.getByRole("group", { name, exact: true }).first();
          const createBox = (await group(text.main.toolbar.groupCreate).boundingBox())!;
          await badge(page, { x: createBox.x + createBox.width - 20, y: createBox.y }, 1, "t");
          await badge(page, group(text.main.toolbar.groupModify), 2, "t");
          await badge(page, group(text.sketch.toolbar.groupDimension), 3, "t");
          await badge(page, group(text.sketch.toolbar.groupConstraints), 4, "t");
          await badge(page, page.getByTestId("finish-sketch"), 5, "t");
          const bar = (await page.getByTestId("toolbar").boundingBox())!;
          save("skizze-werkzeugleiste", await capture(cdp, { x: 0, y: bar.y, width: 1280, height: bar.height + 2 }));
        });

        // Chapter 4.5: the line tool, first point on the origin, the pointer 40 mm to the right, "40" typed and not confirmed.
        await figures.run("skizze-zeichnen-eingabe", async () => {
          await freshSketch();
          await page.getByTestId("tool-line").click();
          await click(page, await sketchAt(page, 0, 0));
          await pointerToEnd(page);
          await page.keyboard.type("40", { delay: 40 });
          await expect(page.getByTestId("typed-fields")).toBeVisible();
          await settle(page);
          const square = page.getByTestId("sketch-cursor-square");
          await expect(square).toBeVisible();
          await frame(page, page.getByTestId("typed-fields"));
          await frame(page, square, 8);
          save("skizze-zeichnen-eingabe", await sketchCrop(page, cdp, await sketchAt(page, 22, 8), 520, 330));
        });

        // Chapter 4.10: snap points of a circle: the four quadrant points, the larger one is the point a click would take.
        await figures.run("skizze-fangpunkte", async () => {
          await freshSketch();
          const drawn = await page.evaluate(async () => {
            type Editor = { addCircle(c: unknown, d: unknown): Promise<{ ok: boolean }>; addLine(a: unknown, b: unknown): Promise<{ ok: boolean }> };
            const e = (window as unknown as { __halfcube: { editor: Editor } }).__halfcube.editor;
            return (await e.addCircle({ x: 30, y: 25 }, { value: 30, unit: "mm" })).ok && (await e.addLine({ x: -20, y: -5 }, { x: 80, y: -5 })).ok;
          });
          expect(drawn).toBe(true);
          await zoomSketchAt(page, await sketchAt(page, 30, 25), 3);
          await page.getByTestId("tool-circle").click();
          const quadrant = await sketchAt(page, 30, 40);
          await pointerTo(page, off(quadrant, 5, -6));
          await settle(page);
          await frameAt(page, quadrant, 11);
          save("skizze-fangpunkte", await sketchCrop(page, cdp, await sketchAt(page, 30, 25), 420, 340));
        });

        // Chapter 5.2: placing a dimension: the line clicked, the dimension line placed, the value typed and not confirmed.
        await figures.run("mass-eingabe", async () => {
          await freshSketch();
          await drawPlate(page, { width: false });
          await zoomSketchAt(page, await sketchAt(page, 30, 20), 2);
          await startDimension(page, 30, 0, 0, 36);
          await page.getByTestId("dim-input").fill("60");
          await settle(page);
          await frame(page, page.getByTestId("dim-box"));
          save("mass-eingabe", await sketchCrop(page, cdp, await sketchAt(page, 30, 8), 520, 340));
        });

        // Chapter 5.10: a formula in the value field of a dimension: the quiet result "= 20 mm", and a wrong formula: red field with its message.
        await figures.run("mass-formel", async () => {
          await freshSketch();
          // A rectangle of 40 x 25 mm with both dimensions (d0 the width, d1 the height), as the example of the manual.
          const drawn = await page.evaluate(async () => {
            type View = { points: { id: string; x: number; y: number }[]; lines: { id: string; p1: string; p2: string }[] };
            const editor = (window as unknown as { __halfcube: { editor: { addRectangle(a: unknown, b: unknown): Promise<{ ok: boolean }>; getView(): View; addDimension(k: string, r: string[], v: unknown, l: unknown): Promise<{ ok: boolean }> } } }).__halfcube.editor;
            if (!(await editor.addRectangle({ snap: "@origin" }, { x: 40, y: 25 })).ok) return false;
            const view = editor.getView();
            const at = (id: string) => view.points.find((p) => p.id === id)!;
            const bottom = view.lines.find((l) => at(l.p1).y === 0 && at(l.p2).y === 0)!;
            const left = view.lines.find((l) => at(l.p1).x === 0 && at(l.p2).x === 0)!;
            if (!(await editor.addDimension("distance", [bottom.id], { value: 40, unit: "mm" }, { x: 20, y: -8 })).ok) return false;
            return (await editor.addDimension("distance", [left.id], { value: 25, unit: "mm" }, { x: -8, y: 12 })).ok;
          });
          expect(drawn).toBe(true);
          await zoomSketchAt(page, await sketchAt(page, 20, 12), 2);
          const second = await page.evaluate(() => (window as unknown as { __halfcube: { editor: { getView(): { dimensions: { id: string }[] } } } }).__halfcube.editor.getView().dimensions[1]!.id);
          await page.getByTestId(`dim-${second}`).dblclick();
          await expect(page.getByTestId("dim-input")).toBeVisible();
          const pieces: Piece[] = [];
          await page.getByTestId("dim-input").fill("");
          await page.getByTestId("dim-input").pressSequentially("d0 / 2");
          await expect(page.getByTestId("dim-box").getByTestId("field-result")).toHaveText("= 20 mm");
          await settle(page);
          await frame(page, page.getByTestId("dim-box").getByTestId("field-result"), 3);
          pieces.push({ image: await aroundAll(cdp, [page.getByTestId("dim-box")], 40) });
          await clearMarks(page);
          await page.getByTestId("dim-input").fill("");
          await page.getByTestId("dim-input").pressSequentially("d0 / ");
          await expect(page.getByTestId("dim-input")).toHaveAttribute("aria-invalid", "true");
          await expect(page.locator("#dim-error")).toBeVisible();
          await settle(page);
          pieces.push({ image: await aroundAll(cdp, [page.getByTestId("dim-box"), page.locator("#dim-error")], 40) });
          save("mass-formel", await composeGrid(page, cdp, pieces, { columns: 2, gap: 12, fit: true }));
          await page.getByTestId("dim-input").press("Escape");
        });

        // Chapter 5.8: a dimension that contradicts the sketch: the message with the two answers. A fully constrained sketch fixes every distance
        // itself (a new dimension there becomes a reference dimension at once), so the sketch has only its width: the diagonal cannot be 50 mm.
        await figures.run("mass-widerspruch", async () => {
          await freshSketch();
          await drawPlate(page, { height: false });
          await startDiagonal(page, 50);
          await expect(page.getByTestId("sketch-reject-dialog")).toBeVisible({ timeout: 15_000 });
          await settle(page);
          await pointerAway(page);
          const dialog = page.getByRole("alertdialog").or(page.getByRole("dialog")).first();
          await frame(page, dialog.getByRole("button", { name: text.sketch.reject.asReference }));
          save("mass-widerspruch", await around(cdp, dialog, 14));
        });

        // Chapter 5.5: two lines with the constraints Horizontal and Perpendicular, their symbols in the sketch, composed with the toolbar group.
        await figures.run("mass-abhaengigkeiten", async () => {
          await freshSketch();
          const ok = await page.evaluate(async () => {
            type Editor = { addLine(a: unknown, b: unknown): Promise<{ ok: boolean }>; addConstraint(k: string, r: string[]): Promise<{ ok: boolean }>; getView(): { lines: { id: string; p1: string; p2: string }[] } };
            const e = (window as unknown as { __halfcube: { editor: Editor } }).__halfcube.editor;
            if (!(await e.addLine({ x: 10, y: 10 }, { x: 50, y: 16 })).ok) return false;
            const first = e.getView().lines[0]!;
            if (!(await e.addLine({ snap: first.p2 }, { x: 56, y: 44 })).ok) return false;
            const lines = e.getView().lines;
            if (!(await e.addConstraint("horizontal", [lines[0]!.id])).ok) return false;
            return (await e.addConstraint("perpendicular", [lines[0]!.id, lines[1]!.id])).ok;
          });
          expect(ok).toBe(true);
          await zoomSketchAt(page, await sketchAt(page, 32, 26), 4);
          await pointerAway(page);
          const symbols = page.locator("[data-testid^='constraint-']");
          await expect(symbols.first()).toBeVisible();
          const group = page.getByTestId("tool-row").getByRole("group", { name: text.sketch.toolbar.groupConstraints, exact: true }).first();
          await frame(page, group);
          const part1 = await around(cdp, group, 8);
          await clearMarks(page);
          await frame(page, symbols.first());
          const part2 = await sketchCrop(page, cdp, await sketchAt(page, 32, 26), 520, 300);
          save("mass-abhaengigkeiten", await compose(page, cdp, [part1, part2], "column", 12));
        });

        // Chapter 5.6: the three states of the palette side by side (one below the other would be taller than the window).
        await figures.run("mass-zustand", async () => {
          // At 1280 x 800 the palette is taller than the column it lives in, which scrolls: every state is shown with the column scrolled to its top, so the
          // status is what the picture holds, and the picture is the visible part of the column (the palette's hidden part is not in it).
          const toTop = () => page.getByTestId("sketch-column-scroll").evaluate((el) => { el.scrollTop = 0; });
          const column = async () => (await page.getByTestId("sketch-column-scroll").boundingBox())!;
          const frameWord = async () => {
            await toTop();
            await frame(page, page.getByTestId("sketch-status-word"), 3);
          };
          // (1) rectangle without dimensions: under-defined, the list of what is missing open.
          await freshSketch();
          await drawPlate(page, { width: false, height: false });
          await expect(page.getByTestId("sketch-status")).toHaveAttribute("data-status", "under", { timeout: 15_000 });
          const toggle = page.getByTestId("missing-chip");
          await expect(toggle).toBeVisible();
          if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
          await expect(page.getByTestId("sketch-missing")).toBeVisible();
          await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
          await pointerAway(page);
          await frameWord();
          const first = await aroundAll(cdp, [await column()], 8);
          await clearMarks(page);
          // (2) both dimensions set: fully constrained.
          await drawMissingDimensions(page);
          await expect(page.getByTestId("sketch-status")).toHaveAttribute("data-status", "full", { timeout: 15_000 });
          await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
          await pointerAway(page);
          await frameWord();
          const second = await aroundAll(cdp, [await column()], 8);
          await clearMarks(page);
          // (3) over-defined: a sketch that holds two different lengths for its bottom side (a stored document, opened in the sketch).
          await open({ doc: serializeDocument(localizeNames(overConstrainedDocument(), lang)) }, "sketch=f1");
          await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 60_000 });
          await expect(page.getByTestId("sketch-status")).toHaveAttribute("data-status", "over", { timeout: 30_000 });
          await pointerAway(page);
          await frameWord();
          const third = await aroundAll(cdp, [await column()], 8);
          await clearMarks(page);
          save("mass-zustand", await composeGrid(page, cdp, [{ image: first }, { image: second }, { image: third }], { columns: 3, gap: 12 }));
        });

        // Chapter 5.9: three regions of a fully constrained sketch, shown as inner band (left) and as full fill (right); the symbols and
        // dimensions are switched off in the palette so that the regions are what the eye sees.
        await figures.run("mass-bereiche", async () => {
          const shots: Buffer[] = [];
          for (const fill of ["band", "fill"] as const) {
            await open({ set: { sketchFill: fill } });
            await ready();
            await openSketchOnPlane(page);
            await drawPlate(page);
            await drawCircleOnSide(page);
            await expect(page.getByTestId("sketch-status")).toHaveAttribute("data-status", "full", { timeout: 15_000 });
            await page.getByTestId("show-constraints").click();
            await page.getByTestId("show-dimensions").click();
            await zoomSketchAt(page, await sketchAt(page, 40, 20), 3);
            await restImageDone(page);
            await pointerAway(page);
            shots.push(await sketchCrop(page, cdp, await sketchAt(page, 40, 20), 420, 300));
          }
          save("mass-bereiche", await composeGrid(page, cdp, shots.map((image) => ({ image })), { columns: 2, gap: 12 }));
        });

        // Chapter 6.1: a sketch on the top face: the edges of the face as projected geometry, the label naming the face.
        await figures.run("flaeche-skizze", async () => {
          await open();
          await ready();
          await buildPartA(page);
          await openSketchOnTop(page);
          await page.evaluate(() =>
            (window as unknown as { __halfcube: { editor: { addCircle(c: unknown, d: unknown): Promise<{ ok: boolean }> } } }).__halfcube.editor.addCircle({ x: 30, y: 20 }, { value: 24, unit: "mm" }),
          );
          await restImageDone(page);
          await pointerAway(page);
          await badge(page, await sketchAt(page, 52, 0), 1, "br");
          await badge(page, page.getByTestId("context-plane"), 2, "b");
          save("flaeche-skizze", await capture(cdp, await viewBox(page)));
        });

        // Chapter 6.5: right-click on a sketch in the browser: "Choose sketch plane again".
        await figures.run("flaeche-neu-waehlen", async () => {
          await open();
          await ready();
          await buildPartB(page);
          const row = page.locator("[data-testid^='tree-row-sketch:']").nth(1);
          await row.click({ button: "right" });
          await expect(page.getByTestId("sketch-plane-menu")).toBeVisible();
          await settle(page);
          const menu = page.getByTestId("sketch-plane-menu");
          await frame(page, page.getByTestId("sketch-plane-menu-repick"));
          const tree = (await page.getByTestId("browser-tree").boundingBox())!;
          save("flaeche-neu-waehlen", await capture(cdp, padded(union([tree, (await menu.boundingBox())!]), 14)));
        });

        // Chapter 6.6: a sketch whose face was lost: marked in the tree and the timeline, the status bar counts the error. (The reason is the
        // tooltip of the warning mark in the tree, which the window cuts off at its left edge, and the text of the message behind the status
        // bar; the timeline step has only an accessible name. The figure therefore shows no tooltip.)
        await figures.run("flaeche-fehlt", async () => {
          await open({ doc: serializeDocument(localizeNames(lostFaceDocument(), lang)) });
          await ready();
          await expect
            .poll(() => page.evaluate(() => (window as unknown as { __halfcube: { model: { getModelView(): { bodies: { preview: boolean }[] } } } }).__halfcube.model.getModelView().bodies.filter((b) => !b.preview).length), { timeout: 30_000 })
            .toBe(2);
          const edited = await page.evaluate(() =>
            (window as unknown as { __halfcube: { model: { commands: { run(id: string, p: unknown): Promise<{ ok: boolean }> } } } }).__halfcube.model.commands.run("extrude.edit", { feature: "f3", operation: "join", target: "b1" }),
          );
          expect(edited.ok).toBe(true);
          const step = page.getByTestId("timeline-step-f5");
          await expect(step).toHaveAttribute("data-state", "error", { timeout: 30_000 });
          await expect(page.getByTestId("status-problems")).toBeVisible({ timeout: 30_000 });
          await step.click();
          await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
          await pointerAway(page);
          await frame(page, step);
          const row = (await page.getByTestId("tree-row-sketch:f5").boundingBox())!;
          const top = Math.max(0, row.y - 40);
          save("flaeche-fehlt", await capture(cdp, { x: 0, y: top, width: 1280, height: 800 - top }));
        });
      } finally {
        await cdp.send("Emulation.clearDeviceMetricsOverride").catch(() => undefined);
        await cdp.detach().catch(() => undefined);
        await page.emulateMedia({ reducedMotion: null }).catch(() => undefined);
      }
      figures.finish();
    });
  }
});

// ---- chapter 5.3 and 5.7: the dimension tool on arcs and ellipses, and what the list says about them ------------------------------------
// Their own tests (one per language), so that they run alone: HALFCUBE_MANUAL_SHOTS=1 npm run test:e2e -- manual-screenshots-sketch -g "arcs and ellipses"

type Pair = [number, number];

/** Where the arc is now: its centre, radius, the direction of the middle of its wedge and its sweep (the solver may move it when a dimension is set). */
function wedgeOf(view: DriveView, arcId: string): { c: Pair; r: number; mid: number; sweep: number } {
  const arc = view.arcs.find((a) => a.id === arcId)!;
  const point = (id: string) => view.points.find((p) => p.id === id)!;
  const c = point(arc.center), s = point(arc.start), e = point(arc.end);
  const from = Math.atan2(s.y - c.y, s.x - c.x);
  let sweep = Math.atan2(e.y - c.y, e.x - c.x) - from;
  if (sweep <= 0) sweep += 2 * Math.PI;
  return { c: [c.x, c.y], r: Math.hypot(s.x - c.x, s.y - c.y), mid: from + sweep / 2, sweep };
}

/** A place at `mm` from the centre in the direction of the middle of the wedge (`turn` radians further round: pi is the side where the arc is not). */
const heldIn = (w: { c: Pair; mid: number }, mm: number, turn = 0): Pair => [w.c[0] + mm * Math.cos(w.mid + turn), w.c[1] + mm * Math.sin(w.mid + turn)];

/** A place on the rim of the arc, a little off the middle of its wedge (a dimension that is placed already draws its line through the middle). */
const onRim = (w: { c: Pair; r: number; mid: number; sweep: number }): Pair => heldIn(w, w.r, 0.3 * w.sweep);

/** The dimension tool as the user drives it: the key D, a click on the curve, a click for the label, the value typed, Enter. */
async function dimensionBy(page: Page, on: Pair, label: Pair, prompt: "dimensionArc" | "dimensionEllipse", value: string): Promise<void> {
  await page.keyboard.press("d");
  await expect(page.getByTestId("tool-dimension")).toHaveAttribute("aria-pressed", "true");
  await click(page, await sketchAt(page, on[0], on[1]));
  await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", prompt);
  await click(page, await sketchAt(page, label[0], label[1]));
  await expect(page.getByTestId("dim-input")).toBeVisible();
  await page.getByTestId("dim-input").fill(value);
  await page.getByTestId("dim-input").press("Enter");
  await expect(page.getByTestId("dim-input")).toHaveCount(0);
}

/** The part of the sketch view that is free for a figure: right of the hint line, left of the palette, above the navigation bar. */
async function freeArea(page: Page): Promise<Rect> {
  const host = await viewBox(page);
  const palette = (await page.getByTestId("sketch-palette").boundingBox())!;
  const bar = (await page.getByTestId("navbar").boundingBox())!;
  const left = host.x + 8, top = host.y + 90;
  return { x: left, y: top, width: palette.x - 8 - left, height: bar.y - 8 - top };
}

/** Zooms into the open sketch around a place (sketch mm) with the wheel, then pans it with the middle button until that place is in the middle of the free area. */
async function bringIntoView(page: Page, place: Pair, notches: number): Promise<Rect> {
  await zoomSketchAt(page, await sketchAt(page, place[0], place[1]), notches);
  const area = await freeArea(page);
  const want = { x: area.x + area.width / 2, y: area.y + area.height / 2 };
  const now = await sketchAt(page, place[0], place[1]);
  await page.mouse.move(now.x, now.y);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(want.x, want.y, { steps: 10 });
  await page.mouse.up({ button: "middle" });
  await expect
    .poll(async () => {
      const at = await sketchAt(page, place[0], place[1]);
      return Math.hypot(at.x - want.x, at.y - want.y);
    }, { message: "the sketch did not move to the middle of the free area", intervals: [120], timeout: 15_000 })
    .toBeLessThan(3);
  return area;
}

/** A rectangle of the given size in the middle of `area`. */
const middleOf = (area: Rect, width: number, height: number): Rect => ({ x: area.x + (area.width - width) / 2, y: area.y + (area.height - height) / 2, width, height });

/** The dimensions of the open sketch, by kind. */
const dimensionsOf = async (page: Page, kind: string) => (await readView(page)).dimensions.filter((d) => d.kind === kind);

test.describe("manual figures: dimensions of arcs and ellipses", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(600_000);

  for (const lang of languages) {
    test(`figures of the dimension tool on arcs and ellipses (${lang})`, async ({ app }) => {
      const { page } = app;
      const save = saver(lang);
      const figures = figureRunner();
      const cdp = await page.context().newCDPSession(page);
      await page.emulateMedia({ reducedMotion: "reduce" });
      const freshSketch = async () => {
        await openMain(app, cdp, lang, "");
        await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
        await expect.poll(() => page.evaluate(() => Boolean((window as unknown as { __halfcube?: { viewport?: unknown } }).__halfcube?.viewport)), { timeout: 30_000 }).toBe(true);
        await openSketchOnPlane(page);
      };
      const text = catalogue[lang];
      const deg = Math.PI / 180;

      try {
        // Chapter 5.3: arcs with their three dimensions, one for each place of the label: inside the wedge (radius), beyond the rim (arc
        // length), on the side where the arc is not (diameter). Two arcs of the same size: the radius already fixes the circle of an arc, so a
        // diameter on the same arc would only be a reference dimension (in brackets, no value field); on its own arc the diameter drives.
        await figures.run("mass-bogen", async () => {
          await freshSketch();
          const radius = 20;
          const from = 25 * deg;
          const sweep = 1.5; // radius 20 mm: the arc is 30 mm long
          const centres: Pair[] = [[18, 40], [60, 40]];
          for (const c of centres) {
            await command(page, "sketch.arc.add", {
              center: { x: c[0], y: c[1] },
              start: { x: c[0] + radius * Math.cos(from), y: c[1] + radius * Math.sin(from) },
              end: { x: c[0] + radius * Math.cos(from + sweep), y: c[1] + radius * Math.sin(from + sweep) },
            });
          }
          const [first, second] = (await readView(page)).arcs;
          const area = await bringIntoView(page, [42.5, 45.3], 14);
          // Arc 1: the label inside the wedge is the radius, beyond the rim the arc length.
          let w = wedgeOf(await readView(page), first!.id);
          await dimensionBy(page, onRim(w), heldIn(w, w.r / 2), "dimensionArc", "20");
          await expect.poll(async () => (await dimensionsOf(page, "radius")).length).toBe(1);
          w = wedgeOf(await readView(page), first!.id);
          await dimensionBy(page, onRim(w), heldIn(w, w.r + 9), "dimensionArc", "30");
          await expect.poll(async () => (await dimensionsOf(page, "arcLength")).length).toBe(1);
          // Arc 2: the label on the side where the arc is not is the diameter.
          w = wedgeOf(await readView(page), second!.id);
          await dimensionBy(page, onRim(w), heldIn(w, 12, Math.PI), "dimensionArc", "40");
          await expect.poll(async () => (await dimensionsOf(page, "diameter")).length).toBe(1);
          expect((await dimensionsOf(page, "diameter"))[0]!.driving).toBe(true);
          await page.keyboard.press("Escape");
          await settle(page);
          await pointerAway(page);
          // The three numbers, in the order the caption names them.
          const view = await readView(page);
          const labelOf = (kind: string) => page.getByTestId(`dim-${view.dimensions.find((d) => d.kind === kind)!.id}`);
          await badge(page, labelOf("radius"), 1, "r");
          await badge(page, labelOf("arcLength"), 2, "t");
          await badge(page, labelOf("diameter"), 3, "r");
          save("mass-bogen", await capture(cdp, middleOf(area, 680, 420)));
        });

        // Chapter 5.3: an ellipse with its two radii: a click near the tip of a semi-axis chooses that radius (major or minor).
        await figures.run("mass-ellipse", async () => {
          await freshSketch();
          const c: Pair = [30, 40];
          const turn = 15 * deg;
          await command(page, "sketch.ellipse.add", {
            center: { x: c[0], y: c[1] },
            majorEnd: { x: c[0] + 25 * Math.cos(turn), y: c[1] + 25 * Math.sin(turn) },
            minorRadius: "15 mm",
          });
          const ellipse = (await readView(page)).ellipses[0]!;
          const area = await bringIntoView(page, c, 14);
          // The two axes as the sketch has them: unit vectors along the major and the minor semi-axis.
          const axes = async () => {
            const v = await readView(page);
            const p = (id: string) => v.points.find((q) => q.id === id)!;
            const o = p(ellipse.center), m = p(ellipse.majorEnd), n = p(ellipse.minorEnd);
            const a = Math.hypot(m.x - o.x, m.y - o.y), b = Math.hypot(n.x - o.x, n.y - o.y);
            const major: Pair = [(m.x - o.x) / a, (m.y - o.y) / a], minor: Pair = [(n.x - o.x) / b, (n.y - o.y) / b];
            // A place of the curve at the parameter t, and a place on the axis `along` mm from the centre plus `across` mm beside it.
            const curve = (t: number): Pair => [o.x + a * Math.cos(t) * major[0] + b * Math.sin(t) * minor[0], o.y + a * Math.cos(t) * major[1] + b * Math.sin(t) * minor[1]];
            const held = (alongMajor: number, alongMinor: number): Pair => [o.x + alongMajor * major[0] + alongMinor * minor[0], o.y + alongMajor * major[1] + alongMinor * minor[1]];
            return { a, b, curve, held };
          };
          // The major radius: the click on the curve a little beside the tip of the major axis, the label beyond that tip.
          let e = await axes();
          await dimensionBy(page, e.curve(0.5), e.held(e.a + 9, 3), "dimensionEllipse", "25");
          await expect.poll(async () => (await dimensionsOf(page, "majorRadius")).length).toBe(1);
          // The minor radius: the click a little beside the tip of the minor axis, the label beyond that tip.
          e = await axes();
          await dimensionBy(page, e.curve(Math.PI / 2 - 0.5), e.held(3, e.b + 9), "dimensionEllipse", "15");
          await expect.poll(async () => (await dimensionsOf(page, "minorRadius")).length).toBe(1);
          await page.keyboard.press("Escape");
          await settle(page);
          await pointerAway(page);
          // The two numbers, in the order the caption names them.
          const view = await readView(page);
          const labelOf = (kind: string) => page.getByTestId(`dim-${view.dimensions.find((d) => d.kind === kind)!.id}`);
          await badge(page, labelOf("majorRadius"), 1, "r");
          await badge(page, labelOf("minorRadius"), 2, "r");
          save("mass-ellipse", await capture(cdp, middleOf(area, 680, 420)));
        });

        // Chapter 5.7: "What is still missing" for an arc and an ellipse. Both are placed (centre fixed) and turned (the start of the arc and the end
        // of the major axis on the horizontal axis, level with the centre), but no size is dimensioned yet, so four entries are left: the radius
        // and the length of the arc, the major and the minor radius of the ellipse. The palette is taller than the column of the 800 px window, so the
        // figure is its top part with the small field (the count) beside the list, which sits under the palette.
        await figures.run("mass-was-fehlt", async () => {
          await freshSketch();
          await command(page, "sketch.arc.add", { center: { x: -30, y: 0 }, start: { x: -10, y: 0 }, end: { x: -30 + 20 * Math.cos(1.5), y: 20 * Math.sin(1.5) } });
          await command(page, "sketch.ellipse.add", { center: { x: 30, y: 0 }, majorEnd: { x: 55, y: 0 }, minorRadius: "15 mm" });
          const view = await readView(page);
          const arc = view.arcs[0]!, ellipse = view.ellipses[0]!;
          await command(page, "sketch.constraint.add", { kind: "fix", refs: [arc.center] });
          await command(page, "sketch.constraint.add", { kind: "pointOnCurve", refs: [arc.start, "@axisU"] });
          await command(page, "sketch.constraint.add", { kind: "fix", refs: [ellipse.center] });
          await command(page, "sketch.constraint.add", { kind: "pointOnCurve", refs: [ellipse.majorEnd, "@axisU"] });
          await expect(page.getByTestId("missing-chip")).toHaveAttribute("data-state", "open");
          await expect(page.getByTestId("missing-chip-count")).toHaveText("4");
          await page.getByTestId("missing-chip").click();
          await expect(page.getByTestId("sketch-missing")).toBeVisible();
          const entries = page.getByTestId("sketch-missing").locator("li");
          const kinds = await entries.evaluateAll((items) => items.map((li) => li.querySelector("button")?.getAttribute("data-kind")));
          expect(kinds, "the list should name exactly the radius and the length of the arc and the two radii of the ellipse").toEqual(["radius", "arcLength", "majorRadius", "minorRadius"]);
          await expect(page.getByTestId("missing-radius")).toContainText(text.sketch.missing.radiusArcLabel);
          await expect(page.getByTestId("missing-majorRadius")).toContainText(text.sketch.missing.majorRadiusLabel);
          await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
          await pointerAway(page);
          const scroll = page.getByTestId("sketch-column-scroll");
          // The slim scroll bar of the column shows only while it scrolls (the figure shows the column at rest): it is hidden for the shots.
          const hideScrollBar = () => page.evaluate(() => document.querySelectorAll<HTMLElement>("[data-scroll-thumb]").forEach((t) => { t.style.visibility = "hidden"; }));
          // The top of the palette with the small field, framed.
          await scroll.evaluate((el) => { el.scrollTop = 0; });
          await hideScrollBar();
          await settle(page);
          const palette = (await page.getByTestId("sketch-palette").boundingBox())!;
          const status = (await page.getByTestId("sketch-status").boundingBox())!;
          await frame(page, page.getByTestId("missing-chip"), 3);
          const top = await capture(cdp, { x: palette.x - 4, y: palette.y, width: palette.width + 8, height: status.y + status.height - palette.y + 5 });
          await clearMarks(page);
          // The list, brought into view under the palette (the column scrolls to its end).
          await scroll.evaluate((el) => { el.scrollTop = el.scrollHeight; });
          await hideScrollBar();
          await settle(page);
          const list = page.getByTestId("sketch-missing");
          const listBox = (await list.boundingBox())!;
          const column = (await scroll.boundingBox())!;
          expect(listBox.y, "the list must lie inside the visible column").toBeGreaterThanOrEqual(column.y);
          expect(listBox.y + listBox.height, "the list must lie inside the visible column").toBeLessThanOrEqual(column.y + column.height + 1);
          const entriesImage = await aroundAll(cdp, [list], 4);
          save("mass-was-fehlt", await composeGrid(page, cdp, [{ image: top }, { image: entriesImage }], { columns: 2, gap: 12 }));
          await page.getByTestId("missing-chip").click();
        });
      } finally {
        await cdp.send("Emulation.clearDeviceMetricsOverride").catch(() => undefined);
        await cdp.detach().catch(() => undefined);
        await page.emulateMedia({ reducedMotion: null }).catch(() => undefined);
      }
      figures.finish();
    });
  }
});
