// Records the short clips of the user manual and of the hover help in the program (docs/handbuch/<lang>/clips/<tool id>.webm): one clip
// per tool, the real program doing the real work, made-up demo parts only. Where the program draws no pointer of its own, a drawn arrow
// shows the mouse (tests/e2e/support/manual-clips.ts); the result of a tool is never faked: every clip ends with the document in the state
// the tool made, and the spec checks that before the clip is kept.
//
// Runs only when HALFCUBE_MANUAL_CLIPS is set (the value 1 writes the raw recordings into _build/clips-raw, any other value is the folder).
// The raw recordings are cropped, scaled and encoded by `node scripts/docs-html/clips.mjs` (see its README):
//   HALFCUBE_MANUAL_CLIPS=1 node tests/e2e/run.mjs manual-clips -g "\(de\)"
//   node scripts/docs-html/clips.mjs
// HALFCUBE_CLIPS=line,circle limits the run to those clips (the tool ids); a clip that fails does not stop the others, the test names every
// failed one at the end. The program is the suite's Electron program (inactive window on the secondary monitor, nothing takes the focus).
// The window is 1280 x 800 CSS pixels at device scale 1, theme "Präzision", light, in the language of the manual.
//
// Names of the files: the id of the tool as the toolbar knows it (the id of its test id "tool-<id>"). Two tools exist twice, once in the
// sketch tab and once in the body tab (fillet and mirror); the sketch one then gets the prefix "sketch-".
import type { CDPSession, Page } from "@playwright/test";
import { box, bodyShown, must, openFromMenu, pickAt, type V3 } from "../support/block4.ts";
import { planeCandidates, scanFor } from "../support/block5.ts";
import { frameIn, plateWithBoss, PLATE_BOX } from "../support/block5-scenes.ts";
import { clientNow } from "../support/faces.ts";
import { expect, test } from "../support/fixtures.ts";
import {
  clipsDisabled, crop16x9, glide, hold, languages, openClipWindow, recordClip, tap, typeSlowly, type Point, type Rect,
} from "../support/manual-clips.ts";
import { openSketchOnPlane } from "../support/manual-parts.ts";
import { figureRunner, zoomSketchAt } from "../support/manual-shots.ts";
import { expectBodies, sketchWith } from "../support/mouse-ways.ts";
import { at, chooseTool, command, pxPerMm, readView, selectIds } from "../support/sketch-drive.ts";
import { chooseModify, lineBetween, readSketch } from "../support/sketch-modify.ts";
import { openTool } from "../support/tools.ts";

const only = (process.env.HALFCUBE_CLIPS ?? "").split(",").map((s) => s.trim()).filter((s) => s !== "");

/** The part of the window every sketch clip shows: the view left of the floating sketch palette, below the hint card and the cards under it. */
const SKETCH_CROP: Rect = crop16x9(285, 280, 700);
/** The part of the window every body clip shows: the dialog at the left and the part at its right (the hint card above the view fits in). */
const BODY_CROP: Rect = crop16x9(290, 168, 744);
/** Where the part stands in a body clip: the free part of the view to the right of the dialog. */
const PART_REGION = { x0: 700, x1: 1000, y0: 215, y1: 575 } as const;
/** The same for the dialogs that are taller than the usual picture (extrude, revolve, hole, pattern): the whole dialog and more of the view. */
const TALL_CROP: Rect = crop16x9(284, 172, 852);
const TALL_REGION = { x0: 700, x1: 1050, y0: 250, y1: 640 } as const;

/** A point of a clip's picture, as fractions of it (0,0 top left; 1,1 bottom right), in page pixels. */
const spotIn = (crop: Rect, fx: number, fy: number): Point => ({ x: crop.x + fx * crop.width, y: crop.y + fy * crop.height });
const spot = (fx: number, fy: number): Point => spotIn(SKETCH_CROP, fx, fy);
/** The scale the sketch clips are drawn at: a length of 40 mm is about 180 pixels long, large enough to read in the small picture. */
const SKETCH_PX_PER_MM = 4.5;

/**
 * Nothing in a clip is cut: every card, dialog and hint that the window shows is either wholly inside the picture or wholly outside it.
 * A card cut by the edge of a clip would read as a broken program.
 */
async function expectNothingCut(page: Page, crop: Rect, label: string): Promise<void> {
  const cut = await page.evaluate((c) => {
    const found: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>("[data-overlay],[data-testid$='-panel'],[data-testid$='-dialog'],[data-testid$='-hint'],[data-testid='sketch-prompt'],[role='dialog']")) {
      // The controls of the view (the axis navigator, the home and opposite-side buttons) are part of the picture's edge, not of what a clip explains.
      const id = el.getAttribute("data-testid") ?? "";
      if (id.startsWith("nav-") || id === "axis-navigator" || id === "navbar") continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || getComputedStyle(el).visibility === "hidden") continue;
      const inside = r.left >= c.x - 1 && r.top >= c.y - 1 && r.right <= c.x + c.width + 1 && r.bottom <= c.y + c.height + 1;
      const apart = r.right <= c.x || r.left >= c.x + c.width || r.bottom <= c.y || r.top >= c.y + c.height;
      if (!inside && !apart) found.push(`${el.getAttribute("data-testid") ?? el.tagName} (${Math.round(r.left)},${Math.round(r.top)} to ${Math.round(r.right)},${Math.round(r.bottom)})`);
    }
    return found;
  }, crop);
  expect(cut, `${label}: a card is cut by the edge of the picture ${JSON.stringify(crop)}`).toEqual([]);
}

test.describe("manual clips", () => {
  test.skip(clipsDisabled, "only when HALFCUBE_MANUAL_CLIPS is set");
  test.setTimeout(900_000);

  for (const lang of languages) {
    test(`clips (${lang})`, async ({ app }) => {
      const { page } = app;
      const runner = figureRunner();
      const clips = { run: (id: string, work: () => Promise<void>) => (only.length === 0 || only.includes(id) ? runner.run(id, work) : Promise.resolve()) };
      const cdp: CDPSession = await page.context().newCDPSession(page);

      // ---- sketch clips -------------------------------------------------------------------------------------------------------------

      /** A fresh window with an open sketch on the top plane, zoomed to the scale of the sketch clips (around the origin). */
      const sketch = async (): Promise<void> => {
        await openClipWindow(app, cdp, lang);
        await openSketchOnPlane(page, "xy");
        for (let i = 0; i < 14 && (await pxPerMm(page)) < SKETCH_PX_PER_MM; i += 1) await zoomSketchAt(page, await at(page, 0, 0), 1);
        expect(await pxPerMm(page)).toBeGreaterThanOrEqual(SKETCH_PX_PER_MM);
      };
      const sketchClip = (id: string, perform: () => Promise<void>, options: { pointerFrom?: Point; maxSeconds?: number; fps?: 25 | 15 } = {}) =>
        recordClip(page, lang, { id, crop: SKETCH_CROP, pointerFrom: spot(0.93, 0.97), ...options }, async () => {
          await perform();
          await expectNothingCut(page, SKETCH_CROP, id);
        });
      /** The sketch point (whole millimetres) nearest to a spot of the clip: demo parts get round numbers. */
      const mmAt = async (fx: number, fy: number): Promise<{ x: number; y: number }> => {
        const ppm = await pxPerMm(page);
        const o = await at(page, 0, 0);
        const p = spot(fx, fy);
        return { x: Math.round((p.x - o.x) / ppm), y: Math.round((o.y - p.y) / ppm) };
      };
      /** The page point of a sketch point in mm. */
      const px = (p: { x: number; y: number }): Promise<Point> => at(page, p.x, p.y);

      // ---- body clips ---------------------------------------------------------------------------------------------------------------

      const bodyClip = (id: string, perform: () => Promise<void>, options: { maxSeconds?: number; fps?: 25 | 15; crop?: Rect } = {}) => {
        const crop = options.crop ?? BODY_CROP;
        return recordClip(page, lang, { id, crop, pointerFrom: spotIn(crop, 0.62, 0.97), maxSeconds: options.maxSeconds, fps: options.fps ?? 15 }, async () => {
          await perform();
          await expectNothingCut(page, crop, id);
        });
      };
      /** A click on what a world point shows: the view's pick there must be `kind` (a wrong scene fails here, not in the product). */
      const tapWorld = async (p: V3, kind: string, ms = 750): Promise<void> => {
        const where = await clientNow(page, p);
        await expect.poll(async () => (await pickAt(page, where))?.kind, { message: `the pick at ${JSON.stringify(p)}` }).toBe(kind);
        await tap(page, where, ms);
      };
      /** A click on an element of the window (a field to type in, a button): the pointer goes to its middle. */
      const tapOn = async (testId: string, ms = 650): Promise<void> => {
        const target = page.locator(testId.startsWith("[") ? testId : `[data-testid='${testId}']`).first();
        await expect(target).toBeVisible();
        await target.scrollIntoViewIfNeeded();
        const b = (await target.boundingBox())!;
        await tap(page, { x: b.x + b.width / 2, y: b.y + b.height / 2 }, ms);
      };
      /** OK of a dialog: waits until the preview is made (the button is on), then the pointer goes there and clicks. */
      const confirmDialog = async (dialog: string): Promise<void> => {
        const debug = process.env.HALFCUBE_CLIP_DEBUG;
        await expect(page.getByTestId(`${dialog}-ok`)).toBeEnabled({ timeout: 30_000 }).catch(async (error: unknown) => {
          // On a failure the picture of the window shows what the dialog was waiting for.
          if (debug) await page.screenshot({ path: `${debug}/${dialog}-confirm-${lang}.png` });
          throw error;
        });
        await hold(300);
        await tapOn(`${dialog}-ok`);
        await expect(page.getByTestId(`${dialog}-dialog`)).toHaveCount(0, { timeout: 30_000 });
      };
      /** A fresh window and a part; the camera frames `points` in the free part of the view. */
      const bodyScene = async (build: () => Promise<void>, points: readonly V3[], region: { x0: number; x1: number; y0: number; y1: number } = PART_REGION): Promise<void> => {
        await openClipWindow(app, cdp, lang);
        await build();
        await frameIn(page, points, region);
      };

      try {
        // ------------------------------------------------------------------------------------------------------------------------------
        await clips.run("line", async () => {
          await sketch();
          await chooseTool(page, "line");
          await sketchClip("line", async () => {
            await tap(page, spot(0.1, 0.82));
            await tap(page, spot(0.3, 0.64), 800);
            // The chain goes on at once: the next piece takes its direction from the pointer and its length from the typed number.
            await glide(page, spot(0.5, 0.78), 500);
            await typeSlowly(page, "40");
            await hold(600);
            await page.keyboard.press("Enter");
            await hold(300);
            await page.keyboard.press("Escape");
          });
          expect((await readView(page)).lines).toHaveLength(2);
        });

        await clips.run("rectangle", async () => {
          await sketch();
          await chooseTool(page, "rectangle");
          await sketchClip("rectangle", async () => {
            await tap(page, spot(0.14, 0.25));
            await glide(page, spot(0.58, 0.84), 1300);
            await hold(500);
            await page.mouse.down();
            await page.mouse.up();
          });
          expect((await readView(page)).lines).toHaveLength(4);
        });

        await clips.run("circle", async () => {
          await sketch();
          await chooseTool(page, "circle");
          await sketchClip("circle", async () => {
            await tap(page, spot(0.38, 0.58));
            await glide(page, spot(0.52, 0.3), 1200);
            await hold(500);
            await page.mouse.down();
            await page.mouse.up();
          });
          expect((await readView(page)).circles).toHaveLength(1);
        });

        await clips.run("arc3p", async () => {
          await sketch();
          await chooseTool(page, "arc3p");
          await sketchClip("arc3p", async () => {
            await tap(page, spot(0.12, 0.8));
            await tap(page, spot(0.58, 0.8), 900);
            await glide(page, spot(0.35, 0.3), 1000);
            await hold(400);
            await page.mouse.down();
            await page.mouse.up();
          });
          expect((await readView(page)).arcs).toHaveLength(1);
        });

        // ------------------------------------------------------------------------------------------------------------------------------
        await clips.run("dimension", async () => {
          await sketch();
          const a = await mmAt(0.14, 0.82);
          const b = { x: a.x + 80, y: a.y };
          await command(page, "sketch.line.add", { start: a, end: b });
          await chooseTool(page, "dimension");
          await sketchClip("dimension", async () => {
            await tap(page, spot(0.4, 0.82));
            await glide(page, spot(0.4, 0.62), 800);
            await hold(300);
            await page.mouse.down();
            await page.mouse.up();
            await hold(400);
            await typeSlowly(page, "60");
            await hold(300);
            await page.keyboard.press("Enter");
          });
          const view = await readView(page);
          expect(view.dimensions).toHaveLength(1);
          expect(view.dimensions[0]!.value.value).toBe(60);
        });

        await clips.run("offset", async () => {
          await sketch();
          const c1 = await mmAt(0.2, 0.52);
          const c2 = await mmAt(0.5, 0.88);
          await command(page, "sketch.rectangle.add", { corner1: c1, corner2: c2 });
          await chooseModify(page, "offset");
          const top = await px({ x: (c1.x + c2.x) / 2, y: Math.max(c1.y, c2.y) });
          await sketchClip("offset", async () => {
            await glide(page, top, 800);
            await hold(300);
            await page.mouse.down();
            await page.mouse.up();
            await glide(page, { x: top.x, y: top.y - 50 }, 700);
            await hold(300);
            await typeSlowly(page, "8");
            await hold(400);
            await page.keyboard.press("Enter");
          });
          expect((await readView(page)).lines).toHaveLength(8);
        });

        await clips.run("trim", async () => {
          await sketch();
          const left = await mmAt(0.12, 0.72);
          const right = { x: (await mmAt(0.8, 0.72)).x, y: left.y };
          const crossX = (await mmAt(0.42, 0.72)).x;
          const bottom = await mmAt(0.42, 0.92);
          const topPoint = { x: crossX, y: (await mmAt(0.42, 0.3)).y };
          await command(page, "sketch.line.add", { start: left, end: right });
          await command(page, "sketch.line.add", { start: { x: crossX, y: bottom.y }, end: topPoint });
          await chooseModify(page, "trim");
          const piece = await at(page, (crossX + right.x) / 2 + 6, left.y);
          await sketchClip("trim", async () => {
            await glide(page, piece, 900);
            await hold(1100);
            await page.mouse.down();
            await page.mouse.up();
            await hold(300);
          });
          const s = await readSketch(page);
          expect(s.lines).toHaveLength(2);
          const reach = Math.max(...s.points.filter((p) => Math.abs(p.y - left.y) < 1e-6).map((p) => p.x));
          expect(reach).toBeCloseTo(crossX, 3);
        });

        await clips.run("sketch-fillet", async () => {
          await sketch();
          const c1 = await mmAt(0.2, 0.5);
          const c2 = await mmAt(0.56, 0.9);
          await command(page, "sketch.rectangle.add", { corner1: c1, corner2: c2 });
          await chooseModify(page, "fillet");
          const corner = await px({ x: Math.max(c1.x, c2.x), y: Math.max(c1.y, c2.y) });
          await sketchClip("sketch-fillet", async () => {
            await glide(page, corner, 900);
            await hold(300);
            await page.mouse.down();
            await page.mouse.up();
            await hold(500);
            await typeSlowly(page, "12");
            await hold(500);
            await page.keyboard.press("Enter");
          });
          expect((await readSketch(page)).arcs).toHaveLength(1);
        });

        await clips.run("patternRect", async () => {
          await sketch();
          const centre = await mmAt(0.26, 0.52);
          await command(page, "sketch.circle.add", { center: centre, diameter: "14 mm" });
          const circle = (await readSketch(page)).circles[0]!.id;
          await selectIds(page, [circle]);
          await chooseTool(page, "patternRect");
          const start = await px(centre);
          await sketchClip(
            "patternRect",
            async () => {
              await glide(page, { x: start.x + 150, y: start.y }, 900);
              await hold(300);
              await typeSlowly(page, "4");
              await page.keyboard.press("Tab");
              await typeSlowly(page, "30");
              await hold(600);
              await page.keyboard.press("Enter");
            },
            { pointerFrom: { x: start.x + 60, y: start.y } },
          );
          expect((await readView(page)).patterns).toHaveLength(1);
        });

        await clips.run("sketch-mirror", async () => {
          await sketch();
          const p1 = await mmAt(0.1, 0.8);
          const p2 = await mmAt(0.2, 0.45);
          const p3 = await mmAt(0.34, 0.62);
          const axisTop = await mmAt(0.5, 0.3);
          const axisBottom = { x: axisTop.x, y: (await mmAt(0.5, 0.9)).y };
          await command(page, "sketch.line.add", { start: p1, end: p2 });
          await command(page, "sketch.line.add", { start: p2, end: p3 });
          await command(page, "sketch.line.add", { start: axisTop, end: axisBottom });
          const s = await readSketch(page);
          const mirrored = [lineBetween(s, [p1.x, p1.y], [p2.x, p2.y]), lineBetween(s, [p2.x, p2.y], [p3.x, p3.y])];
          const axis = lineBetween(s, [axisTop.x, axisTop.y], [axisBottom.x, axisBottom.y]);
          await selectIds(page, mirrored);
          await chooseTool(page, "mirror");
          const on = await px({ x: axisTop.x, y: (axisTop.y + axisBottom.y) / 2 });
          await sketchClip("sketch-mirror", async () => {
            await glide(page, { x: on.x, y: on.y + 40 }, 900);
            await hold(1200);
            await page.mouse.down();
            await page.mouse.up();
            await hold(300);
          });
          const after = await readSketch(page);
          expect(after.lines).toHaveLength(5);
          expect(after.lines.some((l) => l.id === axis)).toBe(true);
        });

        // ------------------------------------------------------------------------------------------------------------------------------
        await clips.run("extrude", async () => {
          await bodyScene(async () => {
            await sketchWith(page, { plane: "xy" }, [{ rect: [0, 0, 60, 40] }]);
          }, [[0, 0, 0], [60, 0, 0], [0, 40, 0], [60, 40, 0], [0, 0, 28], [60, 40, 28]], TALL_REGION);
          await page.getByTestId("tool-extrude").click();
          // The area is asked for (the card above the view) unless the program has already taken the only one.
          await expect(page.getByTestId("pick-profile-hint").or(page.getByTestId("extrude-dialog"))).toBeVisible({ timeout: 30_000 });
          const asked = await page.getByTestId("pick-profile-hint").isVisible();
          await page.screenshot({ path: process.env.HALFCUBE_CLIP_DEBUG ? `${process.env.HALFCUBE_CLIP_DEBUG}/extrude-start-${lang}.png` : undefined });
          await bodyClip("extrude", async () => {
            if (asked) await tapWorld([30, 20, 0], "profile", 1000);
            await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
            await hold(500);
            await tapOn("extrude-distance");
            await page.keyboard.press("Control+A");
            await typeSlowly(page, "28");
            await hold(500);
            await confirmDialog("extrude");
          }, { crop: TALL_CROP });
          const [made] = await expectBodies(page, 1);
          expect(made!.volume).toBeCloseTo(60 * 40 * 28, 1);
        });

        await clips.run("revolve", async () => {
          await bodyScene(async () => {
            await sketchWith(page, { plane: "xz" }, [{ rect: [10, 0, 24, 26] }, { line: [0, -6, 0, 32] }]);
          }, [[-24, -24, 0], [24, 24, 0], [-24, -24, 26], [24, 24, 26], [0, 0, 32]], TALL_REGION);
          await page.getByTestId("tool-revolve").click();
          await expect(page.getByTestId("revolve-dialog")).toBeVisible({ timeout: 30_000 });
          await bodyClip("revolve", async () => {
            await tapWorld([17, 0, 13], "profile", 750);
            await expect(page.getByTestId("revolve-profiles")).toHaveAttribute("data-chosen", "true");
            await tapWorld([0, 0, 28], "sketch", 650);
            await expect(page.getByTestId("revolve-axis")).toHaveAttribute("data-chosen", "true");
            await hold(250);
            await confirmDialog("revolve");
          }, { crop: TALL_CROP });
          const [ring] = await expectBodies(page, 1);
          expect(ring!.volume).toBeCloseTo(Math.PI * (24 ** 2 - 10 ** 2) * 26, 0);
        });

        await clips.run("fillet", async () => {
          await bodyScene(async () => {
            await plateWithBoss(page);
          }, PLATE_BOX);
          await openTool(page, "modify", "fillet");
          await bodyClip("fillet", async () => {
            await tapWorld([42, 20, 25], "edge", 1000);
            const radius = page.locator("[data-testid^='fillet-radius-']").first();
            await expect(radius).toBeVisible();
            await hold(400);
            await tapOn("[data-testid^='fillet-radius-']");
            await page.keyboard.press("Control+A");
            await typeSlowly(page, "4");
            await hold(600);
            await confirmDialog("fillet");
          });
          const [part] = await expectBodies(page, 1);
          expect(part!.volume).toBeLessThan(60 * 40 * 10 + Math.PI * 144 * 15);
        });

        await clips.run("chamfer", async () => {
          // A block that is taller than the default distance: the plate's edges are only as high as that distance and the preview would fail at first.
          await bodyScene(async () => {
            const made = await box(page, { w: 60, d: 40, h: 24, x: 30, y: 20 });
            await bodyShown(page, made.body);
          }, [[0, 0, 0], [60, 0, 0], [0, 40, 0], [60, 40, 0], [0, 0, 24], [60, 40, 24]]);
          await openTool(page, "modify", "chamfer");
          await bodyClip("chamfer", async () => {
            await tapWorld([30, 0, 24], "edge", 1000);
            await expect(page.locator("[data-testid^='chamfer-distance']").first()).toBeVisible();
            await hold(400);
            await tapOn("[data-testid^='chamfer-distance']");
            await page.keyboard.press("Control+A");
            await typeSlowly(page, "3");
            await hold(600);
            await confirmDialog("chamfer");
          });
          const [part] = await expectBodies(page, 1);
          expect(part!.volume).toBeLessThan(60 * 40 * 24);
        });

        await clips.run("shell", async () => {
          let id = "";
          await bodyScene(async () => {
            const made = await box(page, { w: 50, d: 40, h: 30, x: 25, y: 20 });
            id = made.body;
            await bodyShown(page, made.body);
          }, [[0, 0, 0], [50, 0, 0], [0, 40, 0], [50, 40, 0], [0, 0, 30], [50, 40, 30]]);
          await openTool(page, "modify", "shell");
          await bodyClip("shell", async () => {
            await tapWorld([25, 20, 30], "face", 1000);
            await expect(page.getByTestId("shell-thickness")).toBeVisible();
            await hold(400);
            await tapOn("shell-thickness");
            await page.keyboard.press("Control+A");
            await typeSlowly(page, "3");
            await hold(600);
            await confirmDialog("shell");
          });
          const [part] = await expectBodies(page, 1);
          expect(part!.volume).toBeLessThan(50 * 40 * 30 - 40 * 34 * 27 + 1);
          expect(part!.id).toBe(id);
        });

        await clips.run("hole", async () => {
          let id = "";
          await bodyScene(async () => {
            const plate = await box(page, { w: 60, d: 40, h: 10, x: 30, y: 20 });
            id = plate.body;
            await bodyShown(page, plate.body);
            await must(page, "sketch.create", { face: { body: plate.body, face: `${plate.feature}:top` } });
            await must(page, "sketch.circle.add", { center: { x: 30, y: 20 }, diameter: "10 mm" });
            const done = await must(page, "sketch.finish", {});
            await expect(page.getByTestId(`timeline-step-${done.sketch as string}`)).toHaveAttribute("data-state", "ok", { timeout: 30_000 });
          }, [[0, 0, 0], [60, 0, 0], [0, 40, 0], [60, 40, 0], [0, 0, 10], [60, 40, 10]], TALL_REGION);
          await page.getByTestId("tool-hole").click();
          await expect(page.getByTestId("hole-dialog")).toBeVisible({ timeout: 30_000 });
          await bodyClip("hole", async () => {
            await tapWorld([35, 20, 10], "sketch", 1000);
            await expect(page.getByTestId("hole-points")).toHaveAttribute("data-chosen", "true");
            await hold(400);
            await tapOn("hole-end-through");
            await hold(500);
            await confirmDialog("hole");
          }, { crop: TALL_CROP });
          const [part] = await expectBodies(page, 1);
          expect(part!.id).toBe(id);
          expect(part!.volume).toBeCloseTo(60 * 40 * 10 - Math.PI * 25 * 10, 1);
        });

        await clips.run("mirror", async () => {
          await bodyScene(async () => {
            const made = await box(page, { w: 24, d: 24, h: 14, x: 42, y: 20 });
            await bodyShown(page, made.body);
          }, [[-56, 8, 0], [56, 32, 0], [-56, 8, 14], [56, 32, 14]], { x0: 690, x1: 930, y0: 215, y1: 575 });
          await openFromMenu(page, "create", "mirror");
          await expect(page.getByTestId("mirror-dialog")).toBeVisible();
          const plane = await scanFor(page, "plane", planeCandidates(0));
          await bodyClip("mirror", async () => {
            await tapWorld([42, 20, 14], "face", 1000);
            await expect(page.getByTestId("mirror-objects")).toHaveAttribute("data-chosen", "true");
            await tapWorld(plane, "plane", 900);
            await expect(page.getByTestId("mirror-plane")).toHaveAttribute("data-chosen", "true");
            await hold(500);
            await confirmDialog("mirror");
          });
          await expectBodies(page, 2);
        });

        await clips.run("pattern", async () => {
          await bodyScene(async () => {
            const made = await box(page, { w: 20, d: 20, h: 14, x: 10, y: 10 });
            await bodyShown(page, made.body);
          }, [[0, 0, 0], [110, 0, 0], [0, 20, 0], [110, 20, 14]], TALL_REGION);
          await openFromMenu(page, "create", "pattern");
          await expect(page.getByTestId("pattern-dialog")).toBeVisible();
          // Two fields to fill (count and distance) take a little longer than the other body scenes.
          await bodyClip("pattern", async () => {
            await tapWorld([10, 10, 14], "face", 650);
            await expect(page.getByTestId("pattern-objects")).toHaveAttribute("data-chosen", "true");
            await tapWorld([10, 0, 14], "edge", 600);
            await expect(page.getByTestId("pattern-direction1")).toHaveAttribute("data-chosen", "true");
            await hold(150);
            await tapOn("pattern-count1", 500);
            await page.keyboard.press("Control+A");
            await typeSlowly(page, "4");
            await tapOn("pattern-spacing1", 450);
            await page.keyboard.press("Control+A");
            await typeSlowly(page, "30");
            await hold(300);
            await confirmDialog("pattern");
          }, { crop: TALL_CROP, maxSeconds: 8 });
          await expectBodies(page, 4);
        });
      } finally {
        await cdp.detach().catch(() => undefined);
      }
      runner.finish();
    });
  }
});
