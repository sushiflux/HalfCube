// Screenshots of the extended construction tools and the coordinate system for the design review. NOT part of the standing suite: it runs only when
// HALFCUBE_REVIEW_SHOTS is set to the target folder:
//   HALFCUBE_REVIEW_SHOTS=<folder> npm run test:e2e -- construction-review-shots
// HALFCUBE_REVIEW_FIGS is a regular expression over the figure names ("02 two curves"): only the figures that match run.
// The program is the suite's Electron program (inactive window on the secondary monitor); the pictures are captured through the DevTools protocol at
// 1280 x 800 CSS pixels and device scale 2, theme "Praezision", in German (light and dark, on the program's own 3D backend and on the WebGL 2 fallback)
// and once in English (light). The name of a file carries the language, the mode and the backend that drew it.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CDPSession, Page } from "@playwright/test";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { capture, figureRunner, openMain as openShotsMain, settle, VIEWPORT, type Rect } from "../support/manual-shots.ts";
import { mm, must, openFromMenu } from "../support/block4.ts";
import { clientNow } from "../support/faces.ts";
import {
  acrossPoints,
  apartPoints,
  boxEdge,
  buildScene,
  circlePoints,
  clickThe,
  confirm,
  curveOf,
  CYL,
  cylinderRim,
  edgeOf,
  frameFree,
  makeSystem,
  readyToConfirm,
  rimOf,
  startTool,
  startSystem,
  uprightPoints,
  TOOLS,
  type Method,
  type V3,
} from "../support/construction-more.ts";
import { PLANS } from "../support/construction-plans.ts";

const requested = process.env.HALFCUBE_REVIEW_SHOTS;
const outDir = requested ?? "";
const only = process.env.HALFCUBE_REVIEW_FIGS ? new RegExp(process.env.HALFCUBE_REVIEW_FIGS) : null;

type Mode = "light" | "dark";
type Lang = "de" | "en";
type Backend = "auto" | "webgl2";

const whole: Rect = { x: 0, y: 0, width: VIEWPORT.width, height: VIEWPORT.height };
const ORIGIN: V3 = [CYL.x, CYL.y, CYL.h];

async function backendOf(page: Page): Promise<string> {
  const info = await page.evaluate(() => (window as unknown as { __halfcube: { viewport: { backend: unknown } } }).__halfcube.viewport.backend);
  return (info as { backend?: string }).backend ?? JSON.stringify(info);
}

async function pointerOn(page: Page, p: V3): Promise<void> {
  const a = await clientNow(page, p);
  await page.mouse.move(a.x, a.y, { steps: 5 });
  await settle(page);
}

test.describe("design review pictures of the extended construction tools and the coordinate system", () => {
  test.skip(requested === undefined || requested === "", "only when HALFCUBE_REVIEW_SHOTS is set");
  test.setTimeout(1_800_000);

  for (const [lang, mode, backend] of [
    ["de", "light", "auto"],
    ["de", "dark", "auto"],
    ["de", "light", "webgl2"],
    ["de", "dark", "webgl2"],
    ["en", "light", "auto"],
  ] as const satisfies readonly (readonly [Lang, Mode, Backend])[]) {
    test(`pictures (${lang}, ${mode}, ${backend})`, async ({ app }) => {
      const figures = figureRunner();
      const cdp: CDPSession = await app.page.context().newCDPSession(app.page);
      await app.page.emulateMedia({ reducedMotion: "reduce" });
      mkdirSync(outDir, { recursive: true });
      const page = app.page;
      await openShotsMain(app, cdp, lang, backend === "webgl2" ? "renderer=webgl2" : "", { mode });
      await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
      await expect.poll(() => page.evaluate(() => Boolean((window as unknown as { __halfcube?: { viewport?: unknown } }).__halfcube?.viewport)), { timeout: 30_000 }).toBe(true);
      const drawn = await backendOf(page);
      test.info().annotations.push({ type: "backend", description: `${lang} ${mode} ${backend}: ${drawn}` });
      const tag = `${lang}-${mode === "light" ? "hell" : "dunkel"}-${drawn.replace(/[^a-z0-9]/gi, "")}`;
      const save = (name: string, body: Buffer) => writeFileSync(join(outDir, `${name}-${tag}.png`), body);
      const fig = async (name: string, work: () => Promise<void>) => {
        if (only && !only.test(name)) return;
        await figures.run(name, work);
      };
      const shot = async (name: string): Promise<void> => {
        await page.mouse.move(2, 2);
        await settle(page);
        save(name, await capture(cdp, whole));
      };
      const scene = await buildScene(page);
      await page.mouse.move(2, 2);
      await settle(page);

      await fig("01 menu", async () => {
        await page.getByTestId("toolgroup-construct-menu").click();
        await expect(page.getByTestId("toolgroup-construct-list")).toBeVisible();
        await shot("01-menue-konstruktion");
        await page.keyboard.press("Escape");
      });

      await fig("02 two curves", async () => {
        await startTool(page, "twoCurves");
        await frameFree(page);
        await clickThe(page, curveOf(scene, scene.circle), circlePoints());
        await clickThe(page, curveOf(scene, scene.across), acrossPoints());
        await readyToConfirm(page);
        await shot("02a-zwei-kurven-schnittpunkt-1");
        await page.getByTestId("construction-which").getByTestId("browse-next").click();
        await expect(page.getByTestId("construction-which").getByTestId("browse-position").locator('span[aria-hidden="true"]:not([data-reserve])')).toHaveText(lang === "de" ? "2 von 2" : "2 of 2");
        await readyToConfirm(page);
        await shot("02b-zwei-kurven-schnittpunkt-2");
        await page.getByTestId("construction-curve2-clear").click();
        await clickThe(page, curveOf(scene, scene.upright), uprightPoints());
        await readyToConfirm(page);
        await shot("02c-zwei-kurven-ein-schnittpunkt");
        await page.getByTestId("construction-curve2-clear").click();
        await clickThe(page, curveOf(scene, scene.apart), apartPoints());
        await expect(page.getByTestId("construction-failure")).toBeVisible();
        await shot("02d-zwei-kurven-keiner");
        await page.getByTestId("construction-cancel").click();
      });

      await fig("03 curve and plane", async () => {
        const level = await must(page, "constructionPlane.create", { kind: "offset", plane: { kind: "originPlane", plane: "yz" }, distance: mm(CYL.x) });
        await startTool(page, "curvePlane");
        await frameFree(page);
        await clickThe(page, rimOf(scene), cylinderRim());
        const candidates: V3[] = [];
        for (let y = 8; y <= 70; y += 6) for (let z = 4; z <= 40; z += 4) candidates.push([CYL.x, y, z]);
        await clickThe(page, { kind: "construction", step: level.feature as string }, candidates);
        await readyToConfirm(page);
        await shot("03a-kurve-ebene-schnittpunkt-1");
        await page.getByTestId("construction-which").getByTestId("browse-next").click();
        await readyToConfirm(page);
        await shot("03b-kurve-ebene-schnittpunkt-2");
        await page.getByTestId("construction-cancel").click();
      });

      await fig("04 normal to curve warning", async () => {
        await startTool(page, "normalToCurve");
        await frameFree(page);
        await clickThe(page, edgeOf(scene, "top-front"), boxEdge.topFront());
        await clickThe(page, rimOf(scene), cylinderRim());
        await readyToConfirm(page);
        await expect(page.getByTestId("construction-warning")).toBeVisible();
        await shot("04-normal-zur-kurve-hinweis");
        await confirm(page);
        await shot("04b-normal-zur-kurve-gebaut-markiert");
      });

      await fig("05 the dialogs of the tools", async () => {
        for (const [name, method] of [
          ["05a-ebene-tangential", "tangent"],
          ["05b-ebene-zwei-geraden", "twoLines"],
          ["05c-achse-zwei-ebenen", "twoPlanes"],
          ["05d-punkt-mittelpunkt", "at"],
          ["05e-punkt-drei-ebenen", "threePlanes"],
          ["05f-punkt-entlang-pfad", "pointAlongPath"],
        ] as const satisfies readonly (readonly [string, Method])[]) {
          await startTool(page, method);
          await frameFree(page);
          await PLANS[method].click(page, scene);
          await readyToConfirm(page);
          await shot(name);
          await page.getByTestId("construction-cancel").click();
          await expect(page.getByTestId("construction-dialog")).toHaveCount(0);
        }
      });

      await fig("06 coordinate system", async () => {
        await startSystem(page);
        await frameFree(page);
        await shot("06a-koordinatensystem-dialog-leer");
        await clickThe(page, rimOf(scene), cylinderRim());
        await clickThe(page, edgeOf(scene, "top-front"), boxEdge.topFront());
        await shot("06b-koordinatensystem-dialog-halb");
        await page.getByTestId("coordinate-system-cancel").click();
        await expect(page.getByTestId("coordinate-system-dialog")).toHaveCount(0);

        const id = await makeSystem(page, scene);
        await frameFree(page);
        await shot("06c-koordinatensystem-ruhe");
        await pointerOn(page, [ORIGIN[0] + 20, ORIGIN[1], ORIGIN[2]]);
        save("06d-koordinatensystem-ueber-achse", await capture(cdp, whole));
        await page.mouse.down();
        await page.mouse.up();
        await shot("06e-koordinatensystem-achse-gewaehlt");
        await pointerOn(page, [ORIGIN[0] + 14, ORIGIN[1], ORIGIN[2] + 14]);
        save("06f-koordinatensystem-ebene-unter-zeiger", await capture(cdp, whole));
        await page.mouse.move(2, 2);
        await page.evaluate((step) => (window as unknown as { __halfcube: { viewport: { setSelection(refs: unknown[]): void } } }).__halfcube.viewport.setSelection([{ kind: "construction", stepId: step }]), id);
        await shot("06g-koordinatensystem-ganzes-gewaehlt");
        await page.evaluate(() => (window as unknown as { __halfcube: { viewport: { setSelection(refs: unknown[]): void } } }).__halfcube.viewport.setSelection([]));
        // The tree with the parts of the system.
        const folder = page.getByTestId("tree-row-folder:construction");
        if ((await folder.getAttribute("aria-expanded")) === "false") await folder.click();
        await page.getByTestId(`tree-row-datum:${id}`).getByRole("button").first().click();
        await shot("06h-koordinatensystem-baum-mit-teilen");
        // The choice of a sketch plane: the planes of the system are asked for.
        await page.getByTestId("tool-sketch").click();
        await shot("06i-skizzenebene-waehlen-mit-koordinatensystem");
        await page.keyboard.press("Escape");
        await expect(page.getByTestId("finish-sketch")).toHaveCount(0);
      });

      await fig("07 plane at an angle next to a system", async () => {
        await page.evaluate(() => (window as unknown as { __halfcube: { viewport: { setSelection(refs: unknown[]): void } } }).__halfcube.viewport.setSelection([]));
        await openFromMenu(page, "construct", "constructionPlane-angle");
        await expect(page.getByTestId("construction-dialog")).toBeVisible();
        await frameFree(page);
        await shot("07a-ebene-unter-winkel-ebene-waehlen");
        await page.getByTestId("construction-cancel").click();
      });

      await fig("08 everything built", async () => {
        // Every one of the twelve tools made once: the tree and the timeline with their symbols.
        for (const method of Object.keys(TOOLS) as Method[]) {
          await startTool(page, method);
          await frameFree(page);
          await PLANS[method].click(page, scene);
          await confirm(page);
        }
        await frameFree(page);
        const folder = page.getByTestId("tree-row-folder:construction");
        if ((await folder.getAttribute("aria-expanded")) === "false") await folder.click();
        await shot("08-alle-werkzeuge-gebaut-baum-und-zeitleiste");
      });

      figures.finish();
      expect(app.errors).toEqual([]);
    });
  }
});

export type { AppUnderTest };
