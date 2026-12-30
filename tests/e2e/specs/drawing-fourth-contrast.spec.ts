// Contrast of the hints and cards of the fourth stage of drawings in the six themes beside Praezision, light and dark: the real painted colours. 4.5:1 for text,
// 7:1 in the High-contrast theme.
import { serializeDocument } from "../../../app/src/document/validate.ts";
import { readContrast, type ContrastResult, type ContrastTarget } from "../support/contrast.ts";
import { click, drawingOf, openDrawing, places, plate, ready, run, topCorners, handTool, sheetOf, sectionWithHoleDistance } from "../support/drawing-fourth.ts";
import { expect, test } from "../support/fixtures.ts";
import { settleMotion } from "../support/layout.ts";
import { SESSION_KEY } from "../support/manual-shots.ts";

const THEMES = ["skizze", "graphit", "blaupause", "kontrast", "farbsicher", "daemmerung"] as const;

for (const theme of THEMES) {
  for (const mode of ["light", "dark"] as const) {
    test(`contrast of the hints and cards of the sheet: ${theme} ${mode}`, async ({ app }, info) => {
      test.setTimeout(300_000);
      const { page } = app;
      const need = theme === "kontrast" ? 7 : 4.5;
      const results: ContrastResult[] = [];
      const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}-${theme}-${mode}.png`) });
      /** Every element below the part that has text of its own is measured. */
      const texts = async (name: string, testId: string) => {
        await expect(page.getByTestId(testId).first()).toBeVisible();
        await page.mouse.move(2, 2);
        await settleMotion(page);
        const count = await page.getByTestId(testId).first().evaluate((root, mark) => {
          let n = 0;
          for (const el of [root, ...root.querySelectorAll<HTMLElement>("*")]) {
            if (el.closest("svg, kbd, [aria-hidden=true], :disabled, [aria-disabled=true]")) continue;
            if (![...el.childNodes].some((c) => c.nodeType === Node.TEXT_NODE && c.textContent!.trim() !== "") || !el.checkVisibility({ visibilityProperty: true })) continue;
            el.setAttribute("data-contrast", `${mark}-${n++}`);
          }
          return n;
        }, name);
        expect(count, `${name} has text`).toBeGreaterThan(0);
        const targets: ContrastTarget[] = [];
        for (let i = 0; i < count; i++) {
          const selector = `[data-contrast="${name}-${i}"]`;
          targets.push({ name: `${name} "${(await page.locator(selector).innerText()).slice(0, 40)}"`, selector, need });
        }
        results.push(...(await readContrast(page, targets)));
        await shot(name);
      };

      await openDrawing(app, { theme, mode });

      await handTool(page, "pitch");
      const dots = await places(page, "sheet-coordinate-hole");
      for (const i of [0, 1, 2, dots.length - 1]) await click(page, dots[i]!);
      await expect(page.getByTestId("drawing-hand-refusal")).toBeVisible();
      await texts("pitch-hint", "drawing-hand-hint");
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");

      await handTool(page, "ordinate");
      await texts("ordinate-first", "drawing-hand-hint");
      const view = await topCorners(page);
      await click(page, { x: view.left, y: view.bottom });
      for (const dot of await places(page, "sheet-coordinate-hole")) await click(page, dot);
      await page.getByTestId("drawing-hand-table").click();
      await texts("ordinate-holes", "drawing-hand-hint");
      await page.getByTestId("drawing-hand-done").click();
      await expect.poll(async () => (await sheetOf(page)).holeTables?.length).toBe(1);
      await ready(page);
      await click(page, (await places(page, "sheet-hand-holeRow"))[0]!);
      await texts("row-card", "sheet-hand-bar");
      await page.keyboard.press("Escape");

      await handTool(page, "mark");
      await texts("mark-no-row", "drawing-hand-hint");
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      const id = (await drawingOf(page)).id;
      await run(page, "drawing.revision.add", { id, mark: "A", text: "Bohrung versetzt" });
      await run(page, "drawing.revision.add", { id, mark: "B", text: "Ecke gefast" });
      await ready(page);
      await handTool(page, "mark");
      await texts("mark-hint", "drawing-hand-hint");
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");

      await page.getByTestId("tool-drawingSection").click();
      await page.getByTestId("drawing-bend").click();
      await texts("bend-hint", "drawing-hint");
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");

      // A dimension of a section whose place is not cut any more: its card.
      const { view: section, dimension } = await sectionWithHoleDistance(page);
      await run(page, "drawing.view.editSection", { id, view: section, move: { leg: 0, at: -15 } });
      await ready(page);
      await page.getByTestId(`sheet-dimension-${dimension}`).focus();
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("sheet-bar")).toContainText("Diese Ansicht zeigt die Stelle nicht mehr");
      await texts("not-shown-card", "sheet-bar");
      await page.keyboard.press("Escape");

      await page.getByTestId("tool-drawingPaper").click();
      await page.getByTestId("sheet-template-keep").click();
      await expect(page.getByTestId("sheet-template-holds")).toBeVisible();
      await page.getByTestId("sheet-template-forget").scrollIntoViewIfNeeded();
      await texts("paper-keep", "sheet-template-keep");
      await texts("paper-forget", "sheet-template-forget");
      await page.keyboard.press("Escape");
      await page.getByTestId("settings-button").click();
      await page.getByTestId("settings-tab-drawings").click();
      await page.getByTestId("drawing-own-template").scrollIntoViewIfNeeded();
      await texts("settings-template", "drawing-own-template");
      await page.keyboard.press("Escape");

      // A damaged template, said above a new sheet.
      await app.open(`?screen=main&lang=de&theme=${theme}&mode=${mode}`, { "settings.updateCheck": "manual", "drawing.template": "kaputt" }, { [SESSION_KEY]: serializeDocument(plate()) });
      await page.getByTestId("drawing-button").click();
      await ready(page);
      await texts("damaged", "drawing-template-damaged");

      const table = results.map((r) => `${r.name}: ${r.foreground} on ${r.background} = ${r.ratio.toFixed(2)}:1 (needs ${r.need}:1)`);
      await info.attach("contrast", { body: table.join("\n"), contentType: "text/plain" });
      console.log(`${theme} ${mode}: lowest ${table[results.indexOf(results.reduce((a, b) => (a.ratio < b.ratio ? a : b)))]}`);
      expect(results.filter((r) => r.ratio < r.need).map((r) => `${r.name}: ${r.foreground} on ${r.background} = ${r.ratio.toFixed(2)}:1`)).toEqual([]);
      expect(app.errors).toEqual([]);
    });
  }
}
