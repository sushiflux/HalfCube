// Captures the figures of the constraints of the sketch for the user manual (docs/handbuch/de and docs/handbuch/en, folder "bilder"): the sketch constraints, "Sketch:
// constraints". The file names start with "skizze-abhaengigkeit-" (the figure of the whole toolbar, "skizze-werkzeugleiste", is made by
// manual-screenshots-sketch.spec.ts).
// Runs only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder):
//   HALFCUBE_MANUAL_SHOTS=1 npm run test:e2e -- manual-screenshots-sketch-constraints
// HALFCUBE_FIGURES=name,name limits the run to those figures (the file names without ".png").
// The program is the suite's Electron program (inactive window on the secondary monitor); the figures are captured through the DevTools protocol at
// 1280 x 800 CSS pixels and scale 2, theme "Präzision", light, the program in the language of the manual, made-up demo shapes only. A figure that fails
// does not stop the others; the test names every failed one at the end.
import type { CDPSession, Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { serializeDocument } from "../../../app/src/document/validate.ts";
import { document as sampleDocument, rectangle } from "../../fixtures/engine/cases.ts";
import {
  badge, capture, clearMarks, compose, figureRunner, frame, languages, manualDisabled, openMain, padded, pointerAway, saver, settle, sketchAt, union, VIEWPORT, zoomSketchAt,
  type Point, type Rect,
} from "../support/manual-shots.ts";
import { openSketchOnPlane } from "../support/manual-parts.ts";
import { command, pxPerMm, sessionState } from "../support/sketch-drive.ts";
import { chooseConstraint, pickCurve, pickPoint } from "../support/sketch-constraints.ts";
import { readSketch } from "../support/sketch-modify.ts";

const only = (process.env.HALFCUBE_FIGURES ?? "").split(",").filter((n) => n !== "");

/** Zooms the open sketch with the wheel around a sketch point until it shows at least `target` pixels per millimetre. */
async function zoomTo(page: Page, uv: [number, number], target: number): Promise<void> {
  for (let i = 0; i < 14 && (await pxPerMm(page)) < target; i++) await zoomSketchAt(page, await sketchAt(page, uv[0], uv[1]), 1);
}

/** A picture of `width` x `height` CSS pixels centred on a page point, moved to stay clear of the palette at the right and the hint at the top. */
async function viewCrop(page: Page, cdp: CDPSession, centre: Point, width: number, height: number, withHint = false): Promise<Buffer> {
  const palette = await page.getByTestId("sketch-palette").boundingBox();
  const prompt = await page.getByTestId("sketch-prompt").boundingBox();
  let x = centre.x - width / 2;
  if (palette && x + width > palette.x - 8) x = palette.x - 8 - width;
  x = Math.max(0, x);
  let y = centre.y - height / 2;
  if (!withHint && prompt && y < prompt.y + prompt.height + 8) y = prompt.y + prompt.height + 8;
  y = Math.min(Math.max(0, y), VIEWPORT.height - height);
  return capture(cdp, { x, y, width, height });
}

test.describe("manual figures: constraints of the sketch", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(900_000);

  for (const lang of languages) {
    test(`figures of the constraints (${lang})`, async ({ app }) => {
      const { page } = app;
      const save = saver(lang);
      const runner = figureRunner();
      const figures = { run: (name: string, work: () => Promise<void>) => (only.length === 0 || only.includes(name) ? runner.run(name, work) : Promise.resolve()) };
      const cdp = await page.context().newCDPSession(page);
      await page.emulateMedia({ reducedMotion: "reduce" });
      const freshSketch = async (options: Parameters<typeof openMain>[4] = {}, search = "") => {
        await openMain(app, cdp, lang, search, options);
        if (search === "") {
          await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
          await expect.poll(() => page.evaluate(() => Boolean((window as unknown as { __halfcube?: { viewport?: unknown } }).__halfcube?.viewport)), { timeout: 30_000 }).toBe(true);
          await openSketchOnPlane(page);
        } else {
          await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 60_000 });
        }
        await pointerAway(page);
      };
      const line = (a: [number, number], b: [number, number]) => command(page, "sketch.line.add", { start: { x: a[0], y: a[1] }, end: { x: b[0], y: b[1] } });
      const add = (kind: string, refs: string[]) => command(page, "sketch.constraint.add", { kind, refs });
      /** The symbols of the constraints made after the `from`-th one, numbered in that order, the number above the symbol. */
      const number = async (from: number): Promise<void> => {
        const list = (await readSketch(page)).constraints.slice(from);
        for (const [i, c] of list.entries()) {
          await badge(page, page.getByTestId(`constraint-${c.id}`), i + 1, "t");
          // A constraint on two elements has a second symbol at the second element, with the same number.
          const second = page.getByTestId(`constraint-${c.id}#2`);
          if (await second.count()) await badge(page, second, i + 1, "t");
        }
      };
      const known = async (): Promise<number> => (await readSketch(page)).constraints.length;

      try {
        // The group "Constraints" with its menu: the eight tools with buttons, then the families of the menu; the group name framed.
        await figures.run("skizze-abhaengigkeit-leiste", async () => {
          await freshSketch();
          const name = page.getByTestId("toolgroup-constraints-menu");
          await name.click();
          const list = page.getByTestId("toolgroup-constraints-list");
          await expect(list).toBeVisible();
          await pointerAway(page);
          await frame(page, name, 3);
          const group = (await page.getByTestId("tool-coincident").locator("xpath=ancestor::*[@role='group'][1]").boundingBox())!;
          save("skizze-abhaengigkeit-leiste", await capture(cdp, padded(union([group, (await name.boundingBox())!, (await list.boundingBox())!]), 10)));
        });

        // Coincident: two ends that were drawn apart are one point now; the symbol sits at the point.
        await figures.run("skizze-abhaengigkeit-koinzident", async () => {
          await freshSketch();
          await line([-40, 0], [-4, 12]);
          await line([-4, 12], [30, 2]);
          const s = await readSketch(page);
          await zoomTo(page, [-5, 8], 6);
          const [a, b] = [s.lines[0]!, s.lines[1]!];
          const from = await known();
          await add("coincident", [a.p2, b.p1]);
          await settle(page);
          await pointerAway(page);
          await number(from);
          save("skizze-abhaengigkeit-koinzident", await viewCrop(page, cdp, await sketchAt(page, -5, 8), 560, 300));
        });

        // Horizontal and Vertical: one line of each, the symbol on the line.
        await figures.run("skizze-abhaengigkeit-waagerecht-senkrecht", async () => {
          await freshSketch();
          await line([-40, -10], [10, -4]);
          await line([30, -20], [36, 30]);
          const s = await readSketch(page);
          await zoomTo(page, [0, 5], 5);
          const from = await known();
          await add("horizontal", [s.lines[0]!.id]);
          await add("vertical", [s.lines[1]!.id]);
          await settle(page);
          await pointerAway(page);
          await number(from);
          save("skizze-abhaengigkeit-waagerecht-senkrecht", await viewCrop(page, cdp, await sketchAt(page, 0, 5), 560, 340));
        });

        // Fix: a point and the end of a line that cannot move any more.
        await figures.run("skizze-abhaengigkeit-fest", async () => {
          await freshSketch();
          await line([-30, -10], [20, 14]);
          const s = await readSketch(page);
          await zoomTo(page, [-5, 2], 6);
          const from = await known();
          await add("fix", [s.lines[0]!.p1]);
          await add("fix", [s.lines[0]!.p2]);
          await settle(page);
          await pointerAway(page);
          await number(from);
          save("skizze-abhaengigkeit-fest", await viewCrop(page, cdp, await sketchAt(page, -5, 2), 560, 300));
        });

        // Tangent: a circle and a line that touches it, an arc and a line that runs on from its end.
        await figures.run("skizze-abhaengigkeit-tangential", async () => {
          await freshSketch();
          await command(page, "sketch.circle.add", { center: { x: -22, y: 12 }, diameter: "30 mm" });
          await line([-50, -14], [-2, -12]);
          await command(page, "sketch.arc.add", { center: { x: 30, y: 8 }, start: { x: 42, y: 8 }, end: { x: 30, y: 20 } });
          const s = await readSketch(page);
          const arc = s.arcs[0]!;
          await command(page, "sketch.line.add", { start: { snap: arc.end }, end: { x: 8, y: 30 } });
          const t = await readSketch(page);
          await zoomTo(page, [4, 12], 5);
          const from = await known();
          await add("tangent", [t.lines[0]!.id, s.circles[0]!.id]);
          await add("tangent", [t.lines[1]!.id, arc.id]);
          await settle(page);
          await pointerAway(page);
          await number(from);
          save("skizze-abhaengigkeit-tangential", await viewCrop(page, cdp, await sketchAt(page, 4, 12), 700, 380));
        });

        // Parallel and Perpendicular.
        await figures.run("skizze-abhaengigkeit-parallel-senkrecht", async () => {
          await freshSketch();
          await line([-44, -10], [-4, 4]);
          await line([-40, 20], [2, 28]);
          await line([20, -14], [44, 14]);
          await line([14, 16], [30, 30]);
          const s = await readSketch(page);
          await zoomTo(page, [0, 8], 5);
          const from = await known();
          await add("parallel", [s.lines[0]!.id, s.lines[1]!.id]);
          await add("perpendicular", [s.lines[2]!.id, s.lines[3]!.id]);
          await settle(page);
          await pointerAway(page);
          await number(from);
          save("skizze-abhaengigkeit-parallel-senkrecht", await viewCrop(page, cdp, await sketchAt(page, 0, 8), 640, 360));
        });

        // Equal: two circles and two lines of the same size.
        await figures.run("skizze-abhaengigkeit-gleich", async () => {
          await freshSketch();
          await command(page, "sketch.arc.add", { center: { x: -34, y: 14 }, start: { x: -21, y: 14 }, end: { x: -34, y: 27 } });
          await command(page, "sketch.arc.add", { center: { x: -4, y: 14 }, start: { x: 5, y: 14 }, end: { x: -4, y: 23 } });
          await line([14, 0], [48, 6]);
          await line([14, 24], [40, 26]);
          const s = await readSketch(page);
          await zoomTo(page, [6, 14], 5);
          const from = await known();
          await add("equal", [s.arcs[0]!.id, s.arcs[1]!.id]);
          await add("equal", [s.lines[0]!.id, s.lines[1]!.id]);
          await settle(page);
          await pointerAway(page);
          await number(from);
          save("skizze-abhaengigkeit-gleich", await viewCrop(page, cdp, await sketchAt(page, 6, 14), 640, 340));
        });

        // Point on curve and Midpoint (the first family of the menu).
        await figures.run("skizze-abhaengigkeit-punkt-auf-kurve-mitte", async () => {
          await freshSketch();
          await command(page, "sketch.circle.add", { center: { x: -24, y: 12 }, diameter: "30 mm" });
          await line([6, 0], [46, 6]);
          await line([-8, 30], [20, 24]);
          const s = await readSketch(page);
          await zoomTo(page, [4, 14], 5);
          const from = await known();
          await add("pointOnCurve", [s.lines[1]!.p1, s.circles[0]!.id]);
          await add("midpoint", [s.lines[1]!.p2, s.lines[0]!.id]);
          await settle(page);
          await pointerAway(page);
          await number(from);
          save("skizze-abhaengigkeit-punkt-auf-kurve-mitte", await viewCrop(page, cdp, await sketchAt(page, 4, 14), 640, 340));
        });

        // Concentric, Collinear and Symmetric (the second family of the menu).
        await figures.run("skizze-abhaengigkeit-konzentrisch-kollinear-symmetrisch", async () => {
          await freshSketch();
          await command(page, "sketch.arc.add", { center: { x: -36, y: 10 }, start: { x: -21, y: 10 }, end: { x: -36, y: 25 } });
          await command(page, "sketch.arc.add", { center: { x: -30, y: 8 }, start: { x: -23, y: 8 }, end: { x: -30, y: 15 } });
          await line([4, -6], [24, -2]);
          await line([34, 4], [52, 8]);
          await line([-14, 22], [-4, 24]);
          await line([16, 21], [26, 24]);
          await line([4, 14], [4.5, 40]);
          const s = await readSketch(page);
          await zoomTo(page, [8, 14], 4);
          const from = await known();
          await add("concentric", [s.arcs[0]!.id, s.arcs[1]!.id]);
          await add("collinear", [s.lines[0]!.id, s.lines[1]!.id]);
          await add("symmetric", [s.lines[2]!.p2, s.lines[3]!.p1, s.lines[4]!.id]);
          await settle(page);
          await pointerAway(page);
          await number(from);
          save("skizze-abhaengigkeit-konzentrisch-kollinear-symmetrisch", await viewCrop(page, cdp, await sketchAt(page, 6, 14), 700, 380));
        });

        // Curvature: an arc and a spline that run on into each other with the same tangent and the same curvature.
        await figures.run("skizze-abhaengigkeit-kruemmung", async () => {
          await freshSketch();
          await command(page, "sketch.arc.add", { center: { x: -10, y: 0 }, start: { x: 30, y: 0 }, end: { x: -10, y: 40 } });
          const arc = (await readSketch(page)).arcs[0]!;
          await command(page, "sketch.spline.add", { kind: "control", degree: 3, points: [{ snap: arc.end }, { x: -40, y: 40 }, { x: -62, y: 20 }, { x: -64, y: -14 }] });
          const s = await readSketch(page);
          await zoomTo(page, [-20, 14], 4);
          const from = await known();
          await add("curvature", [arc.id, s.splines[0]!.id]);
          await settle(page);
          await pointerAway(page);
          await number(from);
          save("skizze-abhaengigkeit-kruemmung", await viewCrop(page, cdp, await sketchAt(page, -16, 14), 700, 380));
        });

        // "Automatic": the entry of the menu (group name framed) ...
        await figures.run("skizze-abhaengigkeit-automatisch-menue", async () => {
          await freshSketch();
          const name = page.getByTestId("toolgroup-constraints-menu");
          await name.click();
          await expect(page.getByTestId("toolgroup-constraints-list")).toBeVisible();
          await pointerAway(page);
          await frame(page, page.getByTestId("toolmenu-auto"), 3);
          const group = (await page.getByTestId("tool-coincident").locator("xpath=ancestor::*[@role='group'][1]").boundingBox())!;
          save("skizze-abhaengigkeit-automatisch-menue", await capture(cdp, padded(union([group, (await name.boundingBox())!, (await page.getByTestId("toolgroup-constraints-list").boundingBox())!]), 10)));
        });

        // ... and its result: an outline drawn loosely, the constraints it got, the hint line with the number.
        await figures.run("skizze-abhaengigkeit-automatisch", async () => {
          await freshSketch();
          const rect: [number, number][] = [[-40, -4], [20, -4.2], [20.1, 30], [-40, 30.1]];
          for (let i = 0; i < 4; i++) await line(rect[i]!, rect[(i + 1) % 4]!);
          await zoomTo(page, [-10, 13], 5);
          await chooseConstraint(page, "auto");
          await expect.poll(async () => (await readSketch(page)).constraints.length).toBe(8);
          await settle(page);
          await pointerAway(page);
          await frame(page, page.getByTestId("sketch-prompt"), 3);
          const hint = (await page.getByTestId("sketch-prompt").boundingBox())!;
          const lower = await sketchAt(page, -40, -4);
          const upper = await sketchAt(page, 20, 30);
          save("skizze-abhaengigkeit-automatisch", await capture(cdp, padded(union([hint, { x: Math.min(lower.x, upper.x), y: Math.min(lower.y, upper.y), width: Math.abs(upper.x - lower.x), height: Math.abs(upper.y - lower.y) }]), 40)));
        });

        // The setting "when finishing": the row on the page "Sketch" of the settings dialog.
        await figures.run("skizze-abhaengigkeit-automatisch-einstellung", async () => {
          await freshSketch();
          await page.getByTestId("settings-button").click();
          await page.getByTestId("settings-tab-sketch").click();
          const row = page.getByTestId("setting-sketch-auto-on-finish");
          await expect(row).toBeVisible();
          await pointerAway(page);
          await frame(page, row, 4);
          const dialog = page.getByTestId("settings-dialog");
          save("skizze-abhaengigkeit-automatisch-einstellung", await capture(cdp, padded((await dialog.boundingBox())!, 12)));
          await page.keyboard.press("Escape");
        });

        // Partly determined: a text with its anchor and its direction point fixed; the symbol in the notice state and the box under the palette.
        // The window is 1280 x 800 like every other figure: the column under the palette scrolls, so the box is scrolled into view (the palette's top lies above it then).
        await figures.run("skizze-abhaengigkeit-teilweise", async () => {
          await freshSketch();
          await command(page, "sketch.ellipse.add", { center: { x: -20, y: 14 }, majorEnd: { x: 8, y: 14 }, minorRadius: "12 mm" });
          const e = (await readSketch(page)).ellipses[0]!;
          await zoomTo(page, [-16, 14], 6);
          await chooseConstraint(page, "fix");
          await pickPoint(page, e.center);
          await pickPoint(page, e.majorEnd);
          await pickPoint(page, e.minorEnd);
          await expect.poll(async () => (await readSketch(page)).constraints.length).toBe(3);
          const box = page.getByTestId("sketch-status-partial");
          await expect(box).toBeVisible();
          await page.keyboard.press("Escape");
          await box.scrollIntoViewIfNeeded();
          await pointerAway(page);
          const partial = (await readSketch(page)).constraints[2]!;
          await badge(page, page.getByTestId(`constraint-${partial.id}`), 1, "t");
          await badge(page, box, 2, "l");
          await frame(page, box, 3);
          const column = (await page.getByTestId("sketch-column-scroll").boundingBox())!;
          // The column is scrolled by the box: the top of the palette is cut off (the display has six rows now), so the picture starts a little above the first
          // checkbox of the display that is wholly in view; above it the next one would be cut in half.
          let top = column.y;
          for (const id of ["show-constraints", "show-dimensions", "show-profile", "show-points", "show-helpers", "show-projected"]) {
            const row = (await page.getByTestId(id).locator("xpath=..").boundingBox())!; // the whole row (its label), not only the 18 px box
            if (row.y >= column.y + 2) {
              top = row.y - 6;
              break;
            }
          }
          const shown: Rect = { x: column.x, y: top, width: column.width, height: column.y + column.height - top };
          const left = await sketchAt(page, -50, 2);
          // Up to v = 38 mm: the lock of the top point and its number badge lie above the top of the ellipse (v = 26 mm).
          const right = await sketchAt(page, 8, 38);
          const area: Rect = { x: Math.min(left.x, right.x), y: Math.min(left.y, right.y), width: Math.abs(right.x - left.x), height: Math.abs(right.y - left.y) };
          // The box lies inside the column's visible part, so the lower part of the column and the ellipse area are what the figure shows.
          const boxRect = (await box.boundingBox())!;
          expect(boxRect.y + boxRect.height).toBeLessThanOrEqual(column.y + column.height + 1);
          save("skizze-abhaengigkeit-teilweise", await capture(cdp, padded(union([area, shown]), 12)));
        });

        // The refusal: a line with both ends fixed cannot also be made horizontal; the dialog names the two fixes.
        await figures.run("skizze-abhaengigkeit-abgelehnt", async () => {
          await freshSketch();
          await line([-30, -6], [26, 14]);
          const l = (await readSketch(page)).lines[0]!;
          await zoomTo(page, [-2, 4], 5);
          await chooseConstraint(page, "fix");
          await pickPoint(page, l.p1);
          await pickPoint(page, l.p2);
          await expect.poll(async () => (await readSketch(page)).constraints.length).toBe(2);
          await chooseConstraint(page, "horizontal");
          await pickCurve(page, l.id);
          const dialog = page.getByTestId("sketch-reject-dialog");
          await expect(dialog).toBeVisible();
          await pointerAway(page);
          const box = page.locator("[role='dialog']").filter({ has: dialog }).first();
          save("skizze-abhaengigkeit-abgelehnt", await capture(cdp, padded((await (await box.count() ? box : dialog).boundingBox())!, 12)));
          await page.keyboard.press("Escape");
        });

        // The states of a symbol side by side: ok, partly determined (notice), contradicting (error with the corner mark).
        await figures.run("skizze-abhaengigkeit-zustaende", async () => {
          await freshSketch();
          await line([-40, -6], [-4, -6]);
          await command(page, "sketch.ellipse.add", { center: { x: 20, y: 14 }, majorEnd: { x: 44, y: 14 }, minorRadius: "10 mm" });
          const s = await readSketch(page);
          const e = s.ellipses[0]!;
          await zoomTo(page, [4, 4], 6);
          await add("horizontal", [s.lines[0]!.id]);
          for (const p of [e.center, e.majorEnd, e.minorEnd]) await add("fix", [p]);
          await expect.poll(async () => (await readSketch(page)).constraints.map((c) => (c as { state?: string }).state)).toContain("partiallyRedundant");
          await pointerAway(page);
          const all = (await readSketch(page)).constraints as { id: string; state?: string }[];
          const ok = all.find((c) => c.state === "ok")!;
          const partial = all.find((c) => c.state === "partiallyRedundant")!;
          const crop = async (id: string): Promise<Buffer> => {
            const b = (await page.getByTestId(`constraint-${id}`).boundingBox())!;
            return capture(cdp, padded(b, 14));
          };
          const pieces = [await crop(ok.id), await crop(partial.id)];
          // The third state needs a sketch whose constraints contradict each other: a stored document (the editor never commits one itself).
          const conflicting = sampleDocument(rectangle(3));
          (conflicting.timeline[0] as unknown as { sketch: { constraints: unknown[] } }).sketch.constraints.push({ id: "k8", kind: "coincident", refs: ["p3", "p1"] });
          await freshSketch({ doc: serializeDocument(conflicting) }, "sketch=f1");
          await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 60_000 });
          await expect(page.locator("[data-state='conflict']").first()).toBeVisible({ timeout: 30_000 });
          await pointerAway(page);
          const bad = (await page.locator("[data-state='conflict']").first().boundingBox())!;
          pieces.push(await capture(cdp, padded(bad, 14)));
          save("skizze-abhaengigkeit-zustaende", await compose(page, cdp, pieces, "row", 24));
        });

        // The marked symbol (selected) and the symbol the pointer is on, with the elements it is about lit in the view.
        await figures.run("skizze-abhaengigkeit-symbol-hover", async () => {
          await freshSketch();
          await line([-40, -10], [10, 6]);
          await line([-40, 20], [10, 36]);
          const s = await readSketch(page);
          await zoomTo(page, [-15, 14], 6);
          const from = await known();
          await add("parallel", [s.lines[0]!.id, s.lines[1]!.id]);
          await settle(page);
          const c = (await readSketch(page)).constraints[from]!;
          await page.getByTestId(`constraint-${c.id}`).hover();
          await settle(page);
          expect((await sessionState(page)).tool).toBe("select");
          save("skizze-abhaengigkeit-symbol-hover", await viewCrop(page, cdp, await sketchAt(page, -15, 14), 560, 340));
        });
      } finally {
        await clearMarks(page).catch(() => undefined);
        await cdp.send("Emulation.clearDeviceMetricsOverride").catch(() => undefined);
        await cdp.detach().catch(() => undefined);
        await page.emulateMedia({ reducedMotion: null }).catch(() => undefined);
      }
      runner.finish();
    });
  }
});
