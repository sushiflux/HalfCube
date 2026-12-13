// Captures the figures of the inspect chapters of the user manual (docs/handbuch/de and docs/handbuch/en, folder "bilder"): chapter 13.5 to 13.14
// (measure, section, find overlap, centre of mass, draft angle, minimum radius, isocurves, environment map, accessibility, mesh face groups),
// 9.51 (insert mesh) and 14.7 (the tab "3D view").
// Runs only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder):
//   HALFCUBE_MANUAL_SHOTS=1 npm run test:e2e -- manual-screenshots-inspect
// The program is the suite's Electron program (inactive window on the secondary monitor); the figures are captured through the DevTools
// protocol at 1280 x 800 CSS pixels and scale 2, theme "Präzision", light, the program in the language of the manual, made-up demo
// parts only (the scenes of tests/e2e/support/inspect.ts with the names of the language of the manual).
import type { Locator } from "@playwright/test";
import { expect, test } from "../support/files.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { serializeDocument } from "../../../app/src/document/validate.ts";
import { addAnalysis, bodiesBuilt, boxTriangles, documentWith, hint, look, massScene, measureScene, overhangScene, overlapScene, roundScene, stlBinary, withoutOrigin, writeMesh, type V3 } from "../support/inspect.ts";
import {
  around, capture, clearMarks, figureRunner, frame, languages, manualDisabled, openMain, pointerAway, restImageDone, saver, settle, type Lang, type Rect,
} from "../support/manual-shots.ts";
import { addSection, clientOf, sectionScene } from "../support/section.ts";

const FRONT: V3 = [0.45, -0.75, 0.55];

/** The names of the made-up scenes in the language of the manual. */
const NAMES: Record<Lang, Record<string, string>> = {
  de: { Part: "Teil", Box: "Schachtel", Lid: "Deckel", Pin: "Stift", Stop: "Anschlag", Bracket: "Halterung", Plate: "Platte", Cube: "Würfel", Block: "Block", Ball: "Kugel", Ring: "Ring", Post: "Pfosten", Outline: "Umriss", Hole: "Bohrung", Cavity: "Hohlraum", Second: "Zweiter", Wall: "Wand", Roof: "Dach" },
  en: {},
};

/** A scene document with the names of its component, bodies and steps in the language of the manual (the scenes are written with English names). */
function localised(doc: HalfCubeDocument, lang: Lang): HalfCubeDocument {
  const names = NAMES[lang];
  const rename = (name: string): string => names[name] ?? name;
  return {
    ...doc,
    components: doc.components.map((c) => ({ ...c, name: rename(c.name), bodies: c.bodies.map((b) => ({ ...b, name: rename(b.name) })) })),
    timeline: doc.timeline.map((f) => ({ ...f, name: rename(f.name) })) as HalfCubeDocument["timeline"],
  };
}

/** The triangles of an upright cylinder (radius, height) with 24 segments, the sides smooth and two caps. */
function cylinderTriangles(centre: [number, number], radius: number, height: number): [V3, V3, V3][] {
  const out: [V3, V3, V3][] = [];
  const n = 24;
  const rim = (i: number, z: number): V3 => [centre[0] + radius * Math.cos((2 * Math.PI * i) / n), centre[1] + radius * Math.sin((2 * Math.PI * i) / n), z];
  for (let i = 0; i < n; i++) {
    const a = rim(i, 0), b = rim(i + 1, 0), c = rim(i + 1, height), d = rim(i, height);
    out.push([a, b, c], [a, c, d]);
    out.push([[centre[0], centre[1], 0], b, a]);
    out.push([[centre[0], centre[1], height], d, c]);
  }
  return out;
}

test.describe("manual figures: inspect", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(900_000);

  for (const lang of languages) {
    test(`figures of the inspect chapters (${lang})`, async ({ app, files }) => {
      const { page } = app;
      const save = saver(lang);
      const figures = figureRunner();
      const only = process.env.HALFCUBE_MANUAL_ONLY?.split(",").filter((s) => s !== "");
      const cdp = await page.context().newCDPSession(page);
      await page.emulateMedia({ reducedMotion: "reduce" });
      const run = (name: string, work: () => Promise<void>) => (only && !only.includes(name) ? Promise.resolve() : figures.run(name, work));

      const openDocument = async (doc: HalfCubeDocument, bodies: number, options: Parameters<typeof openMain>[4] = {}) => {
        await openMain(app, cdp, lang, "", { doc: serializeDocument(localised(doc, lang)), rest: true, ...options });
        await bodiesBuilt(page, bodies);
      };
      const viewBox = async (): Promise<Rect> => (await page.getByTestId("viewport-host").boundingBox())!;
      /** The whole 3D view. */
      const shootView = async (name: string): Promise<void> => {
        await pointerAway(page);
        await restImageDone(page);
        save(name, await capture(cdp, await viewBox()));
      };
      /** The browser (with the properties) and the 3D view side by side. */
      const shootWork = async (name: string): Promise<void> => {
        await pointerAway(page);
        await restImageDone(page);
        const tree = (await page.getByTestId("browser-tree").boundingBox())!;
        const view = await viewBox();
        const top = Math.min(tree.y, view.y);
        save(name, await capture(cdp, { x: tree.x, y: top, width: view.x + view.width - tree.x, height: Math.max(tree.height, view.height) }));
      };
      const ready = async (analysisId?: string) => {
        if (analysisId !== undefined) await expect(hint(page)).toHaveAttribute("data-state", "ready", { timeout: 30_000 });
        await restImageDone(page);
      };
      const clickWorld = async (p: V3) => {
        const at = await clientOf(page, p);
        await page.mouse.move(at.x, at.y, { steps: 3 });
        await page.mouse.click(at.x, at.y);
      };
      const measureLook = async (kind: "ruler" | "dimension" | "leader", name: string) => {
        await openDocument(measureScene(), 2, { set: { measureLook: kind } });
        await look(page, [30, -25, 0], [0.45, -0.75, 0.6], 300);
        await withoutOrigin(page);
        await page.getByTestId("tool-measure").click();
        await clickWorld([34, -Math.sqrt(84), 12]);
        await clickWorld([-20, 2, 9]);
        await shootView(name);
      };
      const legend = (): Locator => page.getByTestId("analysis-legend");

      try {
        // Chapter 13.1: the analysis menu with its three groups.
        await run("analyse-menue", async () => {
          await openDocument(overhangScene(), 1);
          await look(page, [0, 0, 20], FRONT, 190);
          await page.getByTestId("tool-analysis").click();
          const menu = page.getByTestId("analysis-kind-menu");
          await expect(menu).toBeVisible();
          await settle(page);
          await pointerAway(page);
          save("analyse-menue", await around(cdp, menu, 1));
        });

        // Chapter 13.5: measure with two picks, in the three looks.
        await run("messen-lineal", () => measureLook("ruler", "messen-lineal"));
        await run("messen-bemassung", () => measureLook("dimension", "messen-bemassung"));
        await run("messen-karte", () => measureLook("leader", "messen-karte"));

        // Chapter 13.6: the section with the arrow of its plane and the closed cut faces.
        await run("analyse-schnitt", async () => {
          await openDocument(sectionScene(), 3);
          await look(page, [10, 0, 15], [0.5, -0.8, 0.45], 190);
          await addSection(page);
          // The pointer on the hollow arrow (towards the hidden side): the value stands at its tip, and the arrow in use is the heavier one.
          const middle = await clientOf(page, [10, 0, 20]), front = await clientOf(page, [10, -5, 20]);
          const length = Math.hypot(front.x - middle.x, front.y - middle.y);
          await page.mouse.move(middle.x + ((front.x - middle.x) / length) * 70, middle.y + ((front.y - middle.y) / length) * 70, { steps: 3 });
          await expect(page.getByTestId("section-value")).toBeVisible();
          // Not shootView: it takes the pointer away, and with it the value.
          await restImageDone(page);
          save("analyse-schnitt", await capture(cdp, await viewBox()));
        });

        // Chapter 13.7: find overlap, a pair chosen in the list, hatched in the view.
        await run("analyse-ueberlappung", async () => {
          await openDocument(overlapScene(), 4);
          // A window of 920 px: the browser then holds its rows and the properties of this analysis without scrolling.
          await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 920, deviceScaleFactor: 2, mobile: false });
          await look(page, [20, 0, 10], FRONT, 200);
          // The component is closed first, so its rows do not push the row of the new analysis out of sight.
          await page.getByTestId("tree-row-component:root").locator("button").first().click();
          await addAnalysis(page, "interference");
          await page.getByTestId("analysis-interference-pair").first().click();
          await ready();
          await shootWork("analyse-ueberlappung");
        });

        // Chapter 13.8: centre of mass with the card of values at its mark.
        await run("analyse-schwerpunkt", async () => {
          await openDocument(massScene(), 2);
          await look(page, [25, 0, 10], FRONT, 170);
          await addAnalysis(page, "centerOfMass");
          await ready();
          await shootView("analyse-schwerpunkt");
        });

        // Chapter 13.9: draft angle with the arrow of the pull direction and the colour bar.
        await run("analyse-formschraege", async () => {
          await openDocument(overhangScene(), 1);
          await look(page, [0, 0, 25], FRONT, 270);
          await addAnalysis(page, "draft");
          await ready();
          await frame(page, legend(), 3);
          await shootView("analyse-formschraege");
        });

        // Chapter 13.10: minimum radius with the ring at the tightest place.
        await run("analyse-mindestradius", async () => {
          await openDocument(roundScene(), 3);
          await look(page, [0, 0, 5], FRONT, 230);
          await addAnalysis(page, "minRadius");
          await ready();
          await shootView("analyse-mindestradius");
        });

        // Chapter 13.11: isocurves.
        await run("analyse-isokurven", async () => {
          await openDocument(roundScene(), 3);
          await look(page, [0, 0, 5], FRONT, 230);
          await addAnalysis(page, "isocurves");
          await ready();
          await shootView("analyse-isokurven");
        });

        // Chapter 13.12: environment map.
        await run("analyse-umgebungskarte", async () => {
          await openDocument(roundScene(), 3);
          await look(page, [0, 0, 5], FRONT, 230);
          await addAnalysis(page, "environmentMap");
          await ready();
          await shootView("analyse-umgebungskarte");
        });

        // Chapter 13.13: accessibility from above, with the arrow and the colour bar; the roof hides the left half of the plate.
        await run("analyse-zugaenglichkeit", async () => {
          await openDocument(overhangScene(), 1);
          await look(page, [0, 0, 20], [0.2, -0.45, 1], 270);
          await addAnalysis(page, "accessibility");
          await ready();
          await frame(page, legend(), 3);
          await shootView("analyse-zugaenglichkeit");
        });

        // Chapter 9.51: the dialog "Insert mesh" with a file name, content, unit and size.
        await run("netz-dialog", async () => {
          await openDocument(documentWith([], []), 0);
          await look(page, [-25, 15, 10], FRONT, 200);
          await files.answerOpen(writeMesh(files.path(lang === "de" ? "Halterung.stl" : "bracket.stl"), stlBinary(boxTriangles([0, 0, 0], [20, 30, 40]))));
          await page.getByTestId("tool-meshImport").click();
          const dialog = page.getByTestId("mesh-import-dialog");
          await expect(dialog).toBeVisible();
          await expect(page.getByTestId("mesh-import-size")).not.toBeEmpty();
          // The first field has the focus and shows its hint; the figure shows the dialog at rest.
          await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
          await expect(page.getByRole("tooltip")).toHaveCount(0);
          await settle(page);
          await restImageDone(page);
          await pointerAway(page);
          // The dialog with the preview of the mesh beside it.
          const box = (await dialog.boundingBox())!;
          const view = await viewBox();
          save("netz-dialog", await capture(cdp, { x: view.x, y: view.y, width: Math.min(view.width, 1000), height: box.y + box.height + 16 - view.y }));
        });

        // Chapter 9.51: a mesh body in the view and its tag "Mesh body" in the browser; then the face groups with their numbers (13.14).
        await run("netz-koerper", async () => {
          await openDocument(documentWith([], []), 0);
          await look(page, [10, 15, 10], FRONT, 190);
          await files.answerOpen(writeMesh(files.path(lang === "de" ? "Halterung.stl" : "bracket.stl"), stlBinary(boxTriangles([0, 0, 0], [20, 30, 40]))));
          await page.getByTestId("tool-meshImport").click();
          await expect(page.getByTestId("mesh-import-dialog")).toBeVisible();
          await page.getByTestId("mesh-import-ok").click();
          await bodiesBuilt(page, 1);
          await files.answerOpen(writeMesh(files.path(lang === "de" ? "Rolle.stl" : "roller.stl"), stlBinary(cylinderTriangles([0, 0], 12, 30))));
          await page.getByTestId("tool-meshImport").click();
          await expect(page.getByTestId("mesh-import-dialog")).toBeVisible();
          const x = page.getByTestId("mesh-import-x");
          await x.click();
          await page.keyboard.press("Control+a");
          await x.pressSequentially("-30");
          await page.getByTestId("mesh-import-ok").click();
          await bodiesBuilt(page, 2);
          await page.keyboard.press("Escape");
          await look(page, [-5, 15, 15], FRONT, 170);
          await expect(page.getByTestId("mesh-body-tag").first()).toBeVisible();
          await shootWork("netz-koerper");
          await addAnalysis(page, "meshFaceGroups");
          await ready();
          await shootView("analyse-netzgruppen");
        });

        // Chapter 14.7: the tab "3D view" with the row "Measure: look".
        await run("einstellungen-3d-ansicht", async () => {
          await openMain(app, cdp, lang, "settings=view");
          const dialog = page.getByRole("dialog").first();
          await expect(dialog).toBeVisible({ timeout: 30_000 });
          await settle(page);
          await pointerAway(page);
          // The tab is taller than the dialog: the dialog is scrolled to the row.
          await page.getByTestId("setting-measure-look").scrollIntoViewIfNeeded();
          await settle(page);
          await frame(page, page.getByTestId("setting-measure-look"), 2);
          save("einstellungen-3d-ansicht", await around(cdp, dialog, 14));
          await clearMarks(page);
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
