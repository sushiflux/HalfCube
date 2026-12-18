// Captures the figures of the new sketch tools of the user manual (docs/handbuch/de and docs/handbuch/en, folder "bilder"): the group "Modify" of the
// sketch (the modifying tools: trim, extend, break, fillet, the three chamfers, the blend curve, offset, move and copy, scale, edit a pattern) and
// the dialog "Change parameters".
// Runs only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder):
//   HALFCUBE_MANUAL_SHOTS=1 npm run test:e2e -- manual-screenshots-sketch-modify
// HALFCUBE_FIGURES=name,name limits the run to those figures (the file names without ".png").
// The program is the suite's Electron program (inactive window on the secondary monitor); the figures are captured through the DevTools protocol at
// 1280 x 800 CSS pixels and scale 2, theme "Präzision", light, the program in the language of the manual, made-up demo shapes only. A figure that fails
// does not stop the others; the test names every failed one at the end.
import type { CDPSession, Locator, Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { extrudeWithDialog } from "../support/files.ts";
import {
  badge, capture, clearMarks, compose, figureRunner, frame, languages, manualDisabled, openMain, padded, pointerAway, saver, settle, sketchAt, union, VIEWPORT, zoomSketchAt,
  type Point, type Rect,
} from "../support/manual-shots.ts";
import { openSketchOnPlane } from "../support/manual-parts.ts";
import { addShape, command, pxPerMm, selectIds } from "../support/sketch-drive.ts";
import { chooseModify, lineBetween, readSketch } from "../support/sketch-modify.ts";

const only = (process.env.HALFCUBE_FIGURES ?? "").split(",").filter((n) => n !== "");

/** A click with the real mouse that leaves the pointer where it is. */
async function click(page: Page, at: Point): Promise<void> {
  await page.mouse.move(at.x, at.y, { steps: 4 });
  await page.mouse.down();
  await page.mouse.up();
}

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
 * A picture of `width` x `height` CSS pixels centred on a page point, moved so that it holds neither the palette at the right nor the hint at the top of
 * the view (the figure shows the drawing), nor the card of the largest radius under it; cut to the page.
 */
async function viewCrop(page: Page, cdp: CDPSession, centre: Point, width: number, height: number, fixedX?: number): Promise<Buffer> {
  const palette = await page.getByTestId("sketch-palette").boundingBox();
  const prompt = await page.getByTestId("sketch-prompt").boundingBox();
  const options = (await page.getByTestId("sketch-tool-options").count()) ? await page.getByTestId("sketch-tool-options").boundingBox() : null;
  const limit = (await page.getByTestId("sketch-limit-card").count()) ? await page.getByTestId("sketch-limit-card").boundingBox() : null;
  let x = centre.x - width / 2;
  if (palette && x + width > palette.x - 8) x = palette.x - 8 - width;
  x = Math.max(0, x);
  if (fixedX !== undefined) x = fixedX; // as wide and as far left as the hint picture above it
  // The card of the largest radius sits at the top left under the hint line: when the picture would show a piece of it, it starts at the card and
  // holds all of it (as wide as the palette at the right allows).
  let w = width;
  let y = centre.y - height / 2;
  if (limit && x < limit.x + limit.width + 8 && y < limit.y + limit.height) {
    const right = x + width;
    x = Math.max(0, limit.x - 8);
    w = right - x;
    y = limit.y - 3;
  }
  const clearOf = Math.max(prompt ? prompt.y + prompt.height : 0, options ? options.y + options.height : 0);
  if (!(limit && w !== width) && clearOf > 0 && y < clearOf + 8) y = clearOf + 8;
  y = Math.min(Math.max(0, y), VIEWPORT.height - height);
  // With a fixed left edge the picture may reach under the floating palette: the palette is hidden for the shot (the figure shows the drawing).
  const palette2 = fixedX !== undefined ? page.getByTestId("sketch-palette") : null;
  await palette2?.evaluate((el) => ((el as HTMLElement).style.visibility = "hidden"));
  try {
    return await capture(cdp, { x, y, width: w, height });
  } finally {
    await palette2?.evaluate((el) => ((el as HTMLElement).style.visibility = ""));
  }
}

/** The page area of the hint picture; the view picture under it takes the same left edge and width, so no empty strip stays at its side. */
async function hintRegion(page: Page): Promise<Rect> {
  const boxes: Rect[] = [(await page.getByTestId("sketch-prompt").boundingBox())!];
  const options = page.getByTestId("sketch-tool-options");
  if (await options.count()) boxes.push((await options.boundingBox())!);
  return padded(union(boxes), 8);
}

/** The hint line with the card of the switches under it (when the tool has one), as one picture; the frame marks it. */
async function hintPart(page: Page, cdp: CDPSession): Promise<Buffer> {
  const prompt = page.getByTestId("sketch-prompt");
  const options = page.getByTestId("sketch-tool-options");
  const boxes: Rect[] = [(await prompt.boundingBox())!];
  if (await options.count()) boxes.push((await options.boundingBox())!);
  const region = padded(union(boxes), 8);
  return capture(cdp, region);
}

test.describe("manual figures: sketch tools and the parameter dialog", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(900_000);

  for (const lang of languages) {
    test(`figures of the group Modify (${lang})`, async ({ app }) => {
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
        // The symbols of the constraints are not the subject of these figures: the display switch of the palette is off.
        await page.getByTestId("show-constraints").uncheck();
        await pointerAway(page);
      };
      const typed = (id: string) => page.getByTestId(`typed-${id}`);
      const line = (a: [number, number], b: [number, number]) => command(page, "sketch.line.add", { start: { x: a[0], y: a[1] }, end: { x: b[0], y: b[1] } });
      /** The four corner points of a rectangle (-60,0)-(-10,34) and the rectangle's lines. */
      const rectangle = async (): Promise<void> => {
        await command(page, "sketch.rectangle.add", { corner1: { x: -60, y: 0 }, corner2: { x: -10, y: 34 } });
      };

      try {
        // The menu of the group "Modify" with its families, the group name framed.
        await figures.run("skizze-aendern-menue", async () => {
          await freshSketch();
          const name = page.getByTestId("toolgroup-modify-menu");
          await name.click();
          const list = page.getByTestId("toolgroup-modify-list");
          await expect(list).toBeVisible();
          await pointerAway(page);
          await frame(page, name, 3);
          const group = (await page.getByTestId("tool-row").getByRole("group").first().boundingBox())!;
          const region = union([group, (await name.boundingBox())!, (await list.boundingBox())!]);
          save("skizze-aendern-menue", await capture(cdp, padded(region, 10)));
        });

        // Trim: the piece under the pointer is shown before the click; the cuts at its ends.
        await figures.run("skizze-stutzen", async () => {
          await freshSketch();
          await line([-10, 20], [58, 20]);
          await line([20, 2], [20, 40]);
          await command(page, "sketch.circle.add", { center: { x: 40, y: 20 }, diameter: "20 mm" });
          await zoomTo(page, [24, 20], 5);
          await chooseModify(page, "trim");
          await pointerTo(page, await sketchAt(page, 25, 20));
          await expect.poll(async () => (await page.getByTestId("sketch-prompt").getAttribute("data-prompt")) ?? "").toBe("trimPick");
          await settle(page);
          await badge(page, await sketchAt(page, 25, 20), 1, "t");
          save("skizze-stutzen", await viewCrop(page, cdp, await sketchAt(page, 24, 20), 620, 360));
        });

        // Extend: the end of a line near the pointer and the stretch that is added up to the next curve.
        await figures.run("skizze-dehnen", async () => {
          await freshSketch();
          await line([-12, 20], [6, 20]);
          await command(page, "sketch.arc.add", { center: { x: 40, y: 20 }, start: { x: 40, y: 40 }, end: { x: 40, y: 0 } });
          await zoomTo(page, [16, 20], 5);
          await chooseModify(page, "extend");
          await pointerTo(page, await sketchAt(page, 4, 20));
          await expect.poll(async () => (await page.getByTestId("sketch-prompt").getAttribute("data-prompt")) ?? "").toBe("extendPick");
          await settle(page);
          await badge(page, await sketchAt(page, 4, 20), 1, "t");
          await badge(page, await sketchAt(page, 20, 20), 2, "t");
          save("skizze-dehnen", await viewCrop(page, cdp, await sketchAt(page, 18, 20), 620, 360));
        });

        // Break: the piece of the circle under the pointer becomes a curve of its own.
        await figures.run("skizze-unterbrechen", async () => {
          await freshSketch();
          await command(page, "sketch.circle.add", { center: { x: 25, y: 25 }, diameter: "38 mm" });
          await line([25, 0], [25, 52]);
          await zoomTo(page, [25, 25], 5);
          await chooseModify(page, "break");
          await pointerTo(page, await sketchAt(page, 44, 25));
          await expect.poll(async () => (await page.getByTestId("sketch-prompt").getAttribute("data-prompt")) ?? "").toBe("breakPick");
          await settle(page);
          await badge(page, await sketchAt(page, 44, 25), 1, "r");
          save("skizze-unterbrechen", await viewCrop(page, cdp, await sketchAt(page, 25, 25), 520, 420));
        });

        // Fillet: the corner chosen, the radius typed; the arc, the stretches that go and the field are shown.
        await figures.run("skizze-abrunden", async () => {
          await freshSketch();
          await rectangle();
          await zoomTo(page, [-35, 17], 5);
          await chooseModify(page, "fillet");
          await clickSketch(page, [-10, 34]);
          await pointerTo(page, await sketchAt(page, 12, 44));
          await page.keyboard.type("8", { delay: 40 });
          await expect(typed("filletRadius")).toBeVisible();
          await settle(page);
          await badge(page, await sketchAt(page, -10, 34), 1, "tr");
          await badge(page, typed("filletRadius"), 2, "t");
          save("skizze-abrunden", await viewCrop(page, cdp, await sketchAt(page, -22, 20), 640, 420));
        });

        // The three chamfers: the corner chosen, the values typed in their fields.
        for (const [name, tool, keys] of [
          ["skizze-fase-gleich", "chamferEqual", ["8"]],
          ["skizze-fase-abstand-winkel", "chamferDistAngle", ["8", "40"]],
          ["skizze-fase-zwei-abstaende", "chamferTwoDist", ["8", "14"]],
        ] as const) {
          await figures.run(name, async () => {
            await freshSketch();
            await rectangle();
            await zoomTo(page, [-35, 17], 5);
            await chooseModify(page, tool);
            await clickSketch(page, [-10, 34]);
            await pointerTo(page, await sketchAt(page, 12, 44));
            for (const [i, text] of keys.entries()) {
              if (i > 0) await page.keyboard.press("Tab");
              await page.keyboard.type(text, { delay: 40 });
            }
            await settle(page);
            const ids = tool === "chamferEqual" ? ["chamferDistance"] : tool === "chamferDistAngle" ? ["chamferDistance", "chamferAngle"] : ["chamferDistance", "chamferDistance2"];
            for (const [i, id] of ids.entries()) {
              await expect(typed(id)).toBeVisible();
              await badge(page, typed(id), i + 1, i === 0 ? "l" : "t");
            }
            save(name, await viewCrop(page, cdp, await sketchAt(page, -22, 20), 640, 420));
          });
        }

        // Blend curve: two line ends, the curve between them follows the pointer.
        await figures.run("skizze-verschmelzkurve", async () => {
          await freshSketch();
          await line([-6, 8], [18, 8]);
          await line([42, 36], [66, 36]);
          await zoomTo(page, [30, 22], 5);
          await chooseModify(page, "blend");
          await click(page, await sketchAt(page, 10, 8));
          await pointerTo(page, await sketchAt(page, 50, 36));
          await expect.poll(async () => (await page.getByTestId("sketch-prompt").getAttribute("data-prompt")) ?? "").toBe("blendSecond");
          await settle(page);
          await badge(page, await sketchAt(page, 18, 8), 1, "b");
          await badge(page, await sketchAt(page, 42, 36), 2, "t");
          save("skizze-verschmelzkurve", await compose(page, cdp, [await hintPart(page, cdp), await viewCrop(page, cdp, await sketchAt(page, 30, 22), 640, 360)], "column", 10));
        });

        // Offset: a rectangle, the side picked, the distance typed; the copy follows; the switch "whole chain" under the hint.
        await figures.run("skizze-versatz", async () => {
          await freshSketch();
          await rectangle();
          await zoomTo(page, [-35, 17], 5);
          await chooseModify(page, "offset");
          await click(page, await sketchAt(page, -35, 0));
          await pointerTo(page, await sketchAt(page, -35, -20));
          await expect.poll(async () => (await page.getByTestId("sketch-prompt").getAttribute("data-prompt")) ?? "").toBe("offsetDistance");
          // The hint of the tool is shown before the first key: typing turns it into the hint of the field.
          const hint = await hintPart(page, cdp);
          await page.keyboard.type("9", { delay: 40 });
          await expect(typed("offsetDistance")).toBeVisible();
          await settle(page);
          await badge(page, typed("offsetDistance"), 1, "r");
          await frame(page, page.getByTestId("tool-option-chain").locator("xpath=ancestor::label"), 3);
          save("skizze-versatz", await compose(page, cdp, [hint, await viewCrop(page, cdp, await sketchAt(page, -35, 8), (await hintRegion(page)).width, 400, (await hintRegion(page)).x)], "column", 10));
        });

        // Move and copy: the selection, the base point, the shift typed; the switch "copy" is on.
        await figures.run("skizze-verschieben", async () => {
          await freshSketch();
          await rectangle();
          const view = await readSketch(page);
          await selectIds(page, view.lines.map((l) => l.id));
          await zoomTo(page, [-35, 17], 5);
          await chooseModify(page, "move");
          await page.getByTestId("tool-option-copy").check();
          await click(page, await sketchAt(page, -60, 0));
          await pointerTo(page, await sketchAt(page, -42, 10));
          await expect.poll(async () => (await page.getByTestId("sketch-prompt").getAttribute("data-prompt")) ?? "").toBe("moveValues");
          const hint = await hintPart(page, cdp);
          await page.keyboard.type("22", { delay: 40 });
          await page.keyboard.press("Tab");
          await page.keyboard.type("25", { delay: 40 });
          await expect(typed("moveTurn")).toBeVisible();
          await settle(page);
          await badge(page, typed("moveLength"), 1, "t");
          await badge(page, typed("moveDirection"), 2, "l");
          await badge(page, typed("moveTurn"), 3, "b");
          await frame(page, page.getByTestId("tool-option-copy").locator("xpath=ancestor::label"), 3);
          save("skizze-verschieben", await compose(page, cdp, [hint, await viewCrop(page, cdp, await sketchAt(page, -30, 20), (await hintRegion(page)).width, 400, (await hintRegion(page)).x)], "column", 10));
        });

        // Scale: the selection, the base point that stays, the factor typed.
        await figures.run("skizze-skalieren", async () => {
          await freshSketch();
          await rectangle();
          const view = await readSketch(page);
          await selectIds(page, view.lines.map((l) => l.id));
          await zoomTo(page, [-30, 20], 4);
          await chooseModify(page, "scale");
          await click(page, await sketchAt(page, -60, 0));
          await pointerTo(page, await sketchAt(page, -25, 24));
          await expect.poll(async () => (await page.getByTestId("sketch-prompt").getAttribute("data-prompt")) ?? "").toBe("scaleValues");
          const hint = await hintPart(page, cdp);
          await page.keyboard.type("1.5", { delay: 40 });
          await expect(typed("scaleFactor")).toBeVisible();
          await settle(page);
          await badge(page, await sketchAt(page, -60, 0), 1, "bl");
          await badge(page, typed("scaleFactor"), 2, "t");
          save("skizze-skalieren", await compose(page, cdp, [hint, await viewCrop(page, cdp, await sketchAt(page, -30, 22), (await hintRegion(page)).width, 400, (await hintRegion(page)).x)], "column", 10));
        });

        // Edit a pattern: the circle with 4 x 2 places, one place switched off (a cross and a dashed copy), the count typed.
        await figures.run("skizze-anordnung-bearbeiten", async () => {
          await freshSketch();
          await command(page, "sketch.circle.add", { center: { x: 0, y: 10 }, diameter: "8 mm" });
          const source = (await readSketch(page)).circles[0]!.id;
          await addShape(page, "pattern", {
            kind: "rectangular", sources: [source], count1: 4, direction1: { value: 0, unit: "deg" }, spacing1: { value: 16, unit: "mm" }, count2: 2, spacing2: { value: 16, unit: "mm" },
          });
          await selectIds(page, [source]);
          await zoomTo(page, [24, 18], 5);
          await chooseModify(page, "patternEdit");
          await expect.poll(async () => (await page.getByTestId("sketch-prompt").getAttribute("data-prompt")) ?? "").toBe("patternEditValues");
          // The place at 2 / 0 is switched off with a click on its marker; then the count is typed.
          await click(page, await sketchAt(page, 32, 10));
          const hint = await hintPart(page, cdp);
          await page.keyboard.type("5", { delay: 40 });
          await settle(page);
          await pointerAway(page);
          await badge(page, typed("count"), 1, "r");
          await badge(page, await sketchAt(page, 32, 10), 2, "t");
          save("skizze-anordnung-bearbeiten", await compose(page, cdp, [hint, await viewCrop(page, cdp, await sketchAt(page, 28, 20), (await hintRegion(page)).width, 380, (await hintRegion(page)).x)], "column", 10));
        });
      } finally {
        await clearMarks(page).catch(() => undefined);
        await cdp.send("Emulation.clearDeviceMetricsOverride").catch(() => undefined);
        await cdp.detach().catch(() => undefined);
        await page.emulateMedia({ reducedMotion: null }).catch(() => undefined);
      }
      runner.finish();
    });

    test(`figure of the parameter dialog (${lang})`, async ({ app }) => {
      const { page } = app;
      const save = saver(lang);
      const runner = figureRunner();
      const figures = { run: (name: string, work: () => Promise<void>) => (only.length === 0 || only.includes(name) ? runner.run(name, work) : Promise.resolve()) };
      const cdp = await page.context().newCDPSession(page);
      await page.emulateMedia({ reducedMotion: "reduce" });
      try {
        await figures.run("parameter-aendern", async () => {
          await openMain(app, cdp, lang, "", {});
          await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
          await expect.poll(() => page.evaluate(() => Boolean((window as unknown as { __halfcube?: { viewport?: unknown } }).__halfcube?.viewport)), { timeout: 30_000 }).toBe(true);
          await openSketchOnPlane(page);
          await command(page, "sketch.rectangle.add", { corner1: { x: 0, y: 0 }, corner2: { x: 60, y: 40 } });
          const s = await readSketch(page);
          await command(page, "parameter.add", { name: lang === "de" ? "breite" : "width", value: "60 mm" });
          await command(page, "parameter.add", { name: lang === "de" ? "dicke" : "thickness", value: "8 mm" });
          await command(page, "sketch.dimension.add", { kind: "distance", refs: [lineBetween(s, [0, 0], [60, 0])], value: lang === "de" ? "breite" : "width" });
          await command(page, "sketch.dimension.add", { kind: "distance", refs: [lineBetween(s, [0, 0], [0, 40])], value: "40 mm" });
          await page.getByTestId("finish-sketch-palette").click();
          await expect(page.getByTestId("sketch-palette")).toHaveCount(0, { timeout: 30_000 });
          await extrudeWithDialog(page, lang === "de" ? "dicke" : "thickness");
          await page.getByTestId("toolgroup-modify-menu").click();
          await page.getByTestId("toolmenu-parameters").click();
          await expect(page.getByTestId("parameters-dialog")).toBeVisible();
          // The window is as high as the view: a taller page shows the whole table and the tab below it.
          await cdp.send("Emulation.setDeviceMetricsOverride", { width: VIEWPORT.width, height: 1040, deviceScaleFactor: 2, mobile: false });
          // The first parameter is a favourite and has a comment, as the user would have made it.
          const ids = await page.evaluate(() => Array.from(document.querySelectorAll<HTMLInputElement>('[data-testid^="param-name-"]')).map((i) => [i.value, i.getAttribute("data-testid")!.slice("param-name-".length)] as const));
          const first = ids[0]![1];
          await page.getByTestId(`param-favorite-${first}`).click();
          await page.getByTestId(`param-row-${first}`).locator("td").nth(3).click();
          await page.getByTestId("param-tab-comment").click();
          const comment = page.getByTestId(`param-comment-${first}`);
          await comment.fill(lang === "de" ? "Breite der Platte" : "Width of the plate");
          await comment.press("Enter");
          // The tab of the uses shows where the width is used (the keyboard leaves the comment, whose counter would stand in the message line).
          await page.getByTestId("param-tab-usage").click();
          await expect(page.getByTestId("param-usage-count")).toBeVisible();
          await pointerAway(page);
          await settle(page);
          await badge(page, page.getByTestId("param-add"), 1, "b");
          await badge(page, page.locator("[data-testid^='param-expression-model:']").first(), 2, "r");
          await badge(page, page.getByTestId(`param-favorite-${first}`), 3, "l");
          await badge(page, page.getByTestId("param-usage-count"), 4, "t");
          const dialog: Locator = page.getByTestId("parameters-window");
          const b = (await dialog.boundingBox())!;
          save("parameter-aendern", await capture(cdp, { x: b.x - 20, y: b.y - 12, width: b.width + 40, height: b.height + 24 }));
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
