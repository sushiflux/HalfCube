// Pictures of the material features (physical material, appearance, manage materials, bill of materials, export, the tree with its dots and the mass unit, coloured bodies
// hovered and selected) for the design review. NOT part of the standing suite: it runs only when HALFCUBE_REVIEW_SHOTS is set to the target folder:
//   HALFCUBE_REVIEW_SHOTS=<folder> npm run test:e2e -- block8-review-shots
// The pictures are captured at 1280 x 800 CSS pixels and device scale 2, in German, theme "Präzision" in light and dark for the dialogs, and the bodies in
// "Präzision" and "Graphit", light and dark.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CDPSession, Page } from "@playwright/test";
import { expect, test } from "../support/files.ts";
import { look, openScene } from "../support/inspect.ts";
import { capture, padded, restImageDone, VIEWPORT } from "../support/manual-shots.ts";
import { FIVE, fiveBodies, openTool, run, selectBody, setHover, setSelection } from "../support/materials.ts";
import { clientOf, type V3 } from "../support/section.ts";

const outDir = process.env.HALFCUBE_REVIEW_SHOTS ?? "";
const FRONT: V3 = [0.45, -0.75, 0.8];
const MATERIAL_OF = { b1: "brass", b2: "cu", b3: "al6061", b4: "abs", b5: "pla" } as const;

/** A saver: the picture goes to "<folder>/<name>-<hell|dunkel>.png"; the pointer is away and the rest picture of the view is finished first. */
function saver(page: Page, cdp: CDPSession, mode: "light" | "dark") {
  mkdirSync(outDir, { recursive: true });
  return async (name: string, rect: { x: number; y: number; width: number; height: number } = { x: 0, y: 0, ...VIEWPORT }) => {
    await page.mouse.move(2, 2);
    await restImageDone(page);
    writeFileSync(join(outDir, `${name}-${mode === "light" ? "hell" : "dunkel"}.png`), await capture(cdp, rect));
  };
}

test.describe("pictures of material, appearance, bill of materials and export", () => {
  test.skip(outDir === "", "only when HALFCUBE_REVIEW_SHOTS is set");
  test.beforeEach(() => test.setTimeout(600_000));
  test.afterEach(({ app }) => expect(app.errors).toEqual([]));

  for (const mode of ["light", "dark"] as const) {
    test(`the dialogs, the tree and the export: ${mode}`, async ({ app, files }) => {
      const { page } = app;
      const cdp = await page.context().newCDPSession(page);
      await openScene(app, cdp, fiveBodies(), 5, { mode, lang: "de" });
      // The camera looks left of the bodies, so they stand right of the dialogs and the previewed body is not hidden behind one.
      await look(page, [-70, 0, 12], FRONT, 330);
      const shot = saver(page, cdp, mode);

      // "Erscheinungsbild" with brass chosen (before OK: the view already shows it).
      await selectBody(page, "b1");
      await openTool(page, "appearance");
      await page.getByTestId("appearance-row-lib:brass").click();
      await expect(page.getByTestId("appearance-ok")).toBeEnabled();
      await shot("darstellung-messing");
      // The list at its end: the plastics and the glass.
      await page.getByTestId("appearance-row-lib:glass").click();
      await shot("darstellung-glas");
      await page.getByTestId("appearance-row-none").click();
      await shot("darstellung-keine");
      await page.getByTestId("appearance-cancel").click();
      await expect(page.getByTestId("appearance-dialog")).toHaveCount(0);

      // "Physisches Material" with brass chosen: the mass of the body.
      await openTool(page, "material");
      await page.getByTestId("material-select").click();
      await page.getByTestId("material-option-lib:brass").click();
      await shot("physisches-material-messing");
      await page.getByTestId("material-select").click();
      await shot("physisches-material-liste");
      await page.keyboard.press("Escape");
      await page.getByTestId("material-cancel").click();

      // The bodies get their material and appearance (what a user did with the two dialogs).
      for (const b of FIVE) {
        await run(page, "body.setAppearance", { bodies: [b.id], library: b.library, language: "de" });
        await run(page, "body.setMaterial", { bodies: [b.id], library: MATERIAL_OF[b.id], language: "de" });
      }
      await setSelection(page, []);

      // "Materialien verwalten": appearances, then physical materials, the library entry and a copy of it in the document.
      await openTool(page, "materials");
      await page.getByTestId("materials-row-lib:brass").click();
      await shot("verwalten-darstellung-bibliothek");
      await page.getByTestId("materials-copy").click();
      await shot("verwalten-darstellung-kopie");
      await page.getByTestId("materials-tab-physical").click();
      await page.getByTestId("materials-row-lib:brass").click();
      await shot("verwalten-physisch-bibliothek");
      await page.getByTestId("materials-copy").click();
      await shot("verwalten-physisch-kopie");
      await page.getByTestId("materials-close").click();

      // The bill of materials, the export dialog and the dialog after saving.
      await openTool(page, "bom");
      await expect(page.getByTestId("bom-table")).toBeVisible();
      await page.getByTestId("bom-row-b3").click();
      await shot("stueckliste");
      await page.getByTestId("bom-export").click();
      await expect(page.getByTestId("export-dialog")).toBeVisible();
      await shot("export-dialog");
      await files.answerSave(files.path("Stueckliste.csv"));
      await page.getByTestId("export-run").click();
      await expect(page.getByTestId("export-saved")).toBeVisible();
      await shot("export-gespeichert");
      await page.getByTestId("export-cancel").click();
      await expect(page.getByTestId("export-dialog")).toHaveCount(0);

      // The tree: the dots of the bodies, the mass unit (closed: a small badge; open: the field; and its list).
      // The node may start open; close it for the first picture.
      if ((await page.getByTestId("mass-unit-select").count()) > 0) await page.getByTestId("tree-row-settings").click();
      await expect(page.getByTestId("mass-unit-chip")).toBeVisible();
      await shot("baum-farbpunkte-masseneinheit-zu");
      await page.getByTestId("tree-row-settings").click();
      await expect(page.getByTestId("mass-unit-select")).toBeVisible();
      await shot("baum-farbpunkte-masseneinheit-offen");
      await page.getByTestId("mass-unit-select").click();
      await expect(page.getByTestId("mass-unit-list")).toBeVisible();
      await shot("baum-masseneinheit-liste");
      await page.getByTestId("mass-unit-option-kg").click();
      await shot("baum-masseneinheit-kg");
      await openTool(page, "bom");
      await shot("stueckliste-kg");
      await page.getByTestId("bom-close").click();

      // The context menu of a body with the two new entries.
      await page.getByTestId("tree-row-body:b2").click({ button: "right" });
      await expect(page.getByTestId("menu-material")).toBeVisible();
      await shot("kontextmenue-koerper");
      await page.keyboard.press("Escape");
    });
  }

  for (const [theme, mode] of [["praezision", "light"], ["praezision", "dark"], ["graphit", "light"], ["graphit", "dark"]] as const) {
    test(`coloured bodies chosen and hovered: ${theme} ${mode}`, async ({ app }) => {
      const { page } = app;
      const cdp = await page.context().newCDPSession(page);
      await openScene(app, cdp, fiveBodies(), 5, { mode, theme, lang: "de" });
      for (const b of FIVE) await run(page, "body.setAppearance", { bodies: [b.id], library: b.library, language: "de" });
      await look(page, [0, 0, 12], FRONT, 330);
      const shot = saver(page, cdp, mode);
      const name = (what: string) => `koerper-${theme}-${what}`;
      const crop = async (index: number) => {
        const at = await clientOf(page, [(index - 2) * 48, 0, 12]);
        // 220 x 220 CSS px around the body (cut to the page).
        return padded({ x: at.x, y: at.y, width: 0, height: 0 }, 110);
      };

      await setSelection(page, []);
      await shot(name("ruhe"));
      for (const [index, b] of FIVE.entries()) {
        const ref = { kind: "body", bodyId: b.id };
        const rect = await crop(index);
        await setSelection(page, [ref]);
        await shot(name(`${b.name.toLowerCase().replace("ß", "ss")}-gewaehlt`), rect);
        await setSelection(page, []);
        await setHover(page, ref);
        await shot(name(`${b.name.toLowerCase().replace("ß", "ss")}-ueberfahren`), rect);
        await setHover(page, null);
      }
      // All five in one picture: the first and the fourth chosen, the second hovered.
      await setSelection(page, [{ kind: "body", bodyId: "b1" }, { kind: "body", bodyId: "b4" }]);
      await setHover(page, { kind: "body", bodyId: "b2" });
      await shot(name("alle"));
      await setHover(page, null);
    });
  }
});
