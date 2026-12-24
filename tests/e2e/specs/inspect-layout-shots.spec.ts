// Pictures of the layout of the inspect tools (the properties in the browser, the tooltips of the toolbar, the measure panels, the legends) for the design review.
// NOT part of the standing suite: it runs only when HALFCUBE_REVIEW_SHOTS is set to the target folder:
//   HALFCUBE_REVIEW_SHOTS=<folder> npm run test:e2e -- inspect-layout-shots
// Every picture is the whole window, in CSS pixels (device scale 1).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CDPSession, Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { addAnalysis, idle, look, measureScene, openScene, overlapScene, setSettings, type Kind, type V3 } from "../support/inspect.ts";
import { capture } from "../support/manual-shots.ts";
import { clientOf } from "../support/section.ts";
import { toolControl } from "../support/tools.ts";

const outDir = process.env.HALFCUBE_REVIEW_SHOTS ?? "";
const NORMAL = { width: 1280, height: 800 };
const SMALLEST = { width: 944, height: 561 };
const FRONT: V3 = [0.45, -0.75, 0.55];
const KINDS: readonly Kind[] = ["interference", "centerOfMass", "draft", "minRadius", "environmentMap", "isocurves", "accessibility", "section"];

/** Heights of the property areas: what each one needs (scrollHeight) against what it gets (clientHeight). */
function measureProperties() {
  const h = (id: string) => {
    const el = document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    return el ? [Math.round(el.clientHeight), Math.round(el.scrollHeight)] : null;
  };
  const section = document.querySelector<HTMLElement>("[data-testid=\"analysis-properties\"]");
  return { section: section ? Math.round(section.getBoundingClientRect().height) : null, rows: h("analysis-properties-rows"), hint: h("analysis-hint") };
}

function saver(page: Page, cdp: CDPSession, folder: string, size: { width: number; height: number }) {
  mkdirSync(join(outDir, folder), { recursive: true });
  return async (name: string, o: { keepPointer?: boolean } = {}) => {
    if (!o.keepPointer) await page.mouse.move(2, 2);
    await idle(page);
    await page.waitForTimeout(400);
    writeFileSync(join(outDir, folder, `${name}.png`), await capture(cdp, { x: 0, y: 0, ...size }));
  };
}

test.describe("pictures of the layout of the inspect tools", () => {
  test.skip(outDir === "", "only when HALFCUBE_REVIEW_SHOTS is set");
  test.beforeEach(() => test.setTimeout(600_000));

  for (const lang of ["de", "en"] as const) {
    for (const size of [NORMAL, SMALLEST]) {
      test(`properties ${lang} ${size.width}`, async ({ app }) => {
        const { page } = app;
        const cdp = await page.context().newCDPSession(page);
        const shot = saver(page, cdp, "eigenschaften", size);
        await openScene(app, cdp, overlapScene(), 4, { lang, scale: 1, size });
        await look(page, [20, 0, 10], FRONT, 200);
        const metrics: string[] = [];
        for (const kind of KINDS) {
          const id = await addAnalysis(page, kind);
          if (kind === "interference") await setSettings(page, id, { showTouching: true });
          await shot(`${lang}-${size.width}-${kind}`);
          metrics.push(`${lang} ${size.width} ${kind} ${JSON.stringify(await page.evaluate(measureProperties))}`);
        }
        writeFileSync(join(outDir, "eigenschaften", `masse-${lang}-${size.width}.txt`), metrics.join("\n"));
        expect(app.errors).toEqual([]);
      });
    }
  }

  for (const size of [NORMAL, SMALLEST]) {
    test(`tooltips ${size.width}`, async ({ app }) => {
      const { page } = app;
      const cdp = await page.context().newCDPSession(page);
      const shot = saver(page, cdp, "tooltips", size);
      await openScene(app, cdp, overlapScene(), 4, { lang: "de", scale: 1, size });
      for (const [group, id] of [["inspect", "analysis"], ["inspect", "measure"], ["create", "extrude"]] as const) {
        // In the smallest window a tool may stand in the menu of its group; the picture then shows its entry there.
        await (await toolControl(page, group, id)).hover();
        await page.waitForTimeout(900);
        await shot(`${size.width}-tool-${id}`, { keepPointer: true });
        if ((await page.getByTestId(`toolgroup-${group}-list`).count()) > 0) await page.keyboard.press("Escape");
      }
      expect(app.errors).toEqual([]);
    });
  }

  for (const [mode, theme] of [["light", "praezision"], ["dark", "praezision"], ["light", "kontrast"], ["dark", "kontrast"]] as const) {
    for (const lookName of ["ruler", "dimension", "leader"] as const) {
      test(`measure ${lookName} ${mode} ${theme}`, async ({ app }) => {
        const { page } = app;
        const cdp = await page.context().newCDPSession(page);
        const sizes = mode === "light" && theme === "praezision" ? [NORMAL, SMALLEST] : [NORMAL];
        for (const size of sizes) {
          const shot = saver(page, cdp, "messen", size);
          const tag = `${lookName}-${mode}-${theme}-${size.width}`;
          await openScene(app, cdp, measureScene(), 2, { mode, theme, lang: "de", scale: 1, size, set: { measureLook: lookName } });
          await look(page, [30, -25, 0], [0.45, -0.75, 0.6], 230);
          const click = async (p: V3) => {
            const at = await clientOf(page, p);
            await page.mouse.move(at.x, at.y, { steps: 3 });
            await page.mouse.click(at.x, at.y);
          };
          await page.getByTestId("tool-measure").click();
          await shot(`${tag}-01-nichts`);
          await click([34, -Math.sqrt(84), 12]);
          await shot(`${tag}-02-eine-flaeche`);
          await click([-20, 2, 9]);
          await shot(`${tag}-03-zwei-flaechen`);
          await click([-20, -10, 20]);
          await click([30, -10, 30]);
          await shot(`${tag}-04-ecke-und-kante`);
          await page.keyboard.press("Escape");
          await click([-30, 3, 20]);
          await click([-30, -10, 9]);
          await shot(`${tag}-05-winkel`);
          await page.keyboard.press("Escape");
          await click([-20, -10, 20]);
          await shot(`${tag}-06-ecke`);
        }
        expect(app.errors).toEqual([]);
      });
    }
  }

  for (const lang of ["de", "en"] as const) {
    test(`legends ${lang}`, async ({ app }) => {
      const { page } = app;
      const cdp = await page.context().newCDPSession(page);
      for (const size of [NORMAL, SMALLEST]) {
        const shot = saver(page, cdp, "legenden", size);
        await openScene(app, cdp, overlapScene(), 4, { lang, scale: 1, size });
        await look(page, [20, 0, 10], FRONT, 200);
        for (const kind of ["draft", "minRadius", "accessibility"] as const) {
          await addAnalysis(page, kind);
          await shot(`${lang}-${size.width}-${kind}`);
        }
        // Several views at once, and the measure strip on top of the legend.
        await page.evaluate(() => (window as unknown as { __halfcube: { viewport: { setLayoutKind(k: string): void } } }).__halfcube.viewport.setLayoutKind("four"));
        await page.waitForTimeout(600);
        await shot(`${lang}-${size.width}-vier-ansichten`);
        await page.evaluate(() => (window as unknown as { __halfcube: { viewport: { setLayoutKind(k: string): void } } }).__halfcube.viewport.setLayoutKind("one"));
        await page.waitForTimeout(600);
      }
      expect(app.errors).toEqual([]);
    });
  }

  test("legend and strip", async ({ app }) => {
    const { page } = app;
    const cdp = await page.context().newCDPSession(page);
    const shot = saver(page, cdp, "legenden", NORMAL);
    await openScene(app, cdp, measureScene(), 2, { lang: "de", scale: 1, set: { measureLook: "dimension" } });
    await look(page, [30, -25, 0], [0.45, -0.75, 0.6], 230);
    await addAnalysis(page, "draft");
    await page.getByTestId("tool-measure").click();
    for (const p of [[-20, -10, 20], [30, -10, 30]] as V3[]) {
      const at = await clientOf(page, p);
      await page.mouse.move(at.x, at.y, { steps: 3 });
      await page.mouse.click(at.x, at.y);
    }
    await shot("legende-und-streifen");
    expect(app.errors).toEqual([]);
  });
});
