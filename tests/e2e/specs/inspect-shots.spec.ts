// Pictures of the tools of the group "Inspect" for the design review. NOT part of the standing suite: it runs only when HALFCUBE_REVIEW_SHOTS is set to the
// target folder; each tool gets a sub-folder:
//   HALFCUBE_REVIEW_SHOTS=<folder> npm run test:e2e -- inspect-shots
// The pictures are captured at 1280 x 800 CSS pixels and device scale 2, in light and dark, on the program's own 3D backend and on the WebGL 2 fallback.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CDPSession, Page } from "@playwright/test";
import { expect, test } from "../support/files.ts";
import { themeKeys } from "../../../app/src/theme/themes.ts";
import { addAnalysis, bodiesBuilt, boxTriangles, documentWith, entries, floatingScene, hint, look, massScene, measureScene, openScene, overhangScene, overlapScene, roundScene, setSettings, stlBall, stlBinary, writeMesh, type Kind, type Renderer, type V3 } from "../support/inspect.ts";
import { capture, restImageDone, VIEWPORT } from "../support/manual-shots.ts";
import { addSection, clientOf } from "../support/section.ts";
import { editLastStep, importFile, openImport, runImport } from "../support/import.ts";
import { openTool } from "../support/tools.ts";

const outDir = process.env.HALFCUBE_REVIEW_SHOTS ?? "";
const FRONT: V3 = [0.45, -0.75, 0.55];

/** A saver for one tool: the whole window as "<folder>/<name>-<hell|dunkel>-<webgpu|webgl2>.png". */
function saver(page: Page, cdp: CDPSession, folder: string, mode: string, renderer: Renderer, size: { width: number; height: number } = VIEWPORT) {
  mkdirSync(join(outDir, folder), { recursive: true });
  return async (name: string, options: { keepPointer?: boolean } = {}) => {
    if (!options.keepPointer) await page.mouse.move(2, 2);
    await restImageDone(page);
    const file = `${name}-${mode === "light" ? "hell" : "dunkel"}-${renderer === "auto" ? "webgpu" : "webgl2"}.png`;
    writeFileSync(join(outDir, folder, file), await capture(cdp, { x: 0, y: 0, ...size }));
  };
}

const VARIANTS = [["light", "auto"], ["dark", "auto"], ["light", "webgl2"], ["dark", "webgl2"]] as const;

test.describe("pictures of the inspect tools", () => {
  test.skip(outDir === "", "only when HALFCUBE_REVIEW_SHOTS is set");
  test.beforeEach(() => test.setTimeout(600_000));

  for (const [mode, renderer] of VARIANTS) {
    test(`analyses: ${mode}, ${renderer}`, async ({ app }) => {
      const { page } = app;
      const cdp = await page.context().newCDPSession(page);
      const open = (scene: Parameters<typeof openScene>[2], bodies: number) => openScene(app, cdp, scene, bodies, { mode, renderer, lang: "de" });

      await open(overhangScene(), 1);
      await look(page, [0, 0, 20], FRONT, 190);
      const menu = saver(page, cdp, "menue", mode, renderer);
      await openTool(page, "inspect", "analysis");
      await menu("01-menue");
      await page.keyboard.press("Escape");
      const access = saver(page, cdp, "zugaenglichkeit", mode, renderer);
      const id = await addAnalysis(page, "accessibility");
      await access("01-von-oben");
      await look(page, [0, 0, 20], [0.2, -0.3, 1], 190);
      await access("02-von-oben-gesehen");
      await look(page, [0, 0, 20], [1, -0.4, 0.35], 170);
      await access("03-unter-das-dach");
      await setSettings(page, id, { flip: true });
      await expect(hint(page)).toHaveAttribute("data-state", "ready");
      await look(page, [0, 0, 20], FRONT, 190);
      await access("04-umgekehrt");
      const draft = saver(page, cdp, "formschraege", mode, renderer);
      await addAnalysis(page, "draft");
      await draft("01-kragarm");

      await open(roundScene(), 3);
      await look(page, [0, 0, 5], FRONT, 230);
      const draftId = await addAnalysis(page, "draft");
      await draft("02-runde-koerper-1-grad");
      await setSettings(page, draftId, { minAngle: 30 });
      await draft("03-runde-koerper-30-grad");
      const radius = saver(page, cdp, "mindestradius", mode, renderer);
      const radiusId = await addAnalysis(page, "minRadius");
      await radius("01-grenze-10");
      await setSettings(page, radiusId, { limit: 20 });
      await radius("02-grenze-20");
      await page.getByTestId("analysis-show-place").click();
      await radius("03-stelle-zeigen");
      await look(page, [0, 0, 5], FRONT, 230);
      const env = saver(page, cdp, "umgebungskarte", mode, renderer);
      await addAnalysis(page, "environmentMap");
      await env("01-start");
      await look(page, [0, 0, 5], [-0.8, -0.5, 0.5], 230);
      await env("02-andere-kamera");
      const iso = saver(page, cdp, "isokurven", mode, renderer);
      await look(page, [0, 0, 5], FRONT, 230);
      await addAnalysis(page, "isocurves");
      await iso("01-ueber-umgebungskarte");
      await page.locator("[data-testid^='tree-eye-analysis:']").nth(2).click();
      await iso("02-allein");

      await open(massScene(), 2);
      await look(page, [25, 0, 10], FRONT, 170);
      const mass = saver(page, cdp, "schwerpunkt", mode, renderer);
      const massId = await addAnalysis(page, "centerOfMass");
      await mass("01-start");
      await setSettings(page, massId, { showInertia: true });
      await mass("02-mit-traegheit");
      await setSettings(page, massId, { showValues: false });
      await mass("03-ohne-karten");

      await open(overlapScene(), 4);
      await look(page, [20, 0, 10], FRONT, 200);
      const overlap = saver(page, cdp, "ueberlappung", mode, renderer);
      const overlapId = await addAnalysis(page, "interference");
      await overlap("01-start");
      await page.getByTestId("analysis-interference-pair").first().click();
      await overlap("02-paar-gewaehlt");
      await setSettings(page, overlapId, { showTouching: true });
      await expect(page.getByTestId("analysis-interference-touching-list")).toBeVisible();
      await overlap("03-mit-beruehrungen");
      expect(app.errors).toEqual([]);
    });

    test(`measure: ${mode}, ${renderer}`, async ({ app }) => {
      const { page } = app;
      const cdp = await page.context().newCDPSession(page);
      const shot = saver(page, cdp, "messen", mode, renderer);
      for (const lookName of ["ruler", "dimension", "leader"]) {
        await openScene(app, cdp, measureScene(), 2, { mode, renderer, lang: "de", set: { measureLook: lookName } });
        await look(page, [30, -25, 0], [0.45, -0.75, 0.6], 230);
        const click = async (p: V3) => {
          const at = await clientOf(page, p);
          await page.mouse.move(at.x, at.y, { steps: 3 });
          await page.mouse.click(at.x, at.y);
        };
        await page.getByTestId("tool-measure").click();
        await shot(`${lookName}-01-nichts`);
        await click([34, -Math.sqrt(84), 12]);
        await shot(`${lookName}-02-eine-flaeche`);
        await click([-20, 2, 9]);
        await shot(`${lookName}-03-zwei-flaechen`);
        await click([-20, -10, 20]);
        await click([30, -10, 30]);
        await shot(`${lookName}-04-ecke-und-kante`);
        await look(page, [30, -25, 0], [0.9, -0.4, 0.5], 260);
        await shot(`${lookName}-05-gedreht`);
        await page.keyboard.press("Escape");
        await look(page, [30, -25, 0], [0.45, -0.75, 0.6], 230);
        await click([-30, 3, 20]);
        await click([-30, -10, 9]);
        await shot(`${lookName}-06-winkel-mit-hinweis`);
      }
      expect(app.errors).toEqual([]);
    });
  }

  const KINDS: readonly Kind[] = ["accessibility", "draft", "minRadius", "environmentMap", "isocurves", "interference", "centerOfMass"];

  for (const [mode, renderer] of VARIANTS) {
    test(`with a section and together: ${mode}, ${renderer}`, async ({ app }) => {
      const { page } = app;
      const cdp = await page.context().newCDPSession(page);
      const shot = saver(page, cdp, "zusammen", mode, renderer);
      for (const kind of KINDS) {
        await openScene(app, cdp, overlapScene(), 4, { mode, renderer, lang: "de" });
        await look(page, [20, 0, 10], FRONT, 200);
        await addSection(page);
        await addAnalysis(page, kind);
        await shot(`schnitt-mit-${kind}`);
      }
      await openScene(app, cdp, overlapScene(), 4, { mode, renderer, lang: "de" });
      await look(page, [20, 0, 10], FRONT, 200);
      for (const kind of ["draft", "isocurves", "interference", "centerOfMass"] as const) await addAnalysis(page, kind);
      await shot("vier-auf-einmal");
      await openScene(app, cdp, floatingScene(), 2, { mode, renderer, lang: "de" });
      await look(page, [0, 0, 15], [0.8, -0.8, 0.35], 170);
      await addAnalysis(page, "accessibility");
      await saver(page, cdp, "zugaenglichkeit", mode, renderer)("05-schwebender-deckel");
      expect(app.errors).toEqual([]);
    });

    test(`mesh files: ${mode}, ${renderer}`, async ({ app, files }) => {
      const { page } = app;
      const cdp = await page.context().newCDPSession(page);
      const shot = saver(page, cdp, "netz", mode, renderer);
      await openScene(app, cdp, documentWith([], []), 0, { mode, renderer, lang: "de" });
      await look(page, [10, 15, 10], FRONT, 190);
      await openImport(page, files, writeMesh(files.path("Halterung für die Rückwand mit Verstärkungsrippen, Ausführung 12 links.stl"), stlBinary(boxTriangles([0, 0, 0], [20, 30, 40]))));
      await shot("01-fenster");
      await page.getByTestId("import-unit-in").click();
      await shot("02-einheiten");
      await page.getByTestId("import-unit-mm").click();
      await files.answerOpen(writeMesh(files.path("kaputt.obj"), "v 0 0 0\nv 1 0 null\n"));
      await page.getByTestId("import-other-file").click();
      await expect(page.getByTestId("import-error")).toBeVisible();
      await shot("03-andere-datei-kaputt");
      await files.answerOpen(writeMesh(files.path("Halterung2.stl"), stlBinary(boxTriangles([0, 0, 0], [20, 30, 40]))));
      await page.getByTestId("import-other-file").click();
      await expect(page.getByTestId("import-content")).toBeVisible();
      await runImport(page);
      await bodiesBuilt(page, 1);
      await importFile(page, files, writeMesh(files.path("kugel.stl"), stlBall(15, 3000)));
      await editLastStep(page);
      const x = page.getByTestId("mesh-import-x");
      await x.click();
      await page.keyboard.press("Control+a");
      await x.pressSequentially("-30");
      await page.getByTestId("mesh-import-ok").click();
      await bodiesBuilt(page, 2);
      await page.keyboard.press("Escape");
      await shot("04-netzkoerper");
      await openTool(page, "modify", "shell");
      const at = await clientOf(page, [15, 0, 35]);
      await page.mouse.move(at.x - 4, at.y);
      await page.mouse.click(at.x, at.y);
      await expect(page.getByTestId("status-message")).toBeVisible();
      await shot("05-abgelehnt");
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await addAnalysis(page, "meshFaceGroups");
      await shot("06-flaechengruppen");
      await openImport(page, files, writeMesh(files.path("kaputt.obj"), "v 0 0 0\nv 1 0 null\n"));
      await expect(page.getByTestId("import-error")).toBeVisible();
      await shot("07-datei-abgelehnt");
      expect(app.errors).toEqual([]);
    });
  }

  for (const mode of ["light", "dark"] as const) {
    test(`colours in all themes: ${mode}`, async ({ app }) => {
      const { page } = app;
      const cdp = await page.context().newCDPSession(page);
      for (const theme of themeKeys) {
        const shot = saver(page, cdp, "themen", mode, "auto");
        await openScene(app, cdp, overhangScene(), 1, { mode, theme, lang: "de", scale: 1 });
        await look(page, [0, 0, 20], [1, -0.6, 0.6], 190);
        for (const kind of ["accessibility", "draft", "environmentMap", "isocurves"] as const) {
          // One after the other: only one analysis colours a body at a time.
          for (const e of await entries(page)) if (e.visible) await page.getByTestId(`tree-eye-analysis:${e.id}`).dispatchEvent("click");
          await addAnalysis(page, kind);
          await shot(`${theme}-${kind}`);
        }
        await openScene(app, cdp, roundScene(), 3, { mode, theme, lang: "de", scale: 1 });
        await look(page, [0, 0, 5], FRONT, 230);
        await addAnalysis(page, "minRadius");
        await shot(`${theme}-minRadius`);
        await openScene(app, cdp, overlapScene(), 4, { mode, theme, lang: "de", scale: 1 });
        await look(page, [20, 0, 10], FRONT, 200);
        await addAnalysis(page, "interference");
        await addAnalysis(page, "centerOfMass");
        await shot(`${theme}-interference-centerOfMass`);
      }
      expect(app.errors).toEqual([]);
    });
  }

  for (const lang of ["de", "en"] as const) {
    test(`the smallest window: ${lang}`, async ({ app }) => {
      const { page } = app;
      const cdp = await page.context().newCDPSession(page);
      const size = { width: 944, height: 561 };
      const shot = saver(page, cdp, "schmal", "light", "auto", size);
      await openScene(app, cdp, overlapScene(), 4, { lang, size });
      await look(page, [20, 0, 10], FRONT, 260);
      await shot(`${lang}-01-hauptfenster`);
      const row = page.getByTestId("tool-row");
      const facts = await row.evaluate((el) => {
        const width = (e: Element) => Math.round(e.getBoundingClientRect().width * 10) / 10;
        return {
          page: document.documentElement.clientWidth,
          needed: document.documentElement.scrollWidth,
          row: el.scrollWidth,
          groups: [...el.children].map((g) => ({ name: g.getAttribute("aria-label"), width: width(g), right: Math.round(g.getBoundingClientRect().right * 10) / 10, tools: [...g.querySelectorAll("button[data-testid^='tool-']")].map((b) => `${b.getAttribute("data-testid")} ${width(b)}`) })),
        };
      });
      console.log(`WIDTH ${lang} ${JSON.stringify(facts)}`);
      for (const kind of ["interference", "minRadius"] as const) {
        await addAnalysis(page, kind);
        await shot(`${lang}-02-${kind}`);
      }
      await openTool(page, "inspect", "analysis");
      await shot(`${lang}-03-menue`);
      await page.keyboard.press("Escape");
      await page.getByTestId("tool-measure").click();
      await shot(`${lang}-04-messen`);
      expect(app.errors).toEqual([]);
    });
  }
});
