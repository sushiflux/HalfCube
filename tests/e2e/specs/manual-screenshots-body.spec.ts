// Captures the figures of the body, selection and analysis chapters of the user manual (docs/handbuch/de and docs/handbuch/en, folder "bilder"):
// chapter 7 (extrude dialog, timeline, transparency), 10 (selecting) and 11 (analyses).
// Runs only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder):
//   HALFCUBE_MANUAL_SHOTS=1 npm run test:e2e -- manual-screenshots-body
// The program is the suite's Electron program (inactive window on the secondary monitor); the figures are captured through the DevTools
// protocol at 1280 x 800 CSS pixels and scale 2, theme "Präzision", light, the program in the language of the manual, made-up demo
// parts only (tests/e2e/support/manual-parts.ts: part A and B, built through the window and then opened as a stored document).
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { cameraSettled, clickAt, clientNow } from "../support/faces.ts";
import {
  around, aroundAll, badge, capture, clearMarks, composeGrid, documentText, endDrag, figureRunner, frame, holdDrag, languages, manualDisabled, openMain, padded, pointerAway, pointerTo, restImageDone,
  saver, settle, standardView, union, worldPoint, type Piece, type Point, type Rect,
} from "../support/manual-shots.ts";
import { buildPartA, buildPartB, drawBoss, localizeNames, openSketchOnTop } from "../support/manual-parts.ts";
import { cutFaceDocument, lostExtrudeFaceDocument, timelineDocument } from "../support/timeline-document.ts";
import { serializeDocument } from "../../../app/src/document/validate.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";

const viewBox = async (page: Page) => (await page.getByTestId("viewport-host").boundingBox())!;
const boxOf = async (target: Locator): Promise<Rect> => (await target.boundingBox())!;

/** The screen rectangle of a world box (all eight corners projected). */
async function screenBox(page: Page, min: [number, number, number], max: [number, number, number]): Promise<Rect> {
  const points: Point[] = [];
  for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) points.push(await worldPoint(page, [x, y, z]));
  return { x: Math.min(...points.map((p) => p.x)), y: Math.min(...points.map((p) => p.y)), width: Math.max(...points.map((p) => p.x)) - Math.min(...points.map((p) => p.x)), height: Math.max(...points.map((p) => p.y)) - Math.min(...points.map((p) => p.y)) };
}

/** A picture of width x height CSS pixels centred on a page point (moved inside the 3D view when it would stick out). */
async function viewCrop(page: Page, cdp: Parameters<typeof capture>[0], centre: Point, width: number, height: number): Promise<Buffer> {
  const v = await viewBox(page);
  let x = Math.min(Math.max(v.x, centre.x - width / 2), v.x + v.width - width);
  const y = Math.min(Math.max(v.y, centre.y - height / 2), v.y + v.height - height);
  // The axis navigator and the home button stay out of the picture: a crop that would reach into their column ends before it.
  const nav = await page.getByTestId("axis-navigator").boundingBox();
  if (nav && y < nav.y + nav.height + 20 && x + width > nav.x - 8) x = Math.max(v.x, nav.x - 8 - width);
  return capture(cdp, { x, y, width, height });
}

/** The screen rectangle of the circle of 24 mm at (30, 20) on the plane z (36 points of its rim). */
async function discBox(page: Page, z: number): Promise<Rect> {
  const rim: Point[] = [];
  for (let i = 0; i < 36; i++) rim.push(await worldPoint(page, [30 + 12 * Math.cos((i * Math.PI) / 18), 20 + 12 * Math.sin((i * Math.PI) / 18), z]));
  const x0 = Math.min(...rim.map((p) => p.x));
  const y0 = Math.min(...rim.map((p) => p.y));
  return { x: x0, y: y0, width: Math.max(...rim.map((p) => p.x)) - x0, height: Math.max(...rim.map((p) => p.y)) - y0 };
}

const analysisInfo = (page: Page) =>
  page.evaluate(() => (window as unknown as { __halfcube: { viewport: { analysisInfo(): { surfaces: number; combSegments: number } } } }).__halfcube.viewport.analysisInfo());

test.describe("manual figures: bodies, selecting, analyses", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(900_000);

  for (const lang of languages) {
    test(`figures of the body chapters (${lang})`, async ({ app }) => {
      const { page } = app;
      const save = saver(lang);
      const figures = figureRunner();
      const cdp = await page.context().newCDPSession(page);
      await page.emulateMedia({ reducedMotion: "reduce" });
      const open = (search = "", options: Parameters<typeof openMain>[4] = {}) => openMain(app, cdp, lang, search, options);
      const ready = async () => {
        await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
        await expect.poll(() => page.evaluate(() => Boolean((window as unknown as { __halfcube?: { viewport?: unknown } }).__halfcube?.viewport)), { timeout: 30_000 }).toBe(true);
      };
      let partB = "";
      /** Part A with the sketch of the boss finished but not extruded yet: its circle lies on the top face, free to hover. */
      let partA2 = "";
      const openPartB = (search = "", options: Parameters<typeof openMain>[4] = {}) => open(search, { doc: partB, rest: true, ...options });
      const blur = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      const addAnalysis = async (kind: "zebra" | "curvatureMap" | "curvatureComb") => {
        await page.getByTestId("tool-analysis").click();
        await page.getByTestId(`analysis-new-${kind}`).click();
        await expect(page.locator(`[data-testid^='tree-row-analysis:'][data-kind='${kind}']`)).toHaveCount(1);
      };
      /** A fixture document (German names) put into the language of the window, as the stored text a window can start with. */
      const stored = (doc: HalfCubeDocument): string => serializeDocument(localizeNames(doc, lang));
      const runCommand = (id: string, params?: unknown) =>
        page.evaluate(([i, p]) => (window as unknown as { __halfcube: { model: { commands: { run(id: string, p: unknown): Promise<{ ok: boolean }> } } } }).__halfcube.model.commands.run(i, p), [id, params] as const);
      const builtBodies = () =>
        page.evaluate(() => (window as unknown as { __halfcube: { model: { getModelView(): { bodies: { preview: boolean }[] } } } }).__halfcube.model.getModelView().bodies.filter((b) => !b.preview).length);
      /** Opens a fixture document and waits until the engine has built `bodies` of its bodies. */
      const openDocument = async (doc: HalfCubeDocument, bodies: number, options: Parameters<typeof openMain>[4] = {}) => {
        await open("", { doc: stored(doc), rest: true, ...options });
        await expect.poll(builtBodies, { timeout: 30_000 }).toBe(bodies);
      };
      const step = (id: string) => page.getByTestId(`timeline-step-${id}`);
      const row = (id: string) => page.getByTestId(`tree-row-${id}`);
      /** The part's middle on the screen (the boss and the plate), for the crops of the 3D view. */
      const partCentre = async (): Promise<Point> => {
        const b = await screenBox(page, [0, 0, 0], [60, 40, 25]);
        return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      };

      try {
        await figures.run("part B", async () => {
          await open();
          await ready();
          await buildPartB(page);
          partB = await documentText(page);
        });
        await figures.run("part A with sketch", async () => {
          await open();
          await ready();
          await buildPartA(page);
          await openSketchOnTop(page);
          await drawBoss(page, 24);
          await page.getByTestId("finish-sketch").click();
          await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
          partA2 = await documentText(page);
        });
        if (partB === "" || partA2 === "") throw new Error("the demo parts could not be built");

        // Chapter 7.1: the dialog "Extrude" on a sketch on the top face: face, direction, distance, result "Join" with its target; preview in the view.
        await figures.run("koerper-dialog", async () => {
          await open();
          await ready();
          await buildPartA(page);
          await openSketchOnTop(page);
          await drawBoss(page, 24);
          await page.keyboard.press("e");
          await expect(page.getByTestId("pick-profile-hint")).toBeVisible({ timeout: 15_000 });
          await cameraSettled(page);
          const disc = await clientNow(page, [30, 20, 10]);
          await clickAt(page, disc);
          await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
          await page.getByTestId("extrude-distance").fill("15");
          await page.getByTestId("extrude-join").click();
          await expect(page.getByTestId("extrude-join")).toHaveAttribute("aria-checked", "true");
          await expect.poll(() => page.evaluate(() => (window as unknown as { __halfcube: { model: { getModelView(): { bodies: { preview: boolean }[] } } } }).__halfcube.model.getModelView().bodies.some((b) => b.preview)), { timeout: 30_000 }).toBe(true);
          await restImageDone(page);
          await blur();
          await pointerAway(page);
          const dialog = page.getByTestId("extrude-dialog");
          await badge(page, page.getByTestId("extrude-profile"), 1, "l");
          await badge(page, page.getByTestId("extrude-one-side"), 2, "l");
          await badge(page, page.getByTestId("extrude-distance").locator(".."), 3, "l");
          await badge(page, page.getByTestId("extrude-join"), 4, "r");
          await badge(page, page.getByTestId("extrude-ok"), 5, "t");
          const box = await boxOf(page.getByTestId("extrude-panel"));
          save("koerper-dialog", await capture(cdp, padded(union([box, await boxOf(dialog)]), 14)));
        });

        // Chapter 7.10: the timeline with the names off, the first sketch opened with its plus: its steps (rectangle, dimensions).
        await figures.run("koerper-zeitleiste", async () => {
          await openPartB();
          const plus = page.locator("[data-testid^='timeline-expand-']").first();
          await plus.click();
          await expect(page.locator("[data-testid^='timeline-sub-']").first()).toBeVisible();
          await blur();
          await pointerAway(page);
          await frame(page, plus, 2);
          const timeline = await boxOf(page.getByTestId("timeline"));
          save("koerper-zeitleiste", await capture(cdp, { x: 0, y: timeline.y - 8, width: 1280, height: timeline.height + 8 }));
        });

        // Chapter 7.11: the timeline with a switched-off step (and the step that builds on it) and the rollback marker before the last step.
        await figures.run("koerper-zeitleiste-marke", async () => {
          await openDocument(timelineDocument(), 2, { set: { timelineLabels: "names" } });
          expect((await runCommand("timeline.setSuppressed", { steps: ["f5"], suppressed: true })).ok).toBe(true);
          expect((await runCommand("timeline.rollTo", { before: "f8" })).ok).toBe(true);
          await expect(step("f5")).toHaveAttribute("data-look", "suppressed");
          await expect(step("f6")).toHaveAttribute("data-look", "suppressed");
          await expect(step("f8")).toHaveAttribute("data-look", "rolledBack");
          await restImageDone(page);
          await blur();
          await pointerAway(page);
          // The view bar above the timeline stays out of this figure: it is hidden for the picture only.
          await page.evaluate(() => ((document.querySelector("[data-testid=navbar]") as HTMLElement).style.visibility = "hidden"));
          await badge(page, step("f5"), 1, "t");
          await badge(page, step("f6"), 2, "t");
          await badge(page, page.getByTestId("timeline-marker"), 3, "t");
          await badge(page, step("f8"), 4, "t");
          await badge(page, page.getByTestId("timeline-position"), 5, "t");
          const timeline = await boxOf(page.getByTestId("timeline"));
          save("koerper-zeitleiste-marke", await capture(cdp, { x: 0, y: timeline.y - 36, width: 1280, height: timeline.height + 36 }));
        });

        // Chapter 7.11: the menu of a step whose face is lost: "Show error" and "Choose again" on top, a line below them.
        await figures.run("koerper-schritt-menue-neu-waehlen", async () => {
          await openDocument(lostExtrudeFaceDocument(), 1);
          await expect(step("f4")).toHaveAttribute("data-state", "error", { timeout: 30_000 });
          await step("f4").click({ button: "right" });
          await expect(page.getByTestId("step-menu")).toBeVisible();
          await expect(page.getByTestId("edit-menu-showError")).toBeFocused();
          await settle(page);
          await pointerAway(page);
          await frame(page, page.getByTestId("edit-menu-repick"), 1);
          save("koerper-schritt-menue-neu-waehlen", await aroundAll(cdp, [page.getByTestId("step-menu"), step("f1"), step("f4")], 8));
        });

        // Chapter 7.11: the question before a step is deleted: the steps that depend on it and the body that goes with them.
        await figures.run("koerper-loeschen-rueckfrage", async () => {
          await openDocument(timelineDocument(), 2);
          await row("sketch:f1").click({ button: "right" });
          await page.getByTestId("edit-menu-delete").click();
          const dialog = page.getByRole("alertdialog");
          await expect(dialog).toBeVisible();
          await expect(page.getByTestId("delete-dependents").locator("li")).toHaveCount(3);
          await settle(page);
          await pointerAway(page);
          await frame(page, page.getByTestId("delete-dependents"), 4);
          save("koerper-loeschen-rueckfrage", await around(cdp, dialog, 14));
        });

        // Chapter 7.11: renaming a step in the timeline (F2): the name is taken, the field is red and a box says why before any Enter.
        await figures.run("koerper-umbenennen-fehler", async () => {
          await openDocument(timelineDocument(), 2);
          await step("f2").focus();
          await page.keyboard.press("F2");
          const field = page.getByTestId("timeline-rename");
          await expect(field).toBeFocused();
          const taken = await page.evaluate(() => (window as unknown as { __halfcube: { model: { document: { getSnapshot(): { timeline: { name: string }[] } } } } }).__halfcube.model.document.getSnapshot().timeline[0]!.name);
          await field.fill("");
          await field.pressSequentially(taken.toLowerCase());
          await expect(field).toHaveAttribute("aria-invalid", "true");
          await expect(page.getByTestId("timeline-rename-message")).toBeVisible();
          await settle(page);
          await pointerAway(page);
          save("koerper-umbenennen-fehler", await aroundAll(cdp, [page.getByTestId("timeline-rename-box"), page.getByTestId("timeline-rename-message"), step("f2")], 12));
        });

        // Chapter 7.9: the field "Face" of the dialog in its two broken states: "Reference lost" and "Ambiguous: 2 pieces".
        await figures.run("koerper-bezug-zustaende", async () => {
          const pieces: Piece[] = [];
          for (const [doc, kind, failed] of [[lostExtrudeFaceDocument(), "lost", "f4"], [cutFaceDocument(), "ambiguous", "f3"]] as const) {
            await openDocument(doc, 1);
            await expect(step(failed)).toHaveAttribute("data-state", "error", { timeout: 30_000 });
            await step(failed).dblclick();
            await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
            await expect(page.getByTestId("extrude-face")).toHaveAttribute("data-lost-kind", kind, { timeout: 20_000 });
            await expect(page.getByTestId("extrude-failure")).toBeVisible();
            await restImageDone(page);
            await blur();
            await pointerAway(page);
            await frame(page, page.getByTestId("extrude-face"), 3);
            await frame(page, page.getByTestId("extrude-face-repick"), 2);
            pieces.push({ image: await aroundAll(cdp, [page.getByTestId("extrude-panel"), page.getByTestId("extrude-dialog"), page.getByTestId("extrude-failure")], 12) });
          }
          save("koerper-bezug-zustaende", await composeGrid(page, cdp, pieces, { columns: 2, gap: 12, fit: true }));
        });

        // Chapter 7.11: a step is refused while a sketch is open: the status bar says why, the marker is off with its reason as the hint.
        await figures.run("koerper-aktion-nicht-moeglich", async () => {
          await openDocument(timelineDocument(), 2);
          await row("sketch:f7").dblclick();
          await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
          await step("f8").focus();
          await page.keyboard.press("Delete");
          await expect(page.getByTestId("status-message")).not.toHaveText("");
          const marker = page.getByTestId("timeline-marker");
          await expect(marker).toHaveAttribute("aria-disabled", "true");
          const at = await boxOf(marker);
          await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2, { steps: 4 });
          const tip = page.locator(".hc-tip", { has: marker });
          await expect(tip).toHaveAttribute("data-tip", /.+/);
          await expect.poll(() => tip.evaluate((el) => getComputedStyle(el, "::after").opacity), { timeout: 5_000 }).toBe("1");
          await settle(page);
          await frame(page, page.getByTestId("status-message"), 2);
          // The screenshot has no pointer: the mouse pointer over the marker is the "not allowed" sign, drawn here as the system draws it.
          await page.evaluate(({ x, y }) => {
            const el = document.createElement("div");
            el.setAttribute("data-manual-mark", "pointer");
            el.style.cssText = `position:fixed;left:${x}px;top:${y}px;width:22px;height:22px;z-index:2147483647;pointer-events:none`;
            el.innerHTML = '<svg viewBox="0 0 22 22" width="22" height="22"><circle cx="11" cy="11" r="8" fill="#fff" fill-opacity=".85" stroke="#d92d20" stroke-width="2.5"/><path d="M5.5 16.5 16.5 5.5" stroke="#d92d20" stroke-width="2.5" stroke-linecap="round"/></svg>';
            document.body.appendChild(el);
          }, { x: at.x + at.width / 2 + 2, y: at.y + at.height / 2 + 2 });
          const timeline = await boxOf(page.getByTestId("timeline"));
          const bar = await boxOf(page.getByTestId("status-bar"));
          save("koerper-aktion-nicht-moeglich", await capture(cdp, { x: 0, y: timeline.y - 70, width: 1280, height: bar.y + bar.height - (timeline.y - 70) }));
        });

        // Chapter 7.11: the menu of a sketch in the browser: its own entry first, then the line and the editing entries.
        await figures.run("koerper-schritt-menue-skizze", async () => {
          await openDocument(timelineDocument(), 2);
          await row("sketch:f1").click({ button: "right" });
          await expect(page.getByTestId("sketch-plane-menu")).toBeVisible();
          await expect(page.getByTestId("edit-menu-line-rename")).toBeVisible();
          await settle(page);
          await pointerAway(page);
          await frame(page, page.getByTestId("edit-menu-line-rename"), 2);
          save("koerper-schritt-menue-skizze", await aroundAll(cdp, [page.getByTestId("sketch-plane-menu"), row("sketch:f1")], 10));
        });

        // Chapter 11.1: the analysis of a body whose step is switched off: the note in the properties says why nothing is drawn.
        await figures.run("analyse-nicht-berechnet", async () => {
          await openPartB();
          await addAnalysis("zebra");
          await expect(page.getByTestId("analysis-properties")).toBeVisible();
          await expect.poll(async () => (await analysisInfo(page)).surfaces, { timeout: 30_000 }).toBe(1);
          const extrude = await page.evaluate(() => (window as unknown as { __halfcube: { model: { document: { getSnapshot(): { timeline: { id: string; type: string }[] } } } } }).__halfcube.model.document.getSnapshot().timeline.find((f) => f.type === "extrude")!.id);
          await step(extrude).click({ button: "right" });
          await page.getByTestId("edit-menu-suppress").click();
          await expect(page.getByTestId("analysis-hint-unbuilt")).toBeVisible();
          await restImageDone(page);
          await blur();
          await pointerAway(page);
          await frame(page, page.getByTestId("analysis-hint-unbuilt"), 3);
          save("analyse-nicht-berechnet", await capture(cdp, padded(await boxOf(page.getByTestId("browser-tree")), 14)));
        });

        // Chapter 7.12: right-click on the body in the browser: the menu "Transparency" with the slider on 50 % and the quick steps.
        await figures.run("koerper-durchsichtig", async () => {
          await openPartB();
          await page.locator("[data-testid^='tree-row-body:']").first().click({ button: "right" });
          await expect(page.getByTestId("transparency-menu")).toBeVisible();
          await expect(page.getByTestId("transparency-slider")).toBeFocused();
          for (let i = 0; i < 10; i++) await page.keyboard.press("ArrowRight");
          await expect(page.getByTestId("transparency-slider")).toHaveAttribute("aria-valuenow", "50");
          await restImageDone(page);
          await settle(page);
          await blur();
          await frame(page, page.getByTestId("transparency-slider").locator("../.."), 2);
          await frame(page, page.getByTestId("transparency-quick-50").locator(".."), 2);
          const tree = await boxOf(page.getByTestId("browser-tree"));
          const sub = await boxOf(page.getByTestId("transparency-submenu"));
          const view = await viewBox(page);
          save("koerper-durchsichtig", await capture(cdp, padded({ x: 0, y: view.y, width: Math.max(760, sub.x + sub.width + 20), height: Math.max(tree.height, view.height) }, 4)));
        });

        // Chapter 10.2: the menus of the selection type and the selection filter side by side.
        await figures.run("auswahl-menues", async () => {
          await openPartB();
          const pieces: Piece[] = [];
          await page.getByTestId("nav-select-choose").click();
          await expect(page.getByTestId("nav-select-menu")).toBeVisible();
          await settle(page);
          await frame(page, page.getByTestId("nav-select-menu").locator("[aria-checked='true']"), 1);
          pieces.push({ image: await aroundAll(cdp, [page.getByTestId("nav-select-menu"), page.getByTestId("nav-select-mode"), page.getByTestId("nav-select-choose")], 10) });
          await page.keyboard.press("Escape");
          await clearMarks(page);
          await page.getByTestId("nav-filter").click();
          await expect(page.getByTestId("nav-filter-menu")).toBeVisible();
          await settle(page);
          await frame(page, page.getByTestId("nav-filter-reset"), 1);
          pieces.push({ image: await aroundAll(cdp, [page.getByTestId("nav-filter-menu"), page.getByTestId("nav-filter")], 10) });
          await page.keyboard.press("Escape");
          await clearMarks(page);
          save("auswahl-menues", await composeGrid(page, cdp, pieces, { columns: 2, gap: 12 }));
        });

        // Chapter 10.2: the selection types in the middle of a drag: window left to right, window right to left, freehand, paint.
        await figures.run("auswahl-arten", async () => {
          await openPartB();
          const boss = await screenBox(page, [18, 8, 10], [42, 32, 25]);
          const centre = { x: boss.x + boss.width / 2, y: boss.y + boss.height / 2 };
          const near = (dx: number, dy: number): Point => ({ x: centre.x + dx, y: centre.y + dy });
          const shot = async (): Promise<Buffer> => {
            await expect(page.getByTestId("select-shape")).toBeVisible();
            await expect(page.getByTestId("select-tag")).toBeVisible();
            await settle(page);
            // The label of the drag is wider than the picture and follows the pointer: the picture holds it completely.
            const v = await viewBox(page);
            const tag = await boxOf(page.getByTestId("select-tag"));
            const wanted = padded(union([{ x: centre.x - 300, y: centre.y - 170, width: 600, height: 340 }, { ...tag, width: tag.width + 130 }]), 6);
            const x = Math.max(v.x, wanted.x);
            const y = Math.max(v.y, wanted.y);
            return capture(cdp, { x, y, width: Math.min(wanted.width, v.x + v.width - x), height: Math.min(wanted.height, v.y + v.height - y) });
          };
          const pieces: Piece[] = [];
          // window, left to right
          await holdDrag(page, near(-130, -100), [near(130, 100)]);
          await expect(page.getByTestId("select-shape")).toHaveAttribute("data-look", "enclose");
          pieces.push({ image: await shot() });
          await endDrag(page);
          // window, right to left: over a corner of the plate's top face only, so the label stays short
          const corner = await worldPoint(page, [51, 29, 10]);
          const right = { x: corner.x + 26, y: corner.y + 16 };
          const left = { x: corner.x - 26, y: corner.y - 16 };
          await holdDrag(page, right, [left]);
          await expect(page.getByTestId("select-shape")).toHaveAttribute("data-look", "touch");
          pieces.push({ image: await shot() });
          await endDrag(page);
          // freehand: a loop around the boss
          await page.getByTestId("nav-select-mode").click();
          await expect(page.getByTestId("nav-select-mode")).toHaveAttribute("data-tool", "freehand");
          await holdDrag(page, near(-110, -60), [near(0, -110), near(120, -50), near(110, 70), near(0, 105), near(-120, 60)], 6);
          pieces.push({ image: await shot() });
          await endDrag(page);
          // paint: a stroke across the boss
          await page.getByTestId("nav-select-mode").click();
          await expect(page.getByTestId("nav-select-mode")).toHaveAttribute("data-tool", "paint");
          const s1 = await worldPoint(page, [46, 24, 10]);
          const s2 = await worldPoint(page, [57, 35, 10]);
          await holdDrag(page, s1, [{ x: (s1.x + s2.x) / 2, y: (s1.y + s2.y) / 2 + 6 }, s2], 6);
          pieces.push({ image: await shot() });
          await endDrag(page);
          save("auswahl-arten", await composeGrid(page, cdp, pieces, { columns: 2, gap: 12, fit: true }));
        });

        // Chapter 10.4: a sketch region lights up under the pointer (the sketch of the boss is shown).
        await figures.run("auswahl-bereich", async () => {
          await open("", { doc: partA2, rest: true });
          await expect(page.locator("[data-testid^='tree-eye-sketch:']").nth(1)).toHaveAttribute("data-shown", "true");
          const top = await discBox(page, 10);
          const centre = { x: top.x + top.width / 2, y: top.y + top.height / 2 };
          await pointerTo(page, centre);
          await expect
            .poll(() => page.evaluate(() => (window as unknown as { __halfcube: { viewport: { getHover(): { kind: string } | null } } }).__halfcube.viewport.getHover()?.kind ?? "nothing"), { timeout: 15_000 })
            .toBe("profile");
          await restImageDone(page);
          await frame(page, top, 6);
          save("auswahl-bereich", await viewCrop(page, cdp, centre, 520, 360));
        });

        // Chapter 10.6: "Select through" on, the pointer over several hits: the label "Hit 2 of 3 · hidden" with its arrows.
        await figures.run("auswahl-treffer", async () => {
          await open("", { doc: partA2, rest: true });
          await page.getByTestId("nav-through").click();
          await expect(page.getByTestId("nav-through")).toHaveAttribute("aria-pressed", "true");
          const top = await discBox(page, 10);
          const centre = { x: top.x + top.width / 2, y: top.y + top.height / 2 };
          await pointerTo(page, centre);
          await expect(page.getByTestId("select-hit")).toBeVisible({ timeout: 15_000 });
          await page.keyboard.down("Alt");
          await page.mouse.wheel(0, 100);
          await page.keyboard.up("Alt");
          await expect(page.getByTestId("select-hit-title")).toContainText("2");
          await settle(page);
          await frame(page, page.getByTestId("select-hit"), 3);
          const hitBox = await boxOf(page.getByTestId("select-hit"));
          const wanted = padded(union([{ x: centre.x - 260, y: centre.y - 180, width: 520, height: 360 }, hitBox]), 8);
          const v = await viewBox(page);
          save("auswahl-treffer", await capture(cdp, { x: Math.max(v.x, wanted.x), y: Math.max(v.y, wanted.y), width: Math.min(wanted.width, v.width), height: Math.min(wanted.height, v.height) }));
        });

        // Chapter 11.1: an analysis in the browser with its properties (the zebra, selected).
        await figures.run("analyse-eigenschaften", async () => {
          await openPartB();
          await addAnalysis("zebra");
          await expect(page.getByTestId("analysis-properties")).toBeVisible();
          await expect.poll(async () => (await analysisInfo(page)).surfaces, { timeout: 30_000 }).toBe(1);
          // The component is closed, so the row of the analysis stays above the properties instead of being pushed out of the column.
          await page.getByTestId("tree-row-component:root").locator("button").first().click();
          await expect(page.getByTestId("tree-row-origin")).toHaveCount(0);
          await restImageDone(page);
          await blur();
          await pointerAway(page);
          const row = page.locator("[data-testid^='tree-row-analysis:']").first();
          await expect(row).toBeVisible();
          const rowBox = await boxOf(row);
          await badge(page, { x: rowBox.x + rowBox.width - 75, y: rowBox.y + rowBox.height / 2 }, 1, "c");
          await badge(page, page.getByTestId("analysis-properties-name"), 2, "l");
          save("analyse-eigenschaften", await capture(cdp, padded(await boxOf(page.getByTestId("browser-tree")), 14)));
        });

        // Chapter 11.2: the zebra on the body (target: the component, horizontal, 14 degrees, environment, fine).
        await figures.run("analyse-zebra", async () => {
          await openPartB();
          await addAnalysis("zebra");
          await expect.poll(async () => (await analysisInfo(page)).surfaces, { timeout: 30_000 }).toBe(1);
          await restImageDone(page);
          await pointerAway(page);
          const bar = await boxOf(page.getByTestId("navbar"));
          const c = await partCentre();
          save("analyse-zebra", await viewCrop(page, cdp, { x: c.x, y: Math.min(c.y, bar.y - 8 - 215) }, 700, 430));
        });

        // Chapter 11.3: the curvature map (mean, automatic range, fine, edges on) with its colour bar at the bottom left.
        await figures.run("analyse-kruemmungskarte", async () => {
          await openPartB();
          await addAnalysis("curvatureMap");
          await page.getByTestId("analysis-kind-mean").click();
          await expect.poll(async () => (await analysisInfo(page)).surfaces, { timeout: 30_000 }).toBe(1);
          await expect(page.getByTestId("analysis-legend")).toBeVisible();
          await restImageDone(page);
          await blur();
          await pointerAway(page);
          const legend = page.getByTestId("analysis-legend");
          await frame(page, legend, 3);
          const v = await viewBox(page);
          const centre = await partCentre();
          const nav = await boxOf(page.getByTestId("axis-navigator"));
          const crop = padded(union([{ x: centre.x - 350, y: centre.y - 230, width: 700, height: 460 }, await boxOf(legend)]), 8);
          const x = Math.max(v.x, crop.x);
          save("analyse-kruemmungskarte", await capture(cdp, { x, y: Math.max(v.y, crop.y), width: Math.min(crop.width, nav.x - 8 - x), height: Math.min(crop.height, v.height) }));
        });

        // Chapter 11.4: the curvature comb on the circle of the boss (100 teeth, length x20, envelope, outside), seen from above.
        await figures.run("analyse-kamm", async () => {
          await open("", { doc: partA2, rest: true });
          await addAnalysis("curvatureComb");
          await expect.poll(async () => (await analysisInfo(page)).combSegments, { timeout: 30_000 }).toBeGreaterThan(100);
          await standardView(page, "top");
          const boss = await worldPoint(page, [30, 20, 10]);
          await page.mouse.move(boss.x, boss.y, { steps: 3 });
          for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -100);
          await restImageDone(page);
          await blur();
          await pointerAway(page);
          const at = await worldPoint(page, [30, 20, 10]);
          save("analyse-kamm", await viewCrop(page, cdp, at, 520, 380));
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
