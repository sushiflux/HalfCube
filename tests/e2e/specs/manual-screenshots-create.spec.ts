// Captures the figures of the chapter "Körper: Erstellen" of the user manual (docs/handbuch/de and docs/handbuch/en, folder "bilder"): the menu of the
// group "Create" and the "Construct" menu, the dialog of each body function, the sketch projection and the card "Break link", plus the extrude dialog
// of chapter 7. Runs only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder):
//   HALFCUBE_MANUAL_SHOTS=1 npm run test:e2e -- manual-screenshots-create
// The program is the suite's Electron program (inactive window on the secondary monitor); the figures are captured through the DevTools protocol at
// 1280 x 800 CSS pixels and scale 2, theme "Präzision", light, the program in the language of the manual, made-up demo parts only (part A: a plate of
// 60 x 40 x 10 mm with a circle of 24 mm on its top face). Each figure shows only the part of the window the text explains.
import type { Locator } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { cameraSettled, clickAt, clientNow } from "../support/faces.ts";
import { badge, capture, documentText, figureRunner, languages, manualDisabled, openMain, padded, pointerAway, restImageDone, saver, settle, sketchAt, union, type Rect } from "../support/manual-shots.ts";
import { buildPartA, drawBoss, openSketchOnTop } from "../support/manual-parts.ts";
import {
  acrossPoints,
  along,
  boxEdge,
  buildScene,
  circlePoints,
  clickThe,
  curveOf,
  cylinderRim,
  edgeOf,
  frameFree,
  readyToConfirm,
  rimOf,
  startSystem,
  startTool,
} from "../support/construction-more.ts";
import { clickWorld, frameRow, lookAt, mm, must, pickAt, shown, snapshot, type V3 } from "../support/block4.ts";

const boxOf = async (target: Locator): Promise<Rect> => (await target.boundingBox())!;

test.describe("manual figures: bodies, create", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(900_000);

  for (const lang of languages) {
    test(`figures of the chapter Create (${lang})`, async ({ app }) => {
      const { page } = app;
      const save = saver(lang);
      const runner = figureRunner();
      // HALFCUBE_FIG=name1,name2 draws only those figures (the demo parts are always built).
      const only = process.env.HALFCUBE_FIG?.split(",");
      const figures = { ...runner, run: (name: string, work: () => Promise<void>) => (only && !name.startsWith("the demo") && !only.includes(name) ? Promise.resolve() : runner.run(name, work)) };
      const cdp = await page.context().newCDPSession(page);
      await page.emulateMedia({ reducedMotion: "reduce" });
      // The window is made tall after it opened, so no dialog scrolls and every row of it is in the picture (the pictures cut the dialog out).
      const TALL = 1300;
      const tall = () => cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: TALL, deviceScaleFactor: 2, mobile: false });
      const open = async (search = "", options: Parameters<typeof openMain>[4] = {}) => {
        await openMain(app, cdp, lang, search, options);
        await tall();
      };
      /** A picture of a rectangle grown by pad, cut only at the left and top edge of the page (the menus are taller than the usual window). */
      const grab = async (rects: Rect[], pad: number) => {
        const r = union(rects);
        const x = Math.max(0, r.x - pad);
        const y = Math.max(0, r.y - pad);
        return capture(cdp, { x, y, width: Math.min(1280 - x, r.x - x + r.width + pad), height: r.y - y + r.height + pad });
      };
      const ready = async () => {
        await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
        await expect.poll(() => page.evaluate(() => Boolean((window as unknown as { __halfcube?: { viewport?: unknown } }).__halfcube?.viewport)), { timeout: 30_000 }).toBe(true);
      };
      const blur = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      let partA = "";
      let partA2 = "";
      /** Part A with an open line on the top face (what a rib stands on). */
      let partA3 = "";
      /** Part A (optionally with the finished circle sketch) in the window, the rest image done. */
      const withPart = async (text: string) => {
        await open("", { doc: text, rest: true });
        await ready();
        await cameraSettled(page);
      };
      /** The dialog of a function: the pointer away, the focus out of the fields, the rest image of the view done; the picture is the dialog. */
      const dialogShot = async (name: string, id: string, pad = 6) => {
        await expect(page.getByTestId(`${id}-dialog`)).toBeVisible({ timeout: 15_000 });
        await restImageDone(page);
        await blur();
        await pointerAway(page);
        await settle(page);
        save(name, await grab([await boxOf(page.getByTestId(`${id}-dialog`))], pad));
      };
      const disc = () => clientNow(page, [30, 20, 10]);
      const pickProfile = async () => {
        await cameraSettled(page);
        const at = await disc();
        await expect.poll(async () => (await pickAt(page, at))?.kind).toBe("profile");
        await clickAt(page, at);
      };
      /** A click on the rim of the circle of the sketch (the sketch curve the dialogs ask for); the field then names it. */
      const withRim = async (field: string) => {
        await cameraSettled(page);
        await clickAt(page, await clientNow(page, [42, 20, 10]));
        await expect(page.getByTestId(field)).not.toContainText(/(Keine|No) /);
      };
      /** A click on the top face of the plate beside the circle. */
      const clickTop = async () => {
        await cameraSettled(page);
        const at = await clientNow(page, [52, 30, 10]);
        await expect.poll(async () => (await pickAt(page, at))?.kind).toBe("face");
        await clickAt(page, at);
      };
      const menuEntry = async (group: string, tool: string) => {
        await page.getByTestId(`toolgroup-${group}-menu`).click();
        await page.getByTestId(`toolmenu-${tool}`).click();
      };
      const bodyOfPartA = async () => (await snapshot(page)).components.flatMap((c) => c.bodies)[0]!.id;
      /** Opens the dialog of a step that was made by a command: the double click on its step in the timeline. */
      const editStep = async (feature: string, id: string) => {
        await page.getByTestId(`timeline-step-${feature}`).dblclick();
        await expect(page.getByTestId(`${id}-dialog`)).toBeVisible({ timeout: 15_000 });
      };

      try {
        await figures.run("the demo parts", async () => {
          await open();
          await ready();
          await buildPartA(page);
          partA = await documentText(page);
          await openSketchOnTop(page);
          await drawBoss(page, 24);
          await page.getByTestId("finish-sketch").click();
          await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
          partA2 = await documentText(page);
        });
        await figures.run("the demo part with a line", async () => {
          await withPart(partA);
          await openSketchOnTop(page);
          const ok = await page.evaluate(async () => (await (window as unknown as { __halfcube: { editor: { addLine(a: unknown, b: unknown): Promise<{ ok: boolean }> } } }).__halfcube.editor.addLine({ x: 5, y: 35 }, { x: 55, y: 35 })).ok);
          expect(ok).toBe(true);
          await page.getByTestId("finish-sketch").click();
          await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
          partA3 = await documentText(page);
        });
        if (partA === "" || partA2 === "") throw new Error("the demo parts could not be built");

        // Chapter 7.1 (renewed): the dialog "Extrude" on the circle of the top face, with its five marks.
        await figures.run("koerper-dialog", async () => {
          await withPart(partA2);
          await page.keyboard.press("e");
          await expect(page.getByTestId("pick-profile-hint")).toBeVisible({ timeout: 15_000 });
          await pickProfile();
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
          await badge(page, page.getByTestId("extrude-join"), 4, "t");
          await badge(page, page.getByTestId("extrude-ok"), 5, "t");
          const box = await boxOf(page.getByTestId("extrude-panel"));
          save("koerper-dialog", await capture(cdp, padded(union([box, await boxOf(dialog)]), 14)));
        });

        // 9.0: the menu of the group "Create" (the key functions stand as buttons, every other one in this menu).
        await figures.run("erstellen-menue", async () => {
          await withPart(partA);
          await page.getByTestId("toolgroup-create-menu").click();
          const list = page.getByTestId("toolgroup-create-list");
          await expect(list).toBeVisible();
          await pointerAway(page);
          await settle(page);
          const listBox = await boxOf(list);
          const button = await boxOf(page.getByTestId("toolgroup-create-menu"));
          save("erstellen-menue", await grab([{ x: listBox.x, y: button.y + 5, width: listBox.width, height: listBox.y + listBox.height - button.y - 5 }], 8));
        });

        // The row "Result": the four choices and the body the result joins to.
        await figures.run("dialog-ergebnis", async () => {
          await withPart(partA2);
          // A second body, so the result "Join" asks which body it joins to.
          await must(page, "box.create", { plane: "xy", width: mm(20), depth: mm(20), height: mm(10), centerX: 90, centerY: 20 });
          await expect.poll(async () => (await shown(page)).length).toBe(2);
          await page.keyboard.press("e");
          await expect(page.getByTestId("pick-profile-hint")).toBeVisible({ timeout: 15_000 });
          await pickProfile();
          await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
          await page.getByTestId("extrude-distance").fill("15");
          await page.getByTestId("extrude-join").click();
          await expect(page.locator("[data-testid^='extrude-target-']").first()).toBeVisible();
          await restImageDone(page);
          await blur();
          await pointerAway(page);
          const dialog = await boxOf(page.getByTestId("extrude-dialog"));
          const first = await boxOf(page.getByTestId("extrude-new-body"));
          const last = await boxOf(page.locator("[data-testid^='extrude-target-']").last());
          // From the label above the four choices down to the last body offered.
          const top = first.y - 30;
          save("dialog-ergebnis", await capture(cdp, padded({ x: dialog.x, y: top, width: dialog.width, height: last.y + last.height - top }, 8)));
        });

        // Extrude with "Two sides" and taper.
        await figures.run("dialog-extrudieren-zwei-seiten", async () => {
          await withPart(partA2);
          await page.keyboard.press("e");
          await expect(page.getByTestId("pick-profile-hint")).toBeVisible({ timeout: 15_000 });
          await pickProfile();
          await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
          await page.getByTestId("extrude-two-sides").click();
          await page.getByTestId("extrude-distance").fill("15");
          await page.getByTestId("extrude-distance2").fill("8");
          await page.getByTestId("extrude-taper").fill("5");
          await page.getByTestId("extrude-taper2").fill("3");
          await page.getByTestId("extrude-join").click();
          // The largest taper of each side is asked from the engine one after the other: the figure shows the answers.
          await expect(page.getByTestId("extrude-dialog")).not.toContainText(lang === "de" ? "Maximum wird berechnet" : "Computing the maximum", { timeout: 120_000 });
          await dialogShot("dialog-extrudieren-zwei-seiten", "extrude");
        });

        // Revolve: the circle of the top face around an edge of the top face.
        await figures.run("dialog-drehen", async () => {
          await withPart(partA2);
          await page.getByTestId("tool-revolve").click();
          await expect(page.getByTestId("revolve-dialog")).toBeVisible({ timeout: 15_000 });
          // The part moves right of the dialog, so the axis at the corner of the plate is not under it.
          await frameRow(page, [0, 0, 0], [60, 0, 0]);
          await pickProfile();
          // The axis must lie in the plane of the circle: the front edge of the top face does.
          const edgeAt = await clientNow(page, [30, 0, 10]);
          await expect.poll(async () => (await pickAt(page, edgeAt))?.kind).toBe("edge");
          await clickAt(page, edgeAt);
          await expect(page.getByTestId("revolve-axis")).not.toContainText(/(Keine|No) /);
          await dialogShot("dialog-drehen", "revolve");
        });

        // Hole: the place is the circle of the sketch.
        await figures.run("dialog-bohrung", async () => {
          await withPart(partA2);
          await page.getByTestId("tool-hole").click();
          await expect(page.getByTestId("hole-dialog")).toBeVisible({ timeout: 15_000 });
          await cameraSettled(page);
          await withRim("hole-points");
          await dialogShot("dialog-bohrung", "hole");
        });

        // Hole for a thread (section 9.18): size M12, the check mark "for a thread" and a fine pitch; the diameter follows the core hole of that pitch.
        await figures.run("dialog-bohrung-gewinde", async () => {
          await withPart(partA2);
          await page.getByTestId("tool-hole").click();
          await expect(page.getByTestId("hole-dialog")).toBeVisible({ timeout: 15_000 });
          await cameraSettled(page);
          await withRim("hole-points");
          await page.getByTestId("hole-size").fill("M12");
          await page.getByTestId("hole-threaded").click();
          await page.getByTestId("hole-pitch").click();
          await page.getByTestId("hole-pitch-1.25").click();
          await expect(page.getByTestId("hole-diameter")).toHaveValue(lang === "de" ? "10,75" : "10.75");
          await dialogShot("dialog-bohrung-gewinde", "hole");
        });

        await figures.run("dialog-entlang-pfad", async () => {
          await withPart(partA2);
          await menuEntry("create", "sweep");
          await expect(page.getByTestId("sweep-dialog")).toBeVisible({ timeout: 15_000 });
          await pickProfile();
          await dialogShot("dialog-entlang-pfad", "sweep");
        });

        await figures.run("dialog-erhebung", async () => {
          await withPart(partA2);
          await menuEntry("create", "loft");
          await expect(page.getByTestId("loft-dialog")).toBeVisible({ timeout: 15_000 });
          await pickProfile();
          await dialogShot("dialog-erhebung", "loft");
        });

        await figures.run("dialog-quader", async () => {
          await withPart(partA);
          await menuEntry("create", "box");
          await expect(page.getByTestId("box-dialog")).toBeVisible({ timeout: 15_000 });
          await clickTop();
          await expect(page.getByTestId("box-plane")).not.toContainText(/(Keine|No) /);
          await dialogShot("dialog-quader", "box");
        });

        await figures.run("dialog-spirale", async () => {
          await withPart(partA);
          await menuEntry("create", "coil");
          await expect(page.getByTestId("coil-dialog")).toBeVisible({ timeout: 15_000 });
          await dialogShot("dialog-spirale", "coil");
        });

        await figures.run("dialog-leitung", async () => {
          await withPart(partA2);
          await menuEntry("create", "pipe");
          await expect(page.getByTestId("pipe-dialog")).toBeVisible({ timeout: 15_000 });
          await withRim("pipe-path");
          await page.getByTestId("pipe-hollow").click();
          await expect(page.getByTestId("pipe-wall")).toBeVisible();
          await dialogShot("dialog-leitung", "pipe");
        });

        await figures.run("dialog-muster", async () => {
          await withPart(partA);
          const body = await bodyOfPartA();
          const made = await must(page, "pattern.create", { objects: [body], layout: "rectangular", direction1: { kind: "originAxis", axis: "x" }, count1: 3, spacing1: mm(80) });
          await editStep(made.feature as string, "pattern");
          await dialogShot("dialog-muster", "pattern");
        });

        await figures.run("dialog-spiegeln", async () => {
          await withPart(partA);
          const body = await bodyOfPartA();
          const made = await must(page, "mirror.create", { objects: [body], plane: { kind: "originPlane", plane: "yz" }, operation: "newBody" });
          await editStep(made.feature as string, "mirror");
          await dialogShot("dialog-spiegeln", "mirror");
        });

        await figures.run("dialog-rippe", async () => {
          await withPart(partA3);
          await menuEntry("create", "rib");
          await expect(page.getByTestId("rib-dialog")).toBeVisible({ timeout: 15_000 });
          await frameRow(page, [0, 0, 0], [60, 0, 0]);
          await cameraSettled(page);
          await clickThe(page, { kind: "sketch" }, along([5, 35, 10], [55, 35, 10]));
          await expect(page.getByTestId("rib-curves")).not.toContainText(/(Keine|No) /);
          await dialogShot("dialog-rippe", "rib");
        });

        await figures.run("dialog-praegen", async () => {
          await withPart(partA2);
          await menuEntry("create", "emboss");
          await expect(page.getByTestId("emboss-dialog")).toBeVisible({ timeout: 15_000 });
          await frameRow(page, [0, 0, 0], [60, 0, 0]);
          await pickProfile();
          const side = await clientNow(page, [30, 0, 5]);
          await expect.poll(async () => (await pickAt(page, side))?.kind).toBe("face");
          await clickAt(page, side);
          await expect(page.getByTestId("emboss-faces")).not.toContainText(/(Keine|No) /);
          await dialogShot("dialog-praegen", "emboss");
        });

        await figures.run("dialog-gewinde", async () => {
          await open();
          await ready();
          await must(page, "cylinder.create", { plane: "xy", diameter: mm(10), height: mm(20) });
          await expect.poll(async () => (await shown(page)).length).toBe(1);
          await lookAt(page, [0, 0, 10], 60);
          await menuEntry("create", "thread");
          await expect(page.getByTestId("thread-dialog")).toBeVisible({ timeout: 15_000 });
          await clickWorld(page, [2.2, -4.5, 10] as V3, "face");
          await expect(page.getByTestId("thread-pitch")).not.toHaveText("–");
          await dialogShot("dialog-gewinde", "thread");
          // The same dialog with a fine pitch of M10: the standard row and the designation follow the choice (section 9.28).
          await page.getByTestId("thread-pitch").click();
          await page.getByTestId("thread-pitch-1.25").click();
          await expect(page.getByTestId("thread-designation")).toHaveText(`M10 × ${lang === "de" ? "1,25" : "1.25"}`);
          await dialogShot("dialog-gewinde-fein", "thread");
        });

        await figures.run("dialog-verdicken", async () => {
          await withPart(partA);
          await menuEntry("create", "thicken");
          await expect(page.getByTestId("thicken-dialog")).toBeVisible({ timeout: 15_000 });
          await cameraSettled(page);
          const top = await clientNow(page, [45, 30, 10]);
          await expect.poll(async () => (await pickAt(page, top))?.kind).toBe("face");
          await clickAt(page, top);
          await dialogShot("dialog-verdicken", "thicken");
        });

        await figures.run("konstruktion-menue", async () => {
          await withPart(partA);
          await page.getByTestId("toolgroup-construct-menu").click();
          const list = page.getByTestId("toolgroup-construct-list");
          await expect(list).toBeVisible();
          await pointerAway(page);
          await settle(page);
          const listBox = await boxOf(list);
          // The picture starts above the button of the group (Offset plane), so it shows what stands in the group itself next to the menu. It reaches
          // to the right edge of the last group of the row, so no button of the groups beside is cut at the picture's edge.
          const offsetButton = await boxOf(page.getByTestId("tool-constructionPlane-offset"));
          const lastButton = await boxOf(page.getByTestId("tool-analysis"));
          const top = offsetButton.y - 6;
          const width = Math.max(listBox.width, lastButton.x + lastButton.width + 8 - listBox.x);
          save("konstruktion-menue", await grab([{ x: listBox.x, y: top, width, height: listBox.y + listBox.height - top }], 8));
        });

        await figures.run("dialog-ebene-versetzt", async () => {
          await withPart(partA);
          const made = await must(page, "constructionPlane.create", { kind: "offset", plane: { kind: "originPlane", plane: "xy" }, distance: mm(25) });
          await editStep(made.feature as string, "construction");
          await dialogShot("dialog-ebene-versetzt", "construction");
        });

        // The sketch on the top face with the projection of the whole body.
        const projectWholeBody = async () => {
          await openSketchOnTop(page);
          await page.getByTestId("toolgroup-create-menu").click();
          await page.getByTestId("toolmenu-project").click();
          await page.getByTestId("tool-option-wholeBody").click();
          await expect(page.getByTestId("tool-option-wholeBody")).toBeChecked();
          const at = await clientNow(page, [30, 20, 10]);
          // The hover first (the tool marks the body under the pointer), then the click.
          await page.mouse.move(at.x, at.y, { steps: 6 });
          await page.mouse.down();
          await page.mouse.up();
        };
        /** The part of the window with the sketch and the cards at its left edge, without the palette on the right and the navigation bar at the bottom. */
        const sketchArea = async (): Promise<Rect> => {
          // The usual window height; the plate is zoomed out around its middle so all of it lies left of the palette.
          await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 2, mobile: false });
          await settle(page);
          const middle = await sketchAt(page, 30, 20);
          await page.mouse.move(middle.x, middle.y, { steps: 3 });
          for (let i = 0; i < 3; i++) await page.mouse.wheel(0, 100);
          let last = "";
          let still = 0;
          await expect
            .poll(
              async () => {
                const now = JSON.stringify([await sketchAt(page, 0, 0), await sketchAt(page, 60, 40)]);
                still = now === last ? still + 1 : 0;
                last = now;
                return still;
              },
              { message: "the sketch view kept zooming", intervals: [120], timeout: 15_000 },
            )
            .toBeGreaterThanOrEqual(3);
          await pointerAway(page);
          await settle(page);
          const view = await boxOf(page.getByTestId("viewport-host"));
          const palette = await boxOf(page.getByTestId("sketch-palette"));
          const nav = await boxOf(page.getByTestId("navbar"));
          return { x: view.x, y: view.y, width: palette.x - view.x - 8, height: nav.y - view.y - 6 };
        };
        await figures.run("skizze-projizieren", async () => {
          await withPart(partA);
          await projectWholeBody();
          await expect.poll(() => page.evaluate(() => (window as unknown as { __halfcube: { editor?: { getView(): { projected?: { lines: unknown[] } } } } }).__halfcube.editor?.getView().projected?.lines.length ?? 0)).toBeGreaterThan(0);
          await pointerAway(page);
          await restImageDone(page);
          await settle(page);
          save("skizze-projizieren", await capture(cdp, await sketchArea()));
        });

        await figures.run("skizze-verknuepfung-loesen", async () => {
          await withPart(partA);
          await projectWholeBody();
          await expect.poll(() => page.evaluate(() => (window as unknown as { __halfcube: { editor?: { getView(): { projected?: { lines: unknown[] } } } } }).__halfcube.editor?.getView().projected?.lines.length ?? 0)).toBeGreaterThan(0);
          // Esc leaves the projection tool; the select tool picks a projected edge, and the card "Break link" appears.
          await page.keyboard.press("Escape");
          const edge = await clientNow(page, [30, 40, 10]);
          await clickAt(page, edge);
          await expect(page.getByTestId("sketch-unlink")).toBeVisible();
          await pointerAway(page);
          await restImageDone(page);
          await settle(page);
          save("skizze-verknuepfung-loesen", await capture(cdp, await sketchArea()));
        });
        // Chapter 9.30: the crossing field, the coordinate system dialog and the warning card, on the scene of the construction specs.
        const constructionScene = async () => {
          await open();
          await ready();
          const scene = await buildScene(page);
          await page.mouse.move(2, 2);
          await settle(page);
          return scene;
        };
        await figures.run("dialog-punkt-zwei-kurven", async () => {
          const scene = await constructionScene();
          await startTool(page, "twoCurves");
          await frameFree(page);
          await clickThe(page, curveOf(scene, scene.circle), circlePoints());
          await clickThe(page, curveOf(scene, scene.across), acrossPoints());
          await readyToConfirm(page);
          const dialog = await boxOf(page.getByTestId("construction-dialog"));
          await restImageDone(page);
          await blur();
          await pointerAway(page);
          await settle(page);
          save("dialog-punkt-zwei-kurven", await grab([dialog], 6));
        });
        await figures.run("dialog-koordinatensystem", async () => {
          const scene = await constructionScene();
          await startSystem(page);
          await frameFree(page);
          await clickThe(page, rimOf(scene), cylinderRim());
          await clickThe(page, edgeOf(scene, "top-front"), boxEdge.topFront());
          await clickThe(page, edgeOf(scene, "top-left"), boxEdge.topLeft());
          await expect(page.getByTestId("coordinate-system-ok")).toBeEnabled({ timeout: 30_000 });
          await dialogShot("dialog-koordinatensystem", "coordinate-system");
        });
        // The 3D curve: a box with a cylinder standing half in it; the curve where the cylinder's side meets the box's top.
        const curveScene = async () => {
          await open();
          await ready();
          const b = await must(page, "box.create", { plane: "xy", width: mm(40), depth: mm(40), height: mm(20), centerX: 0, centerY: 40 });
          const c = await must(page, "cylinder.create", { plane: "xy", diameter: mm(20), height: mm(30), centerX: 20, centerY: 40 });
          await expect.poll(async () => (await shown(page)).filter((x) => !x.preview).length).toBe(2);
          await page.mouse.move(2, 2);
          await settle(page);
          return { box: b.body as string, cylinder: c.body as string };
        };
        const CURVE_POINTS: V3[] = [
          [-20, 20, 0],
          [20, 60, 20],
          [30, 30, 30],
        ];
        const sideOfCylinder: V3[] = [-60, -40, -20, -80].map((a) => [20 + 10 * Math.cos((a * Math.PI) / 180), 40 + 10 * Math.sin((a * Math.PI) / 180), 26] as V3);
        const topOfBox: V3[] = [
          [-10, 30, 20],
          [-12, 50, 20],
          [0, 25, 20],
        ];
        await figures.run("dialog-3d-kurve", async () => {
          const scene = await curveScene();
          await menuEntry("construct", "curve3d");
          await frameFree(page, CURVE_POINTS);
          await clickThe(page, { kind: "face", body: scene.cylinder }, sideOfCylinder);
          await clickThe(page, { kind: "face", body: scene.box }, topOfBox);
          await expect(page.getByTestId("curve3d-ok")).toBeEnabled({ timeout: 30_000 });
          await dialogShot("dialog-3d-kurve", "curve3d");
        });
        await figures.run("ansicht-3d-kurve", async () => {
          const scene = await curveScene();
          // The curve is made in the dialog as the user does, then selected in the view: the start dot and the arrow show only then.
          await menuEntry("construct", "curve3d");
          await frameFree(page, CURVE_POINTS);
          await clickThe(page, { kind: "face", body: scene.cylinder }, sideOfCylinder);
          await clickThe(page, { kind: "face", body: scene.box }, topOfBox);
          await expect(page.getByTestId("curve3d-ok")).toBeEnabled({ timeout: 30_000 });
          await page.getByTestId("curve3d-ok").click();
          await expect(page.getByTestId("curve3d-dialog")).toHaveCount(0);
          const id = (await snapshot(page)).timeline.at(-1)!.id as string;
          await clickThe(page, { kind: "construction", step: id }, [-80, -60, -100, -120].map((a) => [20 + 10 * Math.cos((a * Math.PI) / 180), 40 + 10 * Math.sin((a * Math.PI) / 180), 20] as V3));
          // The camera close on the curve: the top of the box around it and the cylinder it runs along; its far end runs behind the cylinder.
          const near: V3[] = [
            [-2, 24, 20],
            [-2, 56, 20],
            [30, 40, 30],
            [30, 40, 18],
          ];
          await frameFree(page, near);
          await restImageDone(page);
          await pointerAway(page);
          await settle(page);
          const corners = await Promise.all(near.map((p) => clientNow(page, p)));
          const xs = corners.map((p) => p.x);
          const ys = corners.map((p) => p.y);
          save("ansicht-3d-kurve", await grab([{ x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }], 40));
        });
        await figures.run("dialog-ebene-warnung", async () => {
          const scene = await constructionScene();
          await startTool(page, "normalToCurve");
          await frameFree(page);
          await clickThe(page, edgeOf(scene, "top-front"), boxEdge.topFront());
          await clickThe(page, rimOf(scene), cylinderRim());
          await readyToConfirm(page);
          await expect(page.getByTestId("construction-warning")).toBeVisible();
          const dialog = await boxOf(page.getByTestId("construction-dialog"));
          const card = await boxOf(page.getByTestId("construction-warning"));
          await restImageDone(page);
          await blur();
          await pointerAway(page);
          await settle(page);
          save("dialog-ebene-warnung", await grab([dialog, card], 6));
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
