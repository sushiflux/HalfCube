// Pictures of the section for the design review. NOT part of the standing suite: it runs only when HALFCUBE_REVIEW_SHOTS is set to the target folder:
//   HALFCUBE_REVIEW_SHOTS=<folder> npm run test:e2e -- section-shots
// The pictures are captured at 1280 x 800 CSS pixels and device scale 2 in light and dark, on the program's own 3D backend and on the WebGL 2 fallback.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "../support/fixtures.ts";
import { capture, restImageDone, VIEWPORT } from "../support/manual-shots.ts";
import { addSection, openWithScene, sectionScene, type Hooks, type SectionViewport } from "../support/section.ts";

const outDir = process.env.HALFCUBE_REVIEW_SHOTS ?? "";
const whole = { x: 0, y: 0, width: VIEWPORT.width, height: VIEWPORT.height };

test.describe("pictures of the section", () => {
  test.skip(outDir === "", "only when HALFCUBE_REVIEW_SHOTS is set");

  for (const [mode, renderer] of [["light", "auto"], ["dark", "auto"], ["light", "webgl2"], ["dark", "webgl2"]] as const) {
    test(`${mode}, ${renderer}`, async ({ app }) => {
      test.setTimeout(600_000);
      const { page } = app;
      page.setDefaultTimeout(30_000);
      const cdp = await page.context().newCDPSession(page);
      mkdirSync(outDir, { recursive: true });
      await openWithScene(app, cdp, sectionScene(), 3, { renderer, mode, lang: "de" });
      const shot = async (name: string) => {
        await page.mouse.move(2, 2);
        await restImageDone(page);
        writeFileSync(join(outDir, `${name}-${mode === "light" ? "hell" : "dunkel"}-${renderer === "auto" ? "webgpu" : "webgl2"}.png`), await capture(cdp, whole));
      };
      const set = (name: keyof SectionViewport | "setSelection" | "setHover", ...args: unknown[]) =>
        page.evaluate(([n, a]) => ((window as unknown as Hooks).__halfcube.viewport as unknown as Record<string, (...x: unknown[]) => unknown>)[n]!(...a) as undefined, [name as string, args] as const);
      const run = async (patch: Record<string, unknown>) => {
        const ok = await page.evaluate(async (settings) => {
          const { model } = (window as unknown as Hooks).__halfcube;
          const entry = model.document.getSnapshot().analyses!.find((a) => a.kind === "section")!;
          return (await model.commands.run("analysis.setSettings", { id: entry.id, settings })).ok;
        }, patch);
        expect(ok).toBe(true);
      };

      await addSection(page);
      await expect(page.getByTestId("analysis-section-area")).toHaveAttribute("data-state", "ready", { timeout: 20_000 });
      await shot("01-schnitt");
      await run({ flip: true });
      await shot("02-andere-seite");
      await run({ flip: false, offset: -7 });
      await shot("03-versetzt");
      await run({ offset: 0, showCap: false });
      await shot("04-ohne-deckel");
      await run({ showCap: true });
      await set("setBodyOpacity", "b1", 0.4);
      await shot("05-durchsichtig");
      await set("setBodyOpacity", "b1", 1);
      await set("setSelection", [{ kind: "body", bodyId: "b1" }]);
      await set("setHover", { kind: "body", bodyId: "b2" });
      await shot("13-auswahl");
      await set("setSelection", []);
      await set("setHover", null);
      for (const style of ["shaded", "shadedHidden", "wireframe", "wireframeHidden", "wireframeVisible"]) {
        await set("setDisplayStyle", style);
        await shot(`06-stil-${style}`);
      }
      await set("setDisplayStyle", "shadedEdges");
      await set("setSeeThrough", true);
      await shot("07-durchblick");
      await set("setSeeThrough", false);
      await set("setProjection", "orthographic", false);
      await shot("08-orthografisch");
      await set("setProjection", "perspective", false);
      await set("setGraphics", { ambientOcclusion: true, reflections: true, groundShadow: true, environment: true, restSamples: 16 });
      await shot("09-grafik");
      await run({ plane: { kind: "originPlane", plane: "xy" }, offset: 12 });
      await shot("10-waagerecht");
      await page.getByTestId("nav-views").click();
      await page.getByTestId("nav-layout-four").click();
      await expect(page.getByTestId("view-section-0")).toBeVisible();
      await page.getByTestId("view-section-1").click();
      await shot("11-vier-ansichten");
      await page.getByTestId("view-section-1").click();
      await shot("12-vier-ansichten-alle");
      expect(app.errors).toEqual([]);
    });
  }
});
