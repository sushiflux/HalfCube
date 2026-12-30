// Captures the figures of the chapter "Material, appearance, bill of materials and export" of the user manual (docs/handbuch/de and docs/handbuch/en, folder
// "bilder"): chapter 14 (the tools in the group "Ändern", the dialogs "Physisches Material", "Erscheinungsbild", "Materialien verwalten" and "Stückliste", the
// browser with its dots and the mass unit, the context menu of a body, the export dialog), plus the pictures of the older chapters that changed with it:
// the group menu "Ändern" (9.32), the menu "Datei" (18.2), the centre of mass with materials (13.8) and the mass in the measure result (13.5).
// Runs only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder):
//   HALFCUBE_MANUAL_SHOTS=1 node tests/e2e/run.mjs tests/e2e/specs/manual-screenshots-material.spec.ts
// HALFCUBE_MANUAL_ONLY may name the figures wanted, separated by commas. The program is the suite's Electron program (inactive window on the secondary monitor);
// the figures are captured through the DevTools protocol at 1280 x 800 CSS pixels and scale 2, theme "Präzision", light, the program in the language of the
// manual, made-up demo parts only (a plate, a cube and a pin).
import type { Locator } from "@playwright/test";
import { expect, test } from "../support/files.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { addAnalysis, boxOn, cylinderOn, documentWith, look, openScene, withoutOrigin } from "../support/inspect.ts";
import { around, aroundAll, capture, clearMarks, figureRunner, languages, manualDisabled, padded, pointerAway, restImageDone, saver, settle, type Lang, type Rect } from "../support/manual-shots.ts";
import { openTool, run, selectBody, setSelection } from "../support/materials.ts";
import { clientOf } from "../support/section.ts";
import type { V3 } from "../support/section.ts";

const FRONT: V3 = [0.45, -0.75, 0.8];

/** The names of the made-up scene in the language of the manual. */
const NAMES = {
  de: { part: "Teil", plate: "Platte", cube: "Würfel", pin: "Stift", plateStep: "Platte", cubeStep: "Würfel", pinStep: "Stift" },
  en: { part: "Part", plate: "Plate", cube: "Cube", pin: "Pin", plateStep: "Plate", cubeStep: "Cube", pinStep: "Pin" },
} as const satisfies Record<Lang, Record<string, string>>;

/** A plate 60 x 40 x 10 mm (24 cm³), a cube of 20 mm (8 cm³) and a pin of 10 mm diameter and 30 mm height (about 2.36 cm³), side by side on the ground. */
function scene(lang: Lang, hiddenPin = false): HalfCubeDocument {
  const n = NAMES[lang];
  const doc = documentWith(
    [
      boxOn("f1", n.plateStep, [-30, 0], [60, 40, 10], { body: "b1" }),
      boxOn("f2", n.cubeStep, [20, 0], [20, 20, 20], { body: "b2" }),
      cylinderOn("f3", n.pinStep, [50, 0], 10, 30, { body: "b3" }),
    ],
    [
      { id: "b1", name: n.plate, createdBy: "f1" },
      { id: "b2", name: n.cube, createdBy: "f2" },
      { id: "b3", name: n.pin, createdBy: "f3", visible: !hiddenPin },
    ],
  );
  return { ...doc, components: doc.components.map((c) => ({ ...c, name: n.part })) };
}

test.describe("manual figures: material, appearance, bill of materials, export", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(900_000);

  for (const lang of languages) {
    test(`figures of the material chapter (${lang})`, async ({ app, files }) => {
      const { page } = app;
      const save = saver(lang);
      const figures = figureRunner();
      const only = process.env.HALFCUBE_MANUAL_ONLY?.split(",").filter((s) => s !== "");
      const cdp = await page.context().newCDPSession(page);
      const figure = (name: string, work: () => Promise<void>) => (only && !only.includes(name) ? Promise.resolve() : figures.run(name, work));

      /** The scene, the camera to the left of the bodies so they stand to the right of the dialogs. */
      const start = async (hiddenPin = false): Promise<void> => {
        await openScene(app, cdp, scene(lang, hiddenPin), 3, { lang });
        await look(page, [-40, 0, 8], FRONT, 380);
        await withoutOrigin(page);
        await restImageDone(page);
      };
      const viewBox = async (): Promise<Rect> => (await page.getByTestId("viewport-host").boundingBox())!;
      /** Nothing has the focus (no tip covers the dialog) and the pointer is away. */
      const calm = async (): Promise<void> => {
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        await settle(page);
        await restImageDone(page);
        await pointerAway(page);
      };
      const shootView = async (name: string): Promise<void> => {
        await calm();
        save(name, await capture(cdp, await viewBox()));
      };
      const dialogOf = (): Locator => page.getByRole("dialog").first();
      /** A window 1000 CSS px high (the manage dialog grows with it and shows its whole panel). */
      const taller = async (): Promise<void> => {
        await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 1000, deviceScaleFactor: 2, mobile: false });
        await settle(page);
      };
      /** The dialog with a little room around it, cut at the page of the taller window. */
      const dialogShot = async (): Promise<Buffer> => {
        const box = (await dialogOf().boundingBox())!;
        return capture(cdp, { x: Math.max(0, box.x - 6), y: Math.max(0, box.y - 6), width: box.width + 12, height: box.height + 12 });
      };
      const give = async (ids: readonly string[], library: string, kind: "material" | "appearance"): Promise<void> => {
        await run(page, kind === "material" ? "body.setMaterial" : "body.setAppearance", { bodies: [...ids], library, language: lang });
      };
      /** The plate, the cube and the pin with a material each (their appearances come with the material). */
      const withMaterials = async (): Promise<void> => {
        await give(["b1"], "al6061", "material");
        await give(["b2"], "pla", "material");
        await give(["b3"], "brass", "material");
      };
      const clickWorld = async (p: V3): Promise<void> => {
        const at = await clientOf(page, p);
        await page.mouse.move(at.x, at.y, { steps: 3 });
        await page.mouse.click(at.x, at.y);
      };

      try {
        // Chapter 14.1: the menu of the group "Ändern", scrolled to its end where the four new entries stand.
        await figure("material-menue", async () => {
          await start();
          await page.getByTestId("toolgroup-modify-menu").click();
          const list = page.getByTestId("toolgroup-modify-list");
          await expect(list).toBeVisible();
          await list.evaluate((el) => {
            const scroller = [el, ...el.querySelectorAll<HTMLElement>("*")].find((n) => n.scrollHeight > n.clientHeight + 4 && getComputedStyle(n).overflowY !== "visible");
            if (scroller) scroller.scrollTop = scroller.scrollHeight;
          });
          await settle(page);
          await pointerAway(page);
          save("material-menue", await aroundAll(cdp, [list, page.getByTestId("toolgroup-modify-menu")], 8));
        });

        // Chapter 14.2: "Physisches Material" with a library material chosen, and the list of the library.
        await figure("material-dialog", async () => {
          await start();
          await selectBody(page, "b1");
          await openTool(page, "material");
          await expect(page.getByTestId("material-dialog")).toBeVisible();
          await page.getByTestId("material-list-library").click();
          await page.getByTestId("material-select").click();
          await page.getByTestId("material-option-lib:al6061").click();
          await expect(page.getByTestId("material-mass")).not.toHaveText("–");
          await calm();
          save("material-dialog", await around(cdp, page.getByTestId("material-panel"), 14));
        });
        await figure("material-liste", async () => {
          await start();
          await selectBody(page, "b2");
          await openTool(page, "material");
          await page.getByTestId("material-list-library").click();
          await page.getByTestId("material-select").click();
          const list = page.getByTestId("material-select-list");
          await expect(list).toBeVisible();
          await settle(page);
          save("material-liste", await aroundAll(cdp, [page.getByTestId("material-panel"), list], 14));
        });

        // Chapter 14.4: "Erscheinungsbild" for a body (the view shows the choice at once) and for one face.
        await figure("darstellung-dialog", async () => {
          await start();
          await withMaterials();
          await selectBody(page, "b1");
          await openTool(page, "appearance");
          await expect(page.getByTestId("appearance-dialog")).toBeVisible();
          await page.getByTestId("appearance-row-surface:oaknatural").click();
          // The pictures of the surface are loaded when it is chosen.
          await expect(page.getByTestId("pattern-size-field")).toHaveValue("1000");
          // The plate is 60 mm wide: the grain shows only when the pattern is small.
          await page.getByTestId("pattern-size-field").fill("80");
          await page.getByTestId("pattern-size-field").press("Enter");
          await expect(page.getByTestId("appearance-ok")).toBeEnabled();
          await shootView("darstellung-dialog");
        });
        await figure("darstellung-flaeche", async () => {
          await start();
          await withMaterials();
          await clickWorld([20, 0, 20]);
          await openTool(page, "appearance");
          await expect(page.getByTestId("appearance-dialog")).toBeVisible();
          await expect(page.getByTestId("appearance-target")).toContainText(lang === "de" ? "Fläche" : "face");
          await page.getByTestId("appearance-row-lib:rubberblack").click();
          await shootView("darstellung-flaeche");
        });

        // Chapter 14.4: "Materialien verwalten", an appearance of the library and a physical material copied into the document.
        await figure("verwalten-darstellung", async () => {
          await start();
          await taller();
          await openTool(page, "materials");
          await expect(page.getByTestId("materials-dialog")).toBeVisible();
          await page.getByTestId("materials-row-lib:brass").click();
          await calm();
          save("verwalten-darstellung", await dialogShot());
        });
        await figure("verwalten-physisch", async () => {
          await start();
          await taller();
          await openTool(page, "materials");
          await page.getByTestId("materials-tab-physical").click();
          await page.getByTestId("materials-add").click();
          await expect(page.getByTestId("materials-density")).toBeVisible();
          await calm();
          save("verwalten-physisch", await dialogShot());
        });

        // Chapter 14.5: the browser with the dots of the bodies and the rows of the document settings; the list of the mass unit; the context menu of a body.
        await figure("baum-farbpunkte", async () => {
          await start();
          await withMaterials();
          await setSelection(page, []);
          if ((await page.getByTestId("mass-unit-select").count()) === 0) await page.getByTestId("tree-row-settings").click();
          await expect(page.getByTestId("mass-unit-select")).toBeVisible();
          await calm();
          const tree = (await page.getByTestId("browser-tree").boundingBox())!;
          const last = (await page.getByTestId("tree-row-body:b3").boundingBox())!;
          save("baum-farbpunkte", await capture(cdp, { x: tree.x, y: tree.y, width: tree.width, height: last.y + last.height + 12 - tree.y }));
        });
        await figure("baum-masseneinheit", async () => {
          await start();
          if ((await page.getByTestId("mass-unit-select").count()) === 0) await page.getByTestId("tree-row-settings").click();
          await page.getByTestId("mass-unit-select").click();
          const list = page.getByTestId("mass-unit-list");
          await expect(list).toBeVisible();
          await settle(page);
          const tree = (await page.getByTestId("browser-tree").boundingBox())!;
          const select = (await page.getByTestId("mass-unit-select").boundingBox())!;
          const top = Math.max(tree.y, select.y - 90);
          const box = (await list.boundingBox())!;
          save("baum-masseneinheit", await capture(cdp, padded({ x: tree.x, y: top, width: Math.max(tree.width, box.x + box.width - tree.x), height: box.y + box.height - top }, 8)));
        });
        await figure("kontextmenue-koerper", async () => {
          await start();
          await withMaterials();
          await page.getByTestId("tree-row-body:b1").click({ button: "right" });
          const entry = page.getByTestId("menu-material");
          await expect(entry).toBeVisible();
          const menu = page.getByRole("menu").first();
          await expect(menu).toBeVisible();
          await settle(page);
          await page.mouse.move(2, 2);
          await settle(page);
          save("kontextmenue-koerper", await aroundAll(cdp, [menu, page.getByTestId("tree-row-body:b1")], 3));
        });

        // Chapter 14.6: the bill of materials, complete, and with a body that has no material.
        await figure("stueckliste", async () => {
          await start(true);
          await withMaterials();
          await setSelection(page, []);
          await openTool(page, "bom");
          await expect(page.getByTestId("bom-table")).toBeVisible();
          await page.getByTestId("bom-row-b2").click();
          await calm();
          save("stueckliste", await around(cdp, dialogOf(), 6));
        });
        await figure("stueckliste-ohne-material", async () => {
          await start(true);
          await give(["b1"], "al6061", "material");
          await give(["b2"], "pla", "material");
          await setSelection(page, []);
          await openTool(page, "bom");
          await expect(page.getByTestId("bom-table")).toBeVisible();
          await page.getByTestId("bom-row-b2").click();
          await calm();
          save("stueckliste-ohne-material", await around(cdp, dialogOf(), 6));
        });

        // Chapter 14.8: the menu "Datei" with "Exportieren…", the export dialog (3MF with its mesh quality) and the dialog after saving a 3MF file.
        await figure("datei-menue", async () => {
          await start();
          await page.getByTestId("file-menu-button").click();
          await expect(page.getByTestId("file-menu-list")).toBeVisible();
          await settle(page);
          const button = (await page.getByTestId("file-menu-button").boundingBox())!;
          const list = (await page.getByTestId("file-menu-list").boundingBox())!;
          await pointerAway(page);
          save("datei-menue", await capture(cdp, { x: 0, y: 0, width: Math.max(button.width, list.width) + button.x + 60, height: list.y + list.height + 14 }));
        });
        await figure("export-dialog", async () => {
          await start();
          await withMaterials();
          await page.getByTestId("file-menu-button").click();
          await page.getByTestId("file-menu-export").click();
          await expect(page.getByTestId("export-dialog")).toBeVisible();
          await calm();
          save("export-dialog", await around(cdp, dialogOf(), 6));
        });
        await figure("export-gespeichert", async () => {
          await start();
          await withMaterials();
          await page.getByTestId("file-menu-button").click();
          await page.getByTestId("file-menu-export").click();
          await expect(page.getByTestId("export-dialog")).toBeVisible();
          await files.answerSave(files.path(lang === "de" ? "Teil-3D-Druck.3mf" : "Part-3D-print.3mf"));
          await page.getByTestId("export-run").click();
          await expect(page.getByTestId("export-saved")).toBeVisible();
          await calm();
          save("export-gespeichert", await around(cdp, dialogOf(), 6));
        });

        // Chapter 13.8: the centre of mass of bodies with a material each, and chapter 13.5: the mass of a body in the measure result.
        await figure("analyse-schwerpunkt-masse", async () => {
          await start();
          await withMaterials();
          await look(page, [10, 0, 8], FRONT, 230);
          await addAnalysis(page, "centerOfMass");
          await shootView("analyse-schwerpunkt-masse");
        });
        await figure("messen-masse", async () => {
          await start();
          await withMaterials();
          await look(page, [10, 0, 8], FRONT, 230);
          await page.getByTestId("tool-measure").click();
          await page.keyboard.down("Shift");
          await clickWorld([-30, 0, 10]);
          await page.keyboard.up("Shift");
          await expect(page.getByTestId("measure-palette")).toBeVisible();
          await calm();
          save("messen-masse", await around(cdp, page.getByTestId("measure-palette"), 14));
        });
      } finally {
        await clearMarks(page).catch(() => undefined);
        await cdp.detach().catch(() => undefined);
      }
      figures.finish();
    });
  }
});
