// Captures the figures of the new sketch tools of the user manual (docs/handbuch/de and docs/handbuch/en, folder "bilder"): sections 4.14 to 4.29
// and 5.9 (the letters of a text as areas).
// Runs only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder):
//   HALFCUBE_MANUAL_SHOTS=1 npm run test:e2e -- manual-screenshots-sketch-create
// HALFCUBE_FIGURES=name,name limits the run to those figures (the file names without ".png").
// The program is the suite's Electron program (inactive window on the secondary monitor); the figures are captured through the DevTools
// protocol at 1280 x 800 CSS pixels and scale 2, theme "Präzision", light, the program in the language of the manual, made-up demo
// shapes only. A figure that fails does not stop the others; the test names every failed one at the end.
import type { CDPSession, Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import {
  badge, capture, clearMarks, compose, figureRunner, frame, languages, manualDisabled, openMain, padded, pointerAway, restImageDone, saver, settle, sketchAt, standardView, union, VIEWPORT,
  worldPoint, zoomSketchAt, type Point, type Rect,
} from "../support/manual-shots.ts";
import { openSketchOnPlane } from "../support/manual-parts.ts";
import { chooseTool, command, pxPerMm, readView, selectIds } from "../support/sketch-drive.ts";

const only = (process.env.HALFCUBE_FIGURES ?? "").split(",").filter((n) => n !== "");

/** A click with the real mouse that leaves the pointer where it is (drawing goes on). */
async function click(page: Page, at: Point): Promise<void> {
  await page.mouse.move(at.x, at.y, { steps: 4 });
  await page.mouse.down();
  await page.mouse.up();
}

/** The pointer to a page point in a few steps. */
const pointerTo = (page: Page, at: Point): Promise<void> => page.mouse.move(at.x, at.y, { steps: 8 });

/** Clicks the sketch points (u, v) one after the other. */
async function clickSketch(page: Page, ...points: [number, number][]): Promise<void> {
  for (const [u, v] of points) await click(page, await sketchAt(page, u, v));
}

/** Zooms the open sketch with the wheel around a sketch point until it shows at least `target` pixels per millimetre. */
async function zoomTo(page: Page, uv: [number, number], target: number): Promise<void> {
  for (let i = 0; i < 14 && (await pxPerMm(page)) < target; i++) await zoomSketchAt(page, await sketchAt(page, uv[0], uv[1]), 1);
}

/**
 * A picture of `width` x `height` CSS pixels centred on a page point, moved so that it holds neither the palette at the right nor the hint
 * at the top of the view (the figure shows the drawing); cut to the page.
 */
async function viewCrop(page: Page, cdp: CDPSession, centre: Point, width: number, height: number): Promise<Buffer> {
  const palette = await page.getByTestId("sketch-palette").boundingBox();
  const prompt = await page.getByTestId("sketch-prompt").boundingBox();
  let x = centre.x - width / 2;
  if (palette && x + width > palette.x - 8) x = palette.x - 8 - width;
  x = Math.max(0, x);
  let y = centre.y - height / 2;
  if (prompt && y < prompt.y + prompt.height + 8) y = prompt.y + prompt.height + 8;
  y = Math.min(Math.max(0, y), VIEWPORT.height - height);
  return capture(cdp, { x, y, width, height });
}

test.describe("manual figures: sketch tools", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(900_000);

  for (const lang of languages) {
    test(`figures of sections 4.14 to 4.29 (${lang})`, async ({ app }) => {
      const { page } = app;
      const save = saver(lang);
      const runner = figureRunner();
      const figures = { run: (name: string, work: () => Promise<void>) => (only.length === 0 || only.includes(name) ? runner.run(name, work) : Promise.resolve()) };
      const cdp = await page.context().newCDPSession(page);
      await page.emulateMedia({ reducedMotion: "reduce" });
      const open = (options: Parameters<typeof openMain>[4] = {}, search = "") => openMain(app, cdp, lang, search, options);
      const freshSketch = async () => {
        await open();
        await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
        await expect.poll(() => page.evaluate(() => Boolean((window as unknown as { __halfcube?: { viewport?: unknown } }).__halfcube?.viewport)), { timeout: 30_000 }).toBe(true);
        await openSketchOnPlane(page);
        await pointerAway(page);
      };
      const typed = (id: string) => page.getByTestId(`typed-${id}`);

      try {
        // Section 4.14: the menu under "Create" with its families, the group name framed.
        await figures.run("skizze-erstellen-menue", async () => {
          await freshSketch();
          const name = page.getByTestId("toolgroup-create-menu");
          await name.click();
          const list = page.getByTestId("toolgroup-create-list");
          await expect(list).toBeVisible();
          await pointerAway(page);
          await frame(page, name, 3);
          const group = (await page.getByTestId("tool-row").getByRole("group").first().boundingBox())!;
          const region = union([group, (await name.boundingBox())!, (await list.boundingBox())!]);
          save("skizze-erstellen-menue", await capture(cdp, padded(region, 10)));
        });

        // Section 4.16: the rectangle by 3 points, the first edge set, the width follows the pointer; length and width in their fields.
        await figures.run("skizze-rechteck-3-punkte", async () => {
          await freshSketch();
          await chooseTool(page, "rectangle3p");
          await zoomTo(page, [18, 20], 5);
          await clickSketch(page, [-4, 2], [38, 18]);
          await pointerTo(page, await sketchAt(page, 20, 38));
          await expect(typed("width")).toBeVisible();
          await expect(typed("length")).toBeVisible();
          await settle(page);
          await badge(page, typed("length"), 1, "l");
          await badge(page, typed("width"), 2, "l");
          save("skizze-rechteck-3-punkte", await viewCrop(page, cdp, await sketchAt(page, 18, 22), 640, 420));
        });

        // Section 4.19: the polygon inside a circle: 6 sides and the diameter 44 typed, the auxiliary circle through the corners.
        await figures.run("skizze-polygon-innen", async () => {
          await freshSketch();
          await chooseTool(page, "polygonInner");
          await zoomTo(page, [0, 24], 5);
          await click(page, await sketchAt(page, 0, 24));
          await pointerTo(page, await sketchAt(page, 22, 32));
          await expect(typed("sides")).toBeVisible();
          await page.keyboard.type("6", { delay: 40 });
          await page.keyboard.press("Tab");
          await page.keyboard.type("44", { delay: 40 });
          await settle(page);
          await badge(page, typed("sides"), 1, "l");
          await badge(page, typed("diameter"), 2, "t");
          save("skizze-polygon-innen", await viewCrop(page, cdp, await sketchAt(page, 0, 24), 640, 420));
        });

        // Section 4.20: the straight slot by the centres of its ends: both centres set, the width follows the pointer.
        await figures.run("skizze-langloch", async () => {
          await freshSketch();
          await chooseTool(page, "slotCenters");
          await zoomTo(page, [0, 18], 5);
          await clickSketch(page, [-22, 14], [22, 14]);
          await pointerTo(page, await sketchAt(page, 8, 28));
          await expect(typed("width")).toBeVisible();
          await settle(page);
          await badge(page, typed("width"), 1, "t");
          save("skizze-langloch", await viewCrop(page, cdp, await sketchAt(page, 0, 18), 640, 360));
        });

        // Section 4.21: the ellipse: the first radius typed (30), the second radius follows the pointer.
        await figures.run("skizze-ellipse", async () => {
          await freshSketch();
          await chooseTool(page, "ellipse");
          await zoomTo(page, [-12, 20], 5);
          await click(page, await sketchAt(page, -12, 20));
          await pointerTo(page, await sketchAt(page, 14, 24));
          await page.keyboard.type("26", { delay: 40 });
          await page.keyboard.press("Enter");
          await pointerTo(page, await sketchAt(page, -14, 36));
          await expect(typed("radius2")).toBeVisible();
          await expect(typed("radius1")).toBeVisible();
          await settle(page);
          await badge(page, typed("radius1"), 1, "r");
          await badge(page, typed("radius2"), 2, "l");
          save("skizze-ellipse", await viewCrop(page, cdp, await sketchAt(page, -12, 20), 640, 420));
        });

        // Section 4.22: the spline through five points: four set, the fifth is the pointer; the hint names how to end the spline (second piece).
        await figures.run("skizze-spline-punkte", async () => {
          await freshSketch();
          await chooseTool(page, "splineFit");
          await zoomTo(page, [4, 20], 4.5);
          await clickSketch(page, [-30, 8], [-12, 32], [6, 12], [24, 34]);
          await pointerTo(page, await sketchAt(page, 38, 16));
          await settle(page);
          const prompt = page.getByTestId("sketch-prompt");
          await expect(prompt).toBeVisible();
          await frame(page, prompt, 3);
          const hint = await capture(cdp, padded((await prompt.boundingBox())!, 8));
          await clearMarks(page);
          const drawing = await viewCrop(page, cdp, await sketchAt(page, 4, 22), 600, 300);
          save("skizze-spline-punkte", await compose(page, cdp, [hint, drawing], "column", 10));
        });

        // Section 4.22: the closed spline: five points are set, the pointer stands on the first one (it snaps there); the hint says that a click closes
        // the curve, the preview shows it closed (badge 1 = the first point, the frame = the hint).
        await figures.run("skizze-spline-geschlossen", async () => {
          await freshSketch();
          await chooseTool(page, "splineFit");
          await zoomTo(page, [3, 12], 4.5);
          const loop: [number, number][] = [[-30, 8], [-12, 32], [6, 12], [24, 34], [36, 8]];
          await clickSketch(page, ...loop);
          const first = await sketchAt(page, loop[0]![0], loop[0]![1]);
          await pointerTo(page, { x: first.x + 4, y: first.y - 3 });
          const prompt = page.getByTestId("sketch-prompt");
          await expect(prompt).toHaveAttribute("data-prompt", "splineFitClosing");
          await settle(page);
          await frame(page, prompt, 3);
          const hint = await capture(cdp, padded((await prompt.boundingBox())!, 8));
          await clearMarks(page);
          await badge(page, first, 1, "l");
          const drawing = await viewCrop(page, cdp, await sketchAt(page, 3, 12), 600, 300);
          await clearMarks(page);
          save("skizze-spline-geschlossen", await compose(page, cdp, [hint, drawing], "column", 10));
        });

        // Section 4.22: a finished closed spline, selected with no tool: the button at the hint line opens it again (the same card closes an open one).
        await figures.run("skizze-spline-oeffnen", async () => {
          await freshSketch();
          await chooseTool(page, "splineFit");
          await zoomTo(page, [3, 12], 4.5);
          const loop: [number, number][] = [[-30, 8], [-12, 32], [6, 12], [24, 34], [36, 8]];
          await clickSketch(page, ...loop);
          const first = await sketchAt(page, loop[0]![0], loop[0]![1]);
          await pointerTo(page, { x: first.x + 4, y: first.y - 3 });
          await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "splineFitClosing");
          await page.mouse.down();
          await page.mouse.up();
          await expect.poll(async () => (await readView(page)).splines.length).toBe(1);
          await page.keyboard.press("Escape");
          await selectIds(page, [(await readView(page)).splines[0]!.id]);
          const card = page.getByTestId("sketch-spline-close");
          await expect(card).toBeVisible();
          await pointerAway(page);
          await settle(page);
          await frame(page, card, 3);
          const cardPicture = await capture(cdp, padded(union([(await page.getByTestId("sketch-prompt").boundingBox())!, (await card.boundingBox())!]), 8));
          await clearMarks(page);
          const drawing = await viewCrop(page, cdp, await sketchAt(page, 3, 12), 600, 300);
          save("skizze-spline-oeffnen", await compose(page, cdp, [cardPicture, drawing], "column", 10));
        });

        // Section 4.23: the conic: start, end and apex set; the curve follows the pointer, which stands where it shall pass.
        await figures.run("skizze-kegelschnitt", async () => {
          await freshSketch();
          await chooseTool(page, "conic");
await zoomTo(page, [4, 30], 5);
          await clickSketch(page, [-20, 8], [28, 8], [4, 52]);
          await pointerTo(page, await sketchAt(page, 4, 24));
          await settle(page);
          await badge(page, await sketchAt(page, -20, 8), 1, "bl");
          await badge(page, await sketchAt(page, 28, 8), 2, "br");
          await badge(page, await sketchAt(page, 4, 52), 3, "t");
          save("skizze-kegelschnitt", await viewCrop(page, cdp, await sketchAt(page, 4, 32), 640, 440));
        });

        // Section 4.25: the dialog "Insert text" with its four fields and the outlines of the letters in the sketch.
        await figures.run("skizze-text-dialog", async () => {
          await freshSketch();
          await zoomTo(page, [0, 0], 3);
          await chooseTool(page, "text");
          // The dialog sits at the left of the view; the text starts at the right of it.
          const where = { x: 700, y: 420 };
          await click(page, where);
          const panel = page.getByTestId("text-panel");
          await expect(panel).toBeVisible();
          await page.getByTestId("text-weight").fill("600");
          await page.getByTestId("text-height").fill("14");
          await page.getByTestId("text-text").pressSequentially("Deckel 12");
          await expect(page.getByTestId("text-hint")).not.toHaveAttribute("data-invalid", "true");
          await pointerAway(page);
          const px = await pxPerMm(page);
          const outlines: Rect = { x: where.x - 6, y: where.y - 14 * px - 6, width: 91.2 * px + 12, height: 14 * px + 12 };
          await frame(page, outlines, 0);
          const box = (await panel.boundingBox())!;
          const region = union([box, outlines]);
          const prompt = await page.getByTestId("sketch-prompt").boundingBox();
          const top = prompt ? Math.max(region.y - 14, prompt.y + prompt.height + 6) : region.y - 14;
          save("skizze-text-dialog", await capture(cdp, { x: Math.max(0, region.x - 14), y: top, width: Math.min(VIEWPORT.width, region.width + 28), height: region.y + region.height + 14 - top }));
        });

        // Section 4.26: a chain of lines with an arc, the mirror line under the pointer: the preview of the mirror image.
        await figures.run("skizze-spiegeln", async () => {
          await freshSketch();
          await command(page, "sketch.centerline.add", { start: { x: -4, y: -4 }, end: { x: -4, y: 54 } });
          await command(page, "sketch.line.add", { start: { x: 8, y: 8 }, end: { x: 26, y: 8 } });
          await command(page, "sketch.arc.add", { center: { x: 26, y: 22 }, start: { x: 26, y: 8 }, end: { x: 40, y: 22 } });
          await command(page, "sketch.line.add", { start: { x: 40, y: 22 }, end: { x: 40, y: 46 } });
          const view = await readView(page);
          await selectIds(page, [...view.lines.filter((l) => !l.role).map((l) => l.id), ...view.arcs.map((a) => a.id)]);
          await chooseTool(page, "mirror");
          await zoomTo(page, [-4, 24], 4.5);
          await pointerTo(page, await sketchAt(page, -4, 40));
          await settle(page);
          await badge(page, await sketchAt(page, 17, 8), 1, "b");
          await badge(page, await sketchAt(page, -4, -4), 2, "b");
          await badge(page, await sketchAt(page, -25, 8), 3, "b");
          save("skizze-spiegeln", await viewCrop(page, cdp, await sketchAt(page, -4, 24), 720, 420));
        });

        // Section 4.27: a circle copied into a grid of 3 x 2 places: the count and the spacing of the first row, the second row typed.
        await figures.run("skizze-anordnung-rechteckig", async () => {
          await freshSketch();
          await command(page, "sketch.circle.add", { center: { x: 0, y: 10 }, diameter: "8 mm" });
          const circle = (await readView(page)).circles[0]!.id;
          await selectIds(page, [circle]);
          await chooseTool(page, "patternRect");
          await zoomTo(page, [22, 20], 4.5);
          await pointerTo(page, await sketchAt(page, 26, 10));
          await expect(typed("count")).toBeVisible();
          // The fields of the second row open when a number is typed there: Tab three times, then "2", then on to the count and the spacing.
          await page.keyboard.press("Tab");
          await page.keyboard.press("Tab");
          await page.keyboard.press("Tab");
          await page.keyboard.type("2");
          await expect(typed("count2")).toBeFocused();
          await page.keyboard.press("Tab");
          await page.keyboard.press("Tab");
          await expect(typed("count")).toBeFocused();
          await typed("count").fill("3");
          await page.keyboard.press("Tab");
          await expect(typed("spacing")).toBeFocused();
          await typed("spacing").fill("22");
          await settle(page);
          await badge(page, typed("count"), 1, "r");
          await badge(page, typed("spacing"), 2, "r");
          save("skizze-anordnung-rechteckig", await viewCrop(page, cdp, await sketchAt(page, 22, 22), 700, 460));
        });

        // Section 4.27: a circle copied round the origin: six places, the full angle.
        await figures.run("skizze-anordnung-rund", async () => {
          await freshSketch();
          await command(page, "sketch.circle.add", { center: { x: 36, y: 0 }, diameter: "10 mm" });
          const circle = (await readView(page)).circles[0]!.id;
          await selectIds(page, [circle]);
          await chooseTool(page, "patternCirc");
          await zoomTo(page, [0, 0], 4);
          await click(page, await sketchAt(page, 0, 0));
          await pointerTo(page, await sketchAt(page, 12, 24));
          await expect(typed("count")).toBeVisible();
          await page.keyboard.type("6", { delay: 40 });
          await settle(page);
          await badge(page, typed("count"), 1, "t");
          await badge(page, typed("angle"), 2, "b");
          save("skizze-anordnung-rund", await viewCrop(page, cdp, await sketchAt(page, 0, 0), 700, 460));
        });

        // Section 4.28: the part "Line type" of the palette with a line selected.
        await figures.run("skizze-linienart", async () => {
          await freshSketch();
          await command(page, "sketch.line.add", { start: { x: 10, y: 10 }, end: { x: 50, y: 22 } });
          const line = (await readView(page)).lines[0]!.id;
          await selectIds(page, [line]);
          await pointerAway(page);
          await expect(page.getByTestId("line-type-normal")).toBeEnabled();
          save("skizze-linienart", await capture(cdp, padded((await page.getByTestId("line-type-section").boundingBox())!, 6)));
        });

        // Section 5.9: the letters of a text as areas: the finished sketch seen from above, the ring of the "o" under the pointer lit up.
        await figures.run("skizze-text-bereiche", async () => {
          await freshSketch();
          await command(page, "sketch.text.add", { text: "Deco", anchor: { x: -62, y: 20 }, height: "30 mm", weight: 700 });
          await page.getByTestId("finish-sketch").click();
          await expect(page.getByTestId("finish-sketch")).toHaveCount(0);
          // The origin is not the subject of the figure: its eye in the browser is off.
          await page.getByTestId("tree-eye-origin").click();
          await standardView(page, "top");
          // Zoom towards the text until its capital letters are about 130 pixels high.
          const middle = await worldPoint(page, [-22, 35, 0]);
          await page.mouse.move(middle.x, middle.y, { steps: 3 });
          for (let i = 0; i < 12; i++) {
            const high = (await worldPoint(page, [-40, 20, 0])).y - (await worldPoint(page, [-40, 50, 0])).y;
            if (high >= 130) break;
            await page.mouse.wheel(0, -100);
            await restImageDone(page);
          }
          await restImageDone(page);
          // Every area under a grid of pointer positions: the ring of a letter has a hole area inside its own box.
          const hover = () =>
            page.evaluate(() => {
              const h = (window as unknown as { __halfcube: { viewport: { getHover(): { kind: string; regionId?: string } | null } } }).__halfcube.viewport.getHover();
              return h?.kind === "profile" ? (h.regionId ?? null) : null;
            });
          const regions = new Map<string, { points: Point[] }>();
          const area = (await page.getByTestId("viewport-host").boundingBox())!;
          for (let y = area.y + 40; y < area.y + area.height - 40; y += 9) {
            for (let x = area.x + 40; x < area.x + area.width - 120; x += 9) {
              await page.mouse.move(x, y);
              const id = await hover();
              if (id) (regions.get(id) ?? regions.set(id, { points: [] }).get(id)!).points.push({ x, y });
            }
          }
          const boxOf = (points: Point[]) => ({ x0: Math.min(...points.map((p) => p.x)), x1: Math.max(...points.map((p) => p.x)), y0: Math.min(...points.map((p) => p.y)), y1: Math.max(...points.map((p) => p.y)) });
          const entries = [...regions.entries()].map(([id, r]) => ({ id, points: r.points, box: boxOf(r.points) }));
                    // The last letter with a counter: the "o" (an area whose box holds the box of another area).
          const ring = entries
            .filter((a) => entries.some((b) => b !== a && b.box.x0 > a.box.x0 && b.box.x1 < a.box.x1 && b.box.y0 > a.box.y0 && b.box.y1 < a.box.y1))
            .sort((a, b) => b.box.x1 - a.box.x1)[0];
          expect(ring, `no ring area found among ${entries.length} areas`).toBeDefined();
          const target = ring!.points.reduce((best, p) => (p.x < best.x ? p : best), ring!.points[0]!);
          await page.mouse.move(target.x + 30, target.y + 30);
          await page.mouse.move(target.x, target.y, { steps: 4 });
          await expect.poll(hover, { timeout: 15_000 }).toBe(ring!.id);
          await restImageDone(page);
          await page.mouse.move(target.x, target.y);
          const all = union(entries.map((e) => ({ x: e.box.x0, y: e.box.y0, width: e.box.x1 - e.box.x0, height: e.box.y1 - e.box.y0 })));
          // The picture keeps clear of the axis navigator at the upper right.
          const navigator = (await page.getByTestId("axis-navigator").boundingBox())!;
          const shot = padded(all, 40);
          if (shot.x + shot.width > navigator.x - 8) shot.width = Math.max(1, navigator.x - 8 - shot.x);
          save("skizze-text-bereiche", await capture(cdp, shot));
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
