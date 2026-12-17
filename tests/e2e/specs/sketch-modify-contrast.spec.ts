// Contrast of what the sketch tools add, in every theme, light and dark: the real, rendered colours (getComputedStyle, composited over the real
// backgrounds) of the menu "Modify" with its entries, of the card with the switch of a tool (offset: "whole chain"), of the value field and its red
// message (the radius of the fillet that does not fit), of the note after a step in the hint line, and of the parameter dialog (title, group headings,
// the table, the message line with its error and its note, the buttons). Targets: 4.5:1 for text, 3:1 for the parts of the interface that carry meaning;
// the High-contrast theme must reach 7:1 for text.
import { expect, test } from "../support/fixtures.ts";
import { readContrast, type ContrastTarget } from "../support/contrast.ts";
import { settleMotion } from "../support/layout.ts";
import { command, openSketch } from "../support/sketch-drive.ts";
import { chooseModify, clickUV, hoverAt, lineBetween, readSketch } from "../support/sketch-modify.ts";

const THEMES = ["praezision", "skizze", "graphit", "blaupause", "kontrast", "farbsicher", "daemmerung"] as const;
const MODES = ["light", "dark"] as const;

for (const theme of THEMES) {
  for (const mode of MODES) {
    test(`contrast of the group Modify, the switch card, the field message, the note and the parameter dialog: ${theme} ${mode}`, async ({ app }) => {
      test.setTimeout(150_000);
      const page = await openSketch(app, `lang=en&theme=${theme}&mode=${mode}`);
      const text = theme === "kontrast" ? 7 : 4.5;
      const results: { name: string; ratio: number; need: number; foreground: string; background: string; reportOnly: boolean }[] = [];
      const measure = async (targets: ContrastTarget[]) => results.push(...(await readContrast(page, targets)));

      // The scene: a rectangle with the length of its bottom side as a dimension (so the trim and the fillet name it afterwards).
      await command(page, "sketch.rectangle.add", { corner1: { x: -80, y: 20 }, corner2: { x: -20, y: 60 } });
      const s = await readSketch(page);
      await command(page, "sketch.dimension.add", { kind: "distance", refs: [lineBetween(s, [-80, 20], [-20, 20])], value: "60 mm" });

      // The menu of the group "Modify" with its entries.
      await page.getByTestId("toolgroup-modify-menu").click();
      await expect(page.getByTestId("toolgroup-modify-list")).toBeVisible();
      await measure([
        { name: "Modify menu: an entry (Blend curve)", selector: "[data-testid='toolmenu-blend']", need: text },
        { name: "Modify menu: an entry (Chamfer with a distance and an angle)", selector: "[data-testid='toolmenu-chamferDistAngle']", need: text },
        { name: "Modify menu: an entry (Move)", selector: "[data-testid='toolmenu-move']", need: text },
        { name: "Modify menu: an entry (Edit pattern)", selector: "[data-testid='toolmenu-patternEdit']", need: text },
        { name: "Modify menu: an entry (Change parameters)", selector: "[data-testid='toolmenu-sketch-parameters']", need: text },
      ]);
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("toolgroup-modify-list")).toHaveCount(0);

      // The card with the switch of the offset tool, and the field of its distance.
      await chooseModify(page, "offset");
      await clickUV(page, -50, 60);
      await hoverAt(page, -50, 80);
      await measure([
        { name: "switch card: the label of the switch", selector: "[data-testid='sketch-tool-options']", need: text },
        { name: "hint line", selector: "[data-testid='sketch-prompt']", need: text },
      ]);
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");

      // The red message at the radius of the fillet that does not fit.
      await chooseModify(page, "fillet");
      await clickUV(page, -20, 60);
      await page.keyboard.type("5");
      await page.keyboard.type("0");
      await expect(page.locator("#typed-error")).toBeVisible();
      await measure([
        { name: "radius message (does not fit)", selector: "#typed-error", need: text },
        { name: "radius field: its number", selector: "[data-testid='typed-filletRadius']", need: text },
      ]);
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");

      // The note after a step: a trim that takes the dimension of a line with it.
      await command(page, "sketch.line.add", { start: { x: -50, y: 5 }, end: { x: -50, y: 75 } });
      await chooseModify(page, "trim");
      await clickUV(page, -27, 20);
      await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "lines");
      await measure([{ name: "note after a step (hint line)", selector: "[data-testid='sketch-prompt']", need: text }]);
      await page.keyboard.press("Escape");

      // The parameter dialog: the sketch is open, so the model values are shown read-only and the message line holds the standing note.
      await command(page, "parameter.add", { name: "w", value: "45 mm" });
      await command(page, "parameter.add", { name: "v", value: "30 mm" });
      await page.getByTestId("toolgroup-modify-menu").click();
      await page.getByTestId("toolmenu-sketch-parameters").click();
      await expect(page.getByTestId("parameters-dialog")).toBeVisible();
      // The dialog fades in: measured only when it stands still.
      await settleMotion(page);
      await measure([
        { name: "parameter dialog: title", selector: "[data-testid='param-window-title'] h2", need: text },
        { name: "parameter dialog: a column heading", selector: "[data-testid='param-col-name']", need: text },
        { name: "parameter dialog: the chosen view of the filter bar", selector: "[data-testid='param-filter-all']", need: text },
        { name: "parameter dialog: a view of the filter bar that is not chosen", selector: "[data-testid='param-filter-model']", need: text },
        { name: "parameter dialog: the chosen tab", selector: "[data-testid='param-tab-usage']", need: text },
        { name: "parameter dialog: a tab that is not chosen", selector: "[data-testid='param-tab-comment']", need: text },
        { name: "parameter dialog: the name of a parameter", selector: "[data-testid^='param-name-']", need: text },
        { name: "parameter dialog: the expression of a parameter", selector: "[data-testid^='param-expression-q']", need: text },
        { name: "parameter dialog: the value", selector: "[data-testid^='param-value-q']", need: text },
        { name: "parameter dialog: the standing note", selector: "[data-testid='param-message-text']", need: text },
        { name: "parameter dialog: the button \"Add parameter\"", selector: "[data-testid='param-add']", need: text },
        // The corner tab with the X: a symbol and no text (corner-tab.spec.ts checks it against the window and under the pointer as well).
        { name: "parameter dialog: the symbol of the button Close", selector: "[data-testid='param-close']", need: 3 },
      ]);
      // A chosen row: its name and value beside the tabs.
      await page.locator("[data-testid^='param-value-q']").first().click();
      await page.mouse.move(2, 2);
      await settleMotion(page);
      await measure([
        { name: "parameter dialog: the chosen parameter beside the tabs", selector: "[data-testid='param-chosen'] span span", need: text },
        { name: "parameter dialog: its value", selector: "[data-testid='param-chosen-value']", need: text },
      ]);
      // The red message of a wrong expression.
      const expression = page.locator("[data-testid^='param-expression-q']").first();
      await expression.click();
      await expression.fill("40+");
      await expect(page.getByTestId("param-message")).toHaveAttribute("data-kind", "error");
      await settleMotion(page);
      await measure([
        { name: "parameter dialog: the red message", selector: "[data-testid='param-message-text']", need: text },
        { name: "parameter dialog: the red field", selector: "[data-testid^='param-expression-q']", need: text },
      ]);

      if (process.env.HALFCUBE_CONTRAST_REPORT) console.log(`CONTRAST ${theme} ${mode}: ${results.map((r) => `${r.ratio.toFixed(2)} ${r.name}`).join(" | ")}`);
      const failures = results.filter((r) => !r.reportOnly && r.ratio < r.need).map((r) => `${r.name}: ${r.ratio.toFixed(2)} (${r.foreground} on ${r.background}), needs ${r.need}`);
      test.info().annotations.push({ type: "pairs", description: String(results.length) });
      expect(failures).toEqual([]);
      expect(app.errors).toEqual([]);
    });
  }
}
