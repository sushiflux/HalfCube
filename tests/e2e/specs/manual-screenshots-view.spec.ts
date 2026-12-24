// Captures the figures of the window and view chapters of the user manual (docs/handbuch/de and docs/handbuch/en, folder "bilder"): chapter 3
// (the main window, the browser, "What can HalfCube do?", "About"), chapter 8 (the view bar, the axis navigator, the menus, the display
// styles, the origin) and chapter 9 (several views and saved views).
// Runs only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder):
//   HALFCUBE_MANUAL_SHOTS=1 npm run test:e2e -- manual-screenshots-view
// The program is the suite's Electron program (inactive window on the secondary monitor); the figures are captured through the DevTools
// protocol at 1280 x 800 CSS pixels and scale 2, theme "Präzision", light, the program in the language of the manual, made-up demo
// parts only (tests/e2e/support/manual-parts.ts: part B, built through the window once per language and then opened as a stored document).
import type { Locator, Page } from "@playwright/test";
import { de } from "../../../app/src/i18n/de.ts";
import { en } from "../../../app/src/i18n/en.ts";
import { displayEntries } from "../../../app/src/screens/main/nav-menu-model.ts";
import { expect, test } from "../support/fixtures.ts";
import {
  around, aroundAll, badge, capture, clearMarks, composeGrid, documentText, figureRunner, frame, languages, manualDisabled, openMain, padded, pointerAway, restImageDone, saver, settle, standardView,
  union, type Piece, type Place, type Point, type Rect,
} from "../support/manual-shots.ts";
import { buildPartA, buildPartB } from "../support/manual-parts.ts";
import { openTool } from "../support/tools.ts";

const catalogue = { de, en } as const;

const viewBox = async (page: Page) => (await page.getByTestId("viewport-host").boundingBox())!;

/** The text of a message key such as "main.nav.shaded" in the catalogue of the language. */
const message = (lang: "de" | "en", key: string): string => key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], catalogue[lang]) as string;

const boxOf = async (target: Locator): Promise<Rect> => (await target.boundingBox())!;

test.describe("manual figures: window and views", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(900_000);

  for (const lang of languages) {
    test(`figures of the window and view chapters (${lang})`, async ({ app }) => {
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
      /** Part B as a stored document, opened with the rest image finished. */
      let partB = "";
      const openPartB = async (search = "", options: Parameters<typeof openMain>[4] = {}) => {
        await open(search, { doc: partB, rest: true, ...options });
      };
      const blur = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

      try {
        // The part all the figures but the first few share: built once through the window.
        await figures.run("part B", async () => {
          await open();
          await ready();
          await buildPartB(page);
          partB = await documentText(page);
        });
        if (partB === "") throw new Error("part B could not be built");

        // Chapter 3.1: the whole window with the seven numbered areas.
        await figures.run("fenster-ueberblick", async () => {
          await openPartB();
          await pointerAway(page);
          const spots: [string, Place][] = [
            ["titlebar", "c"], ["toolbar", "c"], ["browser-tree", "c"], ["viewport-host", "c"], ["navbar", "l"], ["timeline", "c"], ["status-bar", "c"],
          ];
          const at = async (testId: string, place: Place): Promise<[Rect | Point, Place]> => {
            const box = await boxOf(page.getByTestId(testId));
            const right = testId === "browser-tree" ? box.x + box.width - 60 : testId === "viewport-host" ? box.x + box.width * 0.6 : testId === "timeline" ? box.x + box.width * 0.55 : testId === "status-bar" ? box.x + box.width * 0.42 : testId === "titlebar" ? box.x + box.width * 0.5 : box.x + box.width * 0.66; // the title bar badge sits in its empty middle (the right part holds the search field and the buttons)
            const y = testId === "viewport-host" ? box.y + 110 : testId === "browser-tree" ? box.y + box.height * 0.82 : box.y + box.height / 2;
            return [testId === "navbar" ? box : { x: right, y }, place];
          };
          let n = 1;
          for (const [testId, place] of spots) {
            const [target, where] = await at(testId, place);
            await badge(page, target, n++, where);
          }
          save("fenster-ueberblick", await capture(cdp, { x: 0, y: 0, width: 1280, height: 800 }));
        });

        // Chapter 3.4: the browser with origin (closed), sketches, bodies, a zebra analysis, two saved views and the document settings.
        await figures.run("fenster-browser", async () => {
          await openPartB();
          await openTool(page, "inspect", "analysis");
          await page.getByTestId("analysis-new-zebra").click();
          await expect(page.locator("[data-testid^='tree-row-analysis:']")).toHaveCount(1);
          await standardView(page, "front");
          await page.getByTestId("views-add").click();
          await standardView(page, "right");
          await page.getByTestId("views-add").click();
          await expect(page.getByTestId("views-count")).toHaveText("2");
          await page.evaluate(() => (window as unknown as { __halfcube: { viewport: { goHome(a: boolean): void } } }).__halfcube.viewport.goHome(false));
          // The origin stays closed here (opened, its six rows would push the last entry out of the column; figure ansicht-ursprung shows it open).
          // Nothing stays selected: the properties of the analysis would take the lower half of the browser.
          await page.getByTestId("tree-row-component:root").click();
          await expect(page.getByTestId("analysis-properties")).toHaveCount(0);
          await blur();
          await pointerAway(page);
          await badge(page, page.getByTestId("tree-eye-origin"), 1, "l");
          await badge(page, page.getByTestId("tree-row-origin").locator("button").first(), 2, "l");
          const settings = await boxOf(page.getByTestId("tree-row-settings"));
          await badge(page, { x: settings.x + settings.width - 36, y: settings.y + settings.height / 2 }, 3, "c");
          const tree = await boxOf(page.getByTestId("browser-tree"));
          save("fenster-browser", await capture(cdp, padded(tree, 14)));
        });

        // Chapter 3.6: "What can HalfCube do?", the area "Sketch", the search field empty.
        await figures.run("fenster-funktionen", async () => {
          await open("features=sketch");
          await expect(page.getByTestId("features-dialog")).toBeVisible({ timeout: 30_000 });
          await expect(page.getByTestId("features-area-title")).toBeVisible();
          await settle(page);
          await pointerAway(page);
          await frame(page, page.getByTestId("features-search").locator(".."), 2);
          save("fenster-funktionen", await around(cdp, page.getByTestId("features-dialog"), 14));
        });

        // Chapter 3.7: "About HalfCube", tab Info, the update card says "up to date".
        await figures.run("fenster-ueber", async () => {
          await open("updates-demo=uptodate&about=info");
          await expect(page.getByTestId("about-features-link")).toBeVisible({ timeout: 30_000 });
          await expect(page.getByTestId("update-slot")).toHaveAttribute("data-slot", "uptodate", { timeout: 30_000 });
          await settle(page);
          await blur();
          await pointerAway(page);
          await frame(page, page.getByTestId("about-features-link"));
          await frame(page, page.getByTestId("about-copy-version"), 1);
          save("fenster-ueber", await around(cdp, page.getByRole("dialog").first(), 14));
        });

        // Chapter 8.3: the view bar with a number on every button.
        await figures.run("ansicht-leiste", async () => {
          await openPartB();
          await blur();
          await pointerAway(page);
          const ids = ["nav-orbit", "nav-pan", "nav-zoom", "nav-fit", "nav-fit-selection", "nav-display", "nav-grid", "nav-explode", "nav-select-mode", "nav-filter", "nav-through", "nav-views"];
          let n = 1;
          for (const id of ids) await badge(page, page.getByTestId(id), n++, "t");
          const bar = await boxOf(page.getByTestId("navbar"));
          save("ansicht-leiste", await capture(cdp, { x: bar.x - 14, y: bar.y - 44, width: bar.width + 28, height: bar.height + 58 }));
        });

        // Chapter 8.5: the axis navigator, the pointer on a hollow ring, the tooltip, the discs with their view letters.
        await figures.run("ansicht-navigator", async () => {
          await openPartB();
          const ring = await boxOf(page.getByTestId("nav-end--x").locator("circle").last());
          await page.mouse.move(ring.x + ring.width / 2, ring.y + ring.height / 2, { steps: 5 });
          await expect(page.getByTestId("nav-tooltip")).toBeVisible();
          await settle(page);
          await frame(page, page.getByTestId("nav-end-+z").locator("circle").first());
          const nav = await boxOf(page.getByTestId("axis-navigator"));
          const tip = await boxOf(page.getByTestId("nav-tooltip"));
          save("ansicht-navigator", await capture(cdp, padded(union([nav, tip]), 12)));
        });

        // Chapter 8.5: the column at the axis navigator: the Home button, the button "Opposite side" under it and the navigator, numbered.
        await figures.run("ansicht-navigator-gegenseite", async () => {
          await openPartB();
          await blur();
          await pointerAway(page);
          const home = page.getByTestId("nav-home-group");
          const opposite = page.getByTestId("nav-opposite-group");
          const navigator = page.getByTestId("axis-navigator");
          await badge(page, home, 1, "l");
          await badge(page, opposite, 2, "l");
          // The navigator's box is wider than the gizmo it draws and reaches over to the button column, so a mark at the box's edge would sit at the
          // button; the mark goes next to the left hollow ring, which is part of the gizmo.
          await badge(page, page.getByTestId("nav-end--x").locator("circle").last(), 3, "l");
          save("ansicht-navigator-gegenseite", await aroundAll(cdp, [home, opposite, navigator], 40));
        });

        // Chapter 8.5: the same part from above and after one click on "Opposite side" (the same part seen from below, "up" on the screen kept).
        await figures.run("ansicht-gegenseite-vorher-nachher", async () => {
          await openPartB();
          // From the front first: the view "Top" keeps the nearest quarter turn, and from the front that is the upright top view (Back up, Right on the right).
          await standardView(page, "front");
          await standardView(page, "top");
          await blur();
          await pointerAway(page);
          const v = await viewBox(page);
          const shot = async (): Promise<Buffer> => {
            await blur();
            await pointerAway(page);
            return capture(cdp, { x: v.x + (v.width - 560) / 2, y: v.y + (v.height - 400) / 2, width: 560, height: 400 });
          };
          const before = await shot();
          await page.getByTestId("nav-opposite").click();
          await restImageDone(page);
          const after = await shot();
          const captions = lang === "de" ? ["Ansicht Oben", "Nach „Gegenseite“"] : ["Top view", "After “Opposite side”"];
          save("ansicht-gegenseite-vorher-nachher", await composeGrid(page, cdp, [{ image: before, caption: captions[0]! }, { image: after, caption: captions[1]! }], { columns: 2, gap: 12 }));
        });

        // Chapter 8.5: a coupled view: the navigator is dimmed with its lock, the button "Opposite side" is off and says why in its hint.
        await figures.run("mehrfach-gekoppelt-gegenseite", async () => {
          await openPartB("views=four.top-perspective-front-right.k1");
          await expect(page.getByTestId("view-header-0")).toBeVisible({ timeout: 30_000 });
          await restImageDone(page);
          const pane = page.getByTestId("view-pane-0");
          const button = pane.getByTestId("nav-opposite");
          await expect(button).toHaveAttribute("aria-disabled", "true");
          const at = await boxOf(button);
          // The marks come first: a mark added while the hint is shown makes the page forget the hover, the pointer arrives after them.
          await badge(page, page.getByTestId("view-coupled-0"), 1, "r");
          await badge(page, pane.getByTestId("axis-navigator"), 2, "b");
          await badge(page, button, 3, "l");
          await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2, { steps: 5 });
          const tip = button.locator("xpath=ancestor::*[contains(concat(' ', normalize-space(@class), ' '), ' hc-tip ')][1]");
          await expect.poll(() => tip.evaluate((el) => getComputedStyle(el, "::after").opacity), { timeout: 5_000 }).toBe("1");
          await settle(page);
          const head = await boxOf(page.getByTestId("view-header-0"));
          const paneBox = await boxOf(pane);
          const right = paneBox.x + paneBox.width;
          save("mehrfach-gekoppelt-gegenseite", await capture(cdp, padded({ x: right - 520, y: head.y, width: 520, height: 280 }, 0)));
        });

        // Chapter 8.8: the same part normally and while the right Alt key is held: every body see-through, visible edges solid, hidden ones dashed.
        await figures.run("ansicht-durchsicht", async () => {
          await openPartB();
          await blur();
          await pointerAway(page);
          const v = await viewBox(page);
          const crop: Rect = { x: v.x + (v.width - 460) / 2, y: v.y + (v.height - 300) / 2, width: 460, height: 300 };
          const normal = await capture(cdp, crop);
          await page.keyboard.down("AltRight");
          try {
            await restImageDone(page);
            await expect.poll(() => page.evaluate(() => (window as unknown as { __halfcube: { viewport: { getSeeThrough(): boolean } } }).__halfcube.viewport.getSeeThrough()), { timeout: 10_000 }).toBe(true);
            await pointerAway(page);
            const held = await capture(cdp, crop);
            const captions = lang === "de" ? ["Normal", "Alt Gr gehalten"] : ["Normal", "Alt Gr held"];
            await page.keyboard.up("AltRight");
            save("ansicht-durchsicht", await composeGrid(page, cdp, [{ image: normal, caption: captions[0]! }, { image: held, caption: captions[1]! }], { columns: 2, gap: 12 }));
          } finally {
            await page.keyboard.up("AltRight").catch(() => undefined);
          }
        });

        // Chapter 3.3: the space bar repeats the last command: Extrude has started again (it asks for the area) and the status bar says what was repeated.
        await figures.run("fenster-wiederholt", async () => {
          await open();
          await ready();
          await buildPartA(page);
          await blur();
          await page.keyboard.press("Space");
          await expect(page.getByTestId("tool-extrude")).toHaveAttribute("aria-pressed", "true");
          await expect(page.getByTestId("pick-profile-hint")).toBeVisible();
          const message = page.getByTestId("status-message");
          await expect(message).not.toHaveText("");
          await pointerAway(page);
          await frame(page, message, 2);
          const bar = await boxOf(page.getByTestId("status-bar"));
          save("fenster-wiederholt", await capture(cdp, { x: 0, y: bar.y - 6, width: 1280, height: bar.height + 6 }));
        });

        // Chapter 8.4: three menus of the view bar: orbit type, display (with projection), home view.
        await figures.run("ansicht-menues", async () => {
          await openPartB();
          const pieces: Piece[] = [];
          await page.getByTestId("nav-orbit-choose").click();
          await expect(page.getByTestId("nav-orbit-menu")).toBeVisible();
          await settle(page);
          await frame(page, page.getByTestId("nav-orbit-menu").locator("[aria-checked='true']"), 1);
          pieces.push({ image: await aroundAll(cdp, [page.getByTestId("nav-orbit-menu"), page.getByTestId("nav-orbit"), page.getByTestId("nav-orbit-choose")], 10) });
          await page.keyboard.press("Escape");
          await clearMarks(page);
          await page.getByTestId("nav-display").click();
          await expect(page.getByTestId("nav-display-menu")).toBeVisible();
          await settle(page);
          for (const item of await page.getByTestId("nav-display-menu").locator("[aria-checked='true']").all()) await frame(page, item, 1);
          pieces.push({ image: await aroundAll(cdp, [page.getByTestId("nav-display-menu"), page.getByTestId("nav-display")], 10) });
          await page.keyboard.press("Escape");
          await clearMarks(page);
          await page.getByTestId("nav-home").click({ button: "right" });
          await expect(page.getByTestId("home-menu")).toBeVisible();
          await settle(page);
          await frame(page, page.getByTestId("home-note"), 1);
          pieces.push({ image: await aroundAll(cdp, [page.getByTestId("home-menu"), page.getByTestId("nav-home-group")], 10) });
          await page.keyboard.press("Escape");
          await clearMarks(page);
          save("ansicht-menues", await composeGrid(page, cdp, pieces, { columns: 3, gap: 12 }));
        });

        // Chapter 8.8: the six display styles of the same part, the same camera.
        await figures.run("ansicht-darstellungsarten", async () => {
          await openPartB();
          const pieces: Piece[] = [];
          for (const entry of displayEntries) {
            await page.evaluate((style) => (window as unknown as { __halfcube: { viewport: { setDisplayStyle(s: string): void } } }).__halfcube.viewport.setDisplayStyle(style), entry.value);
            await restImageDone(page);
            await pointerAway(page);
            const v = await viewBox(page);
            pieces.push({ image: await capture(cdp, { x: v.x + (v.width - 400) / 2, y: v.y + (v.height - 270) / 2, width: 400, height: 270 }), caption: message(lang, entry.label) });
          }
          save("ansicht-darstellungsarten", await composeGrid(page, cdp, pieces, { columns: 3, gap: 12 }));
        });

        // Chapter 8.11: the origin of an empty document: point, planes, axes; "Origin" opened in the browser, one axis switched off.
        await figures.run("ansicht-ursprung", async () => {
          await open("", { rest: true });
          await ready();
          await page.getByTestId("tree-row-origin").locator("button").first().click();
          await expect(page.getByTestId("tree-row-axis:z")).toBeVisible();
          await page.getByTestId("tree-eye-axis:z").click();
          await expect(page.getByTestId("tree-eye-axis:z")).toHaveAttribute("data-shown", "false");
          await restImageDone(page);
          await blur();
          await pointerAway(page);
          await frame(page, page.getByTestId("tree-eye-origin"), 2);
          const v = await viewBox(page);
          save("ansicht-ursprung", await capture(cdp, { x: 0, y: v.y, width: 1100, height: v.height }));
        });

        // Chapter 9.1: the list of the layouts at the right end of the view bar.
        await figures.run("mehrfach-aufteilung", async () => {
          await openPartB();
          await page.getByTestId("nav-views").click();
          await expect(page.getByTestId("nav-views-card")).toBeVisible();
          await settle(page);
          await frame(page, page.getByTestId("nav-layout-four"), 1);
          const card = await boxOf(page.getByTestId("nav-views-card"));
          const bar = await boxOf(page.getByTestId("navbar"));
          const right = union([card, bar]);
          save("mehrfach-aufteilung", await capture(cdp, padded({ x: Math.max(0, bar.x + bar.width - 440), y: right.y, width: Math.min(440, bar.width), height: right.height }, 12)));
        });

        // Chapter 9.1: four views with their own headers; the menu of the header "Perspective" open.
        await figures.run("mehrfach-vier", async () => {
          await openPartB("views=four.top-perspective-front-right.k1");
          await expect(page.getByTestId("view-header-0")).toBeVisible({ timeout: 30_000 });
          await expect(page.getByTestId("view-header-3")).toBeVisible();
          await restImageDone(page);
          await page.getByTestId("view-name-1").click();
          await expect(page.getByTestId("view-menu-1")).toBeVisible();
          await settle(page);
          await pointerAway(page);
          const coupled = page.locator("[data-testid^='view-coupled-']").first();
          await expect(coupled).toBeVisible();
          // The headers of the lower left view carry the numbers (the upper left one lies under the context badge of the program).
          await badge(page, page.getByTestId("view-name-2"), 1, "b");
          await badge(page, page.getByTestId("view-coupled-2"), 2, "b");
          await badge(page, page.getByTestId("view-solo-2"), 3, "b");
          const work = await boxOf(page.getByTestId("work-area"));
          save("mehrfach-vier", await capture(cdp, work));
        });

        // Chapter 9.2: three saved views on the keys 1, 2 and 3; the camera stands on view 2.
        await figures.run("mehrfach-gespeichert", async () => {
          await openPartB();
          await standardView(page, "front");
          await page.getByTestId("views-add").click();
          await standardView(page, "right");
          await page.getByTestId("views-add").click();
          await standardView(page, "top");
          await page.getByTestId("views-add").click();
          await expect(page.getByTestId("views-count")).toHaveText("3");
          await blur();
          await page.keyboard.press("2");
          await restImageDone(page);
          await pointerAway(page);
          const rows = page.locator("[data-testid^='tree-row-view:']");
          await expect(rows).toHaveCount(3);
          await frame(page, page.getByTestId("views-add"), 2);
          await frame(page, rows.nth(1).getByTestId("view-key-badge"), 3);
          const node = await boxOf(page.getByTestId("tree-row-views"));
          const last = await boxOf(rows.nth(2));
          save("mehrfach-gespeichert", await capture(cdp, padded(union([node, last]), 14)));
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
