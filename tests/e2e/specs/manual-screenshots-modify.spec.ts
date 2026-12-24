// Captures the figures of the chapter "Modify" of the user manual (docs/handbuch/de and docs/handbuch/en, folder "bilder"): the menu of the group, the dialogs of
// Press/Pull, Fillet, Chamfer, Shell, Draft, Scale, Combine, Offset face, Replace face, the three splits, Move/Copy, Align and Remove, the arrows and rings of the
// move tool, the paste target, the question before a body is deleted, and the window of the engine restart. The same pictures, without the numbered badges and in
// the light and dark look, are the review pictures of the designer.
// Runs only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder):
//   HALFCUBE_MANUAL_SHOTS=1 node tests/e2e/run.mjs manual-screenshots-modify
// The review pictures (German, theme "Präzision", light and dark) are written when HALFCUBE_REVIEW_SHOTS names a folder; HALFCUBE_REVIEW_FIGS may name the
// figures wanted, separated by commas.
// The figure of the engine restart needs an engine built with test commands and HALFCUBE_TEST_CRASH_STEP=f3 (the second box of a new document); without
// them it is not made and the test says so. The program is the suite's Electron program (inactive window on the secondary monitor); the figures are captured
// through the DevTools protocol at 1280 x 800 CSS pixels and scale 2, made-up demo parts only (tests/e2e/support/block5-scenes.ts).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CDPSession, Page } from "@playwright/test";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { clickWorld, idle, mm, must } from "../support/block4.ts";
import { bodyRow, modelSettled, openModify, scanFor, setFilters, topCentreOf } from "../support/block5.ts";
import { frameIn, pixelsPerMmAcross, PLATE_BOX, plateWithBoss, withOther, withTools, WITH_OTHER, WITH_TOOLS, type Demo } from "../support/block5-scenes.ts";
import { clickThe } from "../support/construction-more.ts";
import { clientNow } from "../support/faces.ts";
import { buildPartA, drawBoss, openSketchOnTop } from "../support/manual-parts.ts";
import {
  around, aroundAll, badge, capture, clearMarks, compose, languages, manualDisabled, openMain, padded, pointerAway, restImageDone, saver, settle, worldPoint, type Lang, type Point, type Rect,
} from "../support/manual-shots.ts";
import type { V3 } from "../support/block4.ts";

const reviewOut = process.env.HALFCUBE_REVIEW_SHOTS;
/** HALFCUBE_MANUAL_FIGS may name the manual figures wanted (separated by commas); the others are not made again. */
const manualOnly = (process.env.HALFCUBE_MANUAL_FIGS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const reviewOnly = (process.env.HALFCUBE_REVIEW_FIGS ?? "").split(",").map((s) => s.trim()).filter(Boolean);

interface Ctx {
  app: AppUnderTest;
  page: Page;
  cdp: CDPSession;
  lang: Lang;
  /** Numbered badges are part of the manual figures, not of the review pictures. */
  marks: boolean;
  open(): Promise<void>;
}

type Figure = (c: Ctx) => Promise<Buffer>;

/** The screen rectangle of the points (their bounding box), a little larger. */
async function rectOf(page: Page, points: readonly V3[], pad = 6): Promise<Rect> {
  const shown: Point[] = [];
  for (const p of points) shown.push(await worldPoint(page, p));
  const x = Math.min(...shown.map((p) => p.x)) - pad;
  const y = Math.min(...shown.map((p) => p.y)) - pad;
  return { x, y, width: Math.max(...shown.map((p) => p.x)) + pad - x, height: Math.max(...shown.map((p) => p.y)) + pad - y };
}

/** A scene opened and its camera framed. */
async function start(c: Ctx, build: (page: Page) => Promise<Demo>, points: readonly V3[]): Promise<Demo> {
  await c.open();
  const demo = await build(c.page);
  await frameIn(c.page, points);
  await restImageDone(c.page);
  return demo;
}

/** The dialog's preview is in the view and the picture is steady; the pointer is out of it. */
async function steady(page: Page, preview = true): Promise<void> {
  await idle(page);
  if (preview) await expect.poll(() => page.evaluate(() => (window as unknown as { __halfcube: { model: { getModelView(): { bodies: { preview: boolean }[] } } } }).__halfcube.model.getModelView().bodies.some((b) => b.preview)), { timeout: 30_000 }).toBe(true);
  // No field keeps the focus: its tip would cover the dialog.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  // A dialog that searches the largest value is photographed with its answer ("max. …"), not with "Computing the maximum …".
  await expect(page.locator("[data-limit-part='note']").filter({ hasText: /Maximum wird berechnet|Computing the maximum/, visible: true })).toHaveCount(0, { timeout: 120_000 });
  await restImageDone(page);
  await pointerAway(page);
}

/** The dialog plus the part it works on. */
async function dialogAndPart(c: Ctx, panel: string, points: readonly V3[], pad = 14): Promise<Buffer> {
  const part = await rectOf(c.page, points);
  const buffer = await aroundAll(c.cdp, [c.page.getByTestId(panel), part], pad);
  await clearMarks(c.page);
  return buffer;
}

/** The edge of the plate's top face at the front, picked in the view. */
const pick = (page: Page, p: V3, kind: string) => clickWorld(page, p, kind);

const figures: Record<string, Figure> = {
  "aendern-menue": async (c) => {
    const { page } = c;
    await start(c, plateWithBoss, PLATE_BOX);
    // The menu is longer than the window and scrolls inside itself: the picture shows its upper part; its end (the material entries) is the figure "material-menue".
    await page.getByTestId("toolgroup-modify-menu").click();
    const list = page.getByTestId("toolgroup-modify-list");
    await expect(list).toBeVisible();
    await settle(page);
    return aroundAll(c.cdp, [list, page.getByTestId("tool-pressPull"), page.getByTestId("tool-shell"), page.getByTestId("toolgroup-modify-menu")], 12);
  },

  "dialog-druecken-ziehen": async (c) => {
    const { page } = c;
    await start(c, plateWithBoss, PLATE_BOX);
    await openModify(page, "pressPull");
    await pick(page, [30, 20, 25], "face");
    await expect(page.getByTestId("offset-face-dialog")).toBeVisible();
    await page.getByTestId("offset-face-distance").fill("5");
    await steady(page);
    if (c.marks) await badge(page, await worldPoint(page, [30, 20, 30]), 1, "r");
    return dialogAndPart(c, "offset-face-panel", [...PLATE_BOX, [30, 20, 32]]);
  },

  "dialog-abrunden": async (c) => {
    const { page } = c;
    await start(c, plateWithBoss, PLATE_BOX);
    await openModify(page, "fillet");
    await pick(page, [15, 0, 10], "edge");
    await page.locator("[data-testid^='fillet-radius-']").first().fill("4");
    await steady(page);
    return dialogAndPart(c, "fillet-panel", PLATE_BOX);
  },

  "dialog-fase": async (c) => {
    const { page } = c;
    await start(c, plateWithBoss, PLATE_BOX);
    await openModify(page, "chamfer");
    await pick(page, [60, 10, 10], "edge");
    await page.locator("[data-testid^='chamfer-kind-twoDistances-']").first().click();
    const distances = page.locator("[data-testid^='chamfer-distance']");
    await distances.nth(0).fill("4");
    await distances.nth(1).fill("2");
    await steady(page);
    return dialogAndPart(c, "chamfer-panel", PLATE_BOX);
  },

  "dialog-schale": async (c) => {
    const { page } = c;
    await start(c, plateWithBoss, PLATE_BOX);
    await openModify(page, "shell");
    await pick(page, [30, 20, 25], "face");
    await page.getByTestId("shell-thickness").fill("2");
    await steady(page);
    return dialogAndPart(c, "shell-panel", PLATE_BOX);
  },

  "dialog-formschraege": async (c) => {
    const { page } = c;
    await start(c, plateWithBoss, PLATE_BOX);
    await openModify(page, "draft");
    await pick(page, [60, 20, 5], "face");
    await page.getByTestId("draft-neutral").click();
    await pick(page, [10, 10, 10], "face");
    await page.getByTestId("draft-angle").fill("5");
    await steady(page);
    return dialogAndPart(c, "draft-panel", PLATE_BOX);
  },

  "dialog-skalieren": async (c) => {
    const { page } = c;
    await start(c, plateWithBoss, PLATE_BOX);
    await openModify(page, "scale");
    await pick(page, [10, 10, 10], "face");
    await page.getByTestId("scale-factor").fill("1.5");
    await steady(page);
    return dialogAndPart(c, "scale-panel", [...PLATE_BOX, [90, 60, 37]]);
  },

  "dialog-kombinieren": async (c) => {
    const { page } = c;
    await start(c, withTools, WITH_TOOLS);
    await openModify(page, "combine");
    await pick(page, [10, 10, 10], "face");
    await pick(page, [70, 8, 15], "face");
    await pick(page, [70, 32, 15], "face");
    await steady(page);
    return dialogAndPart(c, "combine-panel", WITH_TOOLS);
  },

  "dialog-flaeche-versetzen": async (c) => {
    const { page } = c;
    await start(c, plateWithBoss, PLATE_BOX);
    await openModify(page, "offsetFace");
    await pick(page, [10, 10, 10], "face");
    await page.getByTestId("offset-face-distance").fill("-4");
    await steady(page);
    return dialogAndPart(c, "offset-face-panel", PLATE_BOX);
  },

  "dialog-flaeche-ersetzen": async (c) => {
    const { page } = c;
    await start(c, withOther, WITH_OTHER);
    await openModify(page, "replaceFace");
    await pick(page, [30, 20, 25], "face");
    await page.getByTestId("replace-face-target").click();
    await pick(page, [90, 20, 30], "face");
    await steady(page);
    return dialogAndPart(c, "replace-face-panel", WITH_OTHER);
  },

  "dialog-koerper-teilen": async (c) => {
    const { page } = c;
    await c.open();
    await plateWithBoss(page);
    await must(page, "constructionPlane.create", { kind: "offset", plane: { kind: "originPlane", plane: "yz" }, distance: mm(30) });
    await frameIn(page, PLATE_BOX);
    await openModify(page, "splitBody");
    await pick(page, [10, 10, 10], "face");
    await page.getByTestId("splitBody-tools").click();
    const grid: V3[] = [];
    for (let y = -10; y <= 50; y += 4) for (let z = -6; z <= 36; z += 4) grid.push([30, y, z]);
    await pick(page, await scanFor(page, "construction", grid), "construction");
    await steady(page);
    return dialogAndPart(c, "splitBody-panel", PLATE_BOX);
  },

  "dialog-flaeche-teilen": async (c) => {
    const { page } = c;
    await c.open();
    // The plate with a sketch of the boss's circle on its top face, not yet extruded: the curve the face is split along.
    await buildPartA(page);
    await openSketchOnTop(page);
    await drawBoss(page, 24);
    await page.getByTestId("finish-sketch").click();
    await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
    await frameIn(page, [[0, 0, 0], [60, 0, 0], [0, 40, 0], [60, 40, 10]]);
    await openModify(page, "splitFace");
    await pick(page, [10, 10, 10], "face");
    await page.getByTestId("splitFace-toolKind-curves").click();
    await clickWorld(page, [42, 20, 10]);
    await steady(page);
    return dialogAndPart(c, "splitFace-panel", [[0, 0, 0], [60, 0, 0], [0, 40, 0], [60, 40, 10]]);
  },

  "dialog-silhouette-teilen": async (c) => {
    const { page } = c;
    await start(c, plateWithBoss, PLATE_BOX);
    await openModify(page, "splitSilhouette");
    await pick(page, [38.5, 11.5, 17], "face");
    await page.getByTestId("splitSilhouette-direction").click();
    // The X axis, where it shows between the dialog and the plate.
    await clickThe(page, { kind: "construction", step: "origin:x" }, [-4, -3, -6, -2, -8].map((x): V3 => [x, 0, 0]));
    await steady(page);
    return dialogAndPart(c, "splitSilhouette-panel", PLATE_BOX);
  },

  "dialog-verschieben": async (c) => {
    const { page } = c;
    await start(c, plateWithBoss, PLATE_BOX);
    await openModify(page, "move");
    await pick(page, [30, 20, 25], "face");
    await page.getByTestId("move-x").fill("20");
    await steady(page);
    return dialogAndPart(c, "move-panel", [...PLATE_BOX, [80, 40, 25]]);
  },

  "verschieben-griffe": async (c) => {
    const { page, cdp } = c;
    await start(c, plateWithBoss, PLATE_BOX);
    await openModify(page, "move");
    await pick(page, [30, 20, 25], "face");
    await page.getByTestId("move-x").fill("0");
    await steady(page, false);
    const handles = () =>
      page.evaluate(() => {
        const d = (window as unknown as { __halfcube: { viewport: { paneViewport(slot: number): { moveHandles: { data: { start: number[]; offset: number[] } } } } } }).__halfcube.viewport.paneViewport(0).moveHandles.data;
        return d.start.map((v, i) => v + d.offset[i]!) as V3;
      });
    const pivot = await handles();
    const at = await clientNow(page, pivot);
    const ppmOf = async (axis: 0 | 1 | 2) => {
      const next = [...pivot] as V3;
      next[axis] += 1;
      const q = await clientNow(page, next);
      return { dx: q.x - at.x, dy: q.y - at.y, ppm: Math.hypot(q.x - at.x, q.y - at.y) };
    };
    const across = await pixelsPerMmAcross(page, pivot);
    const crop = async (): Promise<Buffer> => capture(cdp, padded({ x: at.x - 130, y: at.y - 130, width: 300, height: 260 }, 0));
    // The arrows: a badge at the tip of each.
    if (c.marks) {
      for (const axis of [0, 1, 2] as const) {
        const m = await ppmOf(axis);
        const tip = (100 * m.ppm) / across;
        await badge(page, { x: at.x + (m.dx / m.ppm) * (tip + 12), y: at.y + (m.dy / m.ppm) * (tip + 12) }, axis + 1, "c");
      }
    }
    const arrows = await crop();
    await clearMarks(page);
    // Touching the pivot opens the rings.
    await page.mouse.move(at.x + 30, at.y + 30);
    await page.mouse.move(at.x, at.y, { steps: 4 });
    const ringsOpen = () => page.evaluate(() => (window as unknown as { __halfcube: { viewport: { paneViewport(slot: number): { moveHandles: { look(): { ringsOpen: boolean } } } } } }).__halfcube.viewport.paneViewport(0).moveHandles.look().ringsOpen);
    await expect.poll(ringsOpen).toBe(true);
    // The pointer leaves the pivot (its tip would cover the picture) when the rings stay open without it.
    await page.mouse.move(at.x + 170, at.y - 110, { steps: 4 });
    await settle(page);
    if (!(await ringsOpen())) {
      await page.mouse.move(at.x, at.y, { steps: 4 });
      await expect.poll(ringsOpen).toBe(true);
      await settle(page);
    }
    if (c.marks) {
      for (const axis of [0, 1, 2] as const) {
        const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
        const r = 72 / across;
        const p = pivot.map((x, i) => (i === u || i === v ? x + r * Math.SQRT1_2 : x)) as V3;
        await badge(page, await clientNow(page, p), axis + 4, "c");
      }
    }
    // The pivot's hover hint would run past the picture's edge; the rings are what this picture shows.
    await page.getByTestId("move-handle-tip").evaluate((el) => ((el as HTMLElement).style.visibility = "hidden")).catch(() => undefined);
    const rings = await crop();
    await clearMarks(page);
    return compose(page, cdp, [arrows, rings], "row", 12);
  },

  "dialog-ausrichten": async (c) => {
    const { page } = c;
    await start(c, withOther, WITH_OTHER);
    await openModify(page, "align");
    await pick(page, [80, 20, 15], "face");
    await page.getByTestId("align-from").click();
    await pick(page, [90, 20, 30], "face");
    await page.getByTestId("align-to").click();
    await pick(page, [30, 20, 25], "face");
    await page.getByTestId("align-flip").click();
    await steady(page);
    if (c.marks) {
      await badge(page, await worldPoint(page, [90, 20, 30]), 1, "t");
      await badge(page, await worldPoint(page, [30, 20, 25]), 2, "t");
    }
    return dialogAndPart(c, "align-panel", WITH_OTHER);
  },

  "dialog-entfernen": async (c) => {
    const { page } = c;
    const demo = await start(c, withOther, WITH_OTHER);
    await openModify(page, "remove");
    await page.getByTestId(`remove-body-${demo.other}`).click();
    await page.getByTestId("remove-ok").click();
    await expect(page.getByTestId("remove-dialog")).toHaveCount(0, { timeout: 30_000 });
    await modelSettled(page);
    // The step's dialog open again, the browser shows the body's row.
    const steps = await page.locator("[data-testid^='timeline-step-']").all();
    await steps.at(-1)!.dblclick();
    await expect(page.getByTestId("remove-dialog")).toBeVisible();
    await expect(bodyRow(page, demo.other!)).toContainText(/removed by|entfernt von/);
    await settle(page);
    await pointerAway(page);
    const buffer = await aroundAll(c.cdp, [page.getByTestId("remove-panel"), bodyRow(page, demo.other!)], 16);
    return buffer;
  },

  "loeschen-rueckfrage-koerper": async (c) => {
    const { page } = c;
    const demo = await start(c, withOther, WITH_OTHER);
    // A later step uses the block: deleting it takes that step with it, and the question lists it.
    await must(page, "move.create", { objects: [demo.other], kind: "translate", x: mm(5), y: mm(0), z: mm(0) });
    await modelSettled(page);
    await setFilters(page, ["body"]);
    await clickWorld(page, await topCentreOf(page, demo.other!));
    await openModify(page, "delete");
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId("delete-dependents").locator("li")).not.toHaveCount(0);
    await settle(page);
    await pointerAway(page);
    return around(c.cdp, dialog, 14);
  },

  "einfuegen-ziel": async (c) => {
    const { page } = c;
    const demo = await start(c, withOther, WITH_OTHER);
    await setFilters(page, ["body"]);
    await clickWorld(page, await topCentreOf(page, demo.other!));
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("Control+c");
    // The marking goes by itself after 2.5 s; for the picture it stays.
    await page.evaluate(() => {
      const original = window.setTimeout.bind(window);
      window.setTimeout = ((handler: TimerHandler, ms?: number, ...args: unknown[]) => original(handler, ms === 2500 ? 600_000 : ms, ...args)) as typeof window.setTimeout;
    });
    const at = await clientNow(page, [46, 28, 10]);
    await page.mouse.move(at.x - 30, at.y - 30);
    await page.mouse.move(at.x, at.y, { steps: 4 });
    await idle(page);
    await page.keyboard.press("Control+v");
    await expect.poll(() => page.evaluate(() => (window as unknown as { __halfcube: { viewport: { paneViewport(slot: number): { pasteTarget: unknown } } } }).__halfcube.viewport.paneViewport(0).pasteTarget !== null)).toBe(true);
    await modelSettled(page);
    await restImageDone(page);
    if (c.marks) {
      await badge(page, await worldPoint(page, [58, 36, 10]), 1, "r");
      await badge(page, at, 2, "r");
    }
    const part = await rectOf(page, [[0, 0, 0], [60, 40, 25], [60, 0, 0], [0, 40, 0], [46, 28, 40]], 20);
    const buffer = await capture(c.cdp, padded(part, 16));
    await clearMarks(page);
    return buffer;
  },

  // Only for the designer: the browser rows of a body a combine used up and of a body a remove took out of the result.
  "baum-verbraucht-entfernt": async (c) => {
    const { page } = c;
    const demo = await start(c, withTools, WITH_TOOLS);
    await must(page, "combine.create", { target: demo.plate, tools: [demo.tools![0]], operation: "join" });
    await must(page, "remove.create", { bodies: [demo.tools![1]] });
    await modelSettled(page);
    await settle(page);
    await pointerAway(page);
    return around(c.cdp, page.getByTestId("browser-tree"), 4);
  },
};

const names = Object.keys(figures);

test.describe("manual figures: the group Modify", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(900_000);

  for (const lang of languages) {
    test(`figures of the chapter Modify (${lang})`, async ({ app }) => {
      const { page } = app;
      const save = saver(lang);
      const cdp = await page.context().newCDPSession(page);
      await page.emulateMedia({ reducedMotion: "reduce" });
      const failures: string[] = [];
      try {
        for (const name of names) {
          if (name === "baum-verbraucht-entfernt") continue;
          if (manualOnly.length > 0 && !manualOnly.includes(name)) continue;
          try {
            const ctx: Ctx = { app, page, cdp, lang, marks: true, open: () => openMain(app, cdp, lang, "") };
            save(name, await figures[name]!(ctx));
          } catch (e) {
            failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
          }
        }
      } finally {
        await cdp.send("Emulation.clearDeviceMetricsOverride").catch(() => undefined);
        await cdp.detach().catch(() => undefined);
        await page.emulateMedia({ reducedMotion: null }).catch(() => undefined);
      }
      if (failures.length > 0) throw new Error(`${failures.length} figure(s) failed:\n${failures.join("\n---\n")}`);
    });

    test(`figure of the engine restart (${lang})`, async ({ app }) => {
      test.skip(process.env.HALFCUBE_TEST_CRASH_STEP !== "f3", "HALFCUBE_TEST_CRASH_STEP=f3 and an engine with test commands are needed");
      const { page } = app;
      const save = saver(lang);
      const cdp = await page.context().newCDPSession(page);
      await page.emulateMedia({ reducedMotion: "reduce" });
      try {
        await openMain(app, cdp, lang, "");
        await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
        await must(page, "box.create", { plane: "xy", width: mm(20), depth: mm(20), height: mm(10) });
        // A copy of the restart window is kept when it shows the crash words: the window itself is gone again within a second.
        await page.evaluate(() => {
          const keep = (): void => {
            const panel = document.querySelector("[data-testid=loading-panel]");
            if (!panel || document.getElementById("manual-crash-copy") || !/crash|abgest/i.test(panel.textContent ?? "")) return;
            const copy = panel.cloneNode(true) as HTMLElement;
            copy.id = "manual-crash-copy";
            copy.removeAttribute("data-testid");
            document.body.appendChild(copy);
          };
          new MutationObserver(keep).observe(document.body, { subtree: true, childList: true, characterData: true });
        });
        const second = must(page, "box.create", { plane: "xy", width: mm(10), depth: mm(10), height: mm(10), centerX: 40 }).catch(() => undefined);
        await expect(page.locator("#manual-crash-copy .hc-panel")).toBeVisible({ timeout: 30_000 });
        await second;
        await settle(page);
        save("engine-neustart-absturz", await around(cdp, page.locator("#manual-crash-copy .hc-panel"), 30));
      } finally {
        await cdp.send("Emulation.clearDeviceMetricsOverride").catch(() => undefined);
        await cdp.detach().catch(() => undefined);
        await page.emulateMedia({ reducedMotion: null }).catch(() => undefined);
      }
    });
  }
});

test.describe("review pictures: the group Modify", () => {
  test.skip(reviewOut === undefined || reviewOut === "", "only when HALFCUBE_REVIEW_SHOTS names a folder");
  test.setTimeout(900_000);

  for (const mode of ["light", "dark"] as const) {
    test(`review pictures, German, theme Präzision, ${mode}`, async ({ app }) => {
      const { page } = app;
      const cdp = await page.context().newCDPSession(page);
      await page.emulateMedia({ reducedMotion: "reduce" });
      mkdirSync(reviewOut!, { recursive: true });
      const failures: string[] = [];
      const wanted = reviewOnly.length > 0 ? names.filter((n) => reviewOnly.includes(n)) : names;
      try {
        for (const name of wanted) {
          try {
            const ctx: Ctx = { app, page, cdp, lang: "de", marks: false, open: () => openMain(app, cdp, "de", "", { mode }) };
            writeFileSync(join(reviewOut!, `${name}-${mode}.png`), await figures[name]!(ctx));
          } catch (e) {
            failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
          }
        }
      } finally {
        await cdp.send("Emulation.clearDeviceMetricsOverride").catch(() => undefined);
        await cdp.detach().catch(() => undefined);
        await page.emulateMedia({ reducedMotion: null }).catch(() => undefined);
      }
      if (failures.length > 0) throw new Error(`${failures.length} picture(s) failed:\n${failures.join("\n---\n")}`);
    });
  }
});

