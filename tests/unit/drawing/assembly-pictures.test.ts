// On request only: all sheets of the drawing of a cabinet corner as pictures into _build/drawing-assembly/, to look at them: numbers, a section along a dowel, a detail, a
// shortened view, an angle, a note with a line, and the parts list. Run with HALFCUBE_DRAWING_PICTURES=1.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { expect, it } from "vitest";
import { repoRoot } from "../../../config/build-info.ts";
import type { Drawing } from "../../../app/src/document/types.ts";
import { okResult } from "../commands/helpers.ts";
import { drawingModel } from "./fake-drawing-engine.ts";
import { sceneSvg } from "./scene-svg.ts";
import { FONTS } from "./sheet-helpers.ts";

it.runIf(process.env["HALFCUBE_DRAWING_PICTURES"])("draws every sheet of an assembly", { timeout: 120_000 }, async () => {
  const s = drawingModel("cabinet-corner");
  const run = async <T>(command: string, params: object) => okResult<T>(await s.commands.run(command, params));
  const { drawing } = await run<{ drawing: Drawing }>("drawing.create", { parts: true });
  const id = drawing.id, views = drawing.sheets[0]!.views;
  const of = (kind: string) => views.find((v) => v.kind === kind)!.id;
  await run("drawing.whole", { id, body: { body: "b3" }, whole: true, same: true });
  const { view } = await run<{ view: string }>("drawing.view.section", { id, view: of("top"), points: [{ u: -50, v: 40 }, { u: 250, v: 40 }] });
  await run("drawing.view.detail", { id, view, centre: { u: 0, v: 9.5 }, radius: 20 });
  await run("drawing.view.shorten", { id, view: of("left"), keep: { axis: "horizontal", low: 60, high: 60 } });
  await run("drawing.callout.add", { id, view: of("front"), spot: { kind: "edge", at: { body: "b1" }, edge: "f1:edge:front-left" }, share: 0.8, text: "Kante furniert", to: { x: -14, y: -10 } });
  const out = join(repoRoot, "_build", "drawing-assembly");
  mkdirSync(out, { recursive: true });
  const sheets = await s.service.allSheets(id);
  const browser = await chromium.launch({ headless: true, channel: "msedge" });
  try {
    const page = await browser.newPage();
    for (const [i, scene] of sheets.flatMap((x) => x.pages).entries()) {
      const svg = sceneSvg(scene, FONTS.regular, 4);
      await page.setViewportSize({ width: Math.ceil(scene.width * 4), height: Math.ceil(scene.height * 4) });
      await page.setContent(`<style>body{margin:0}</style>${svg}`);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: join(out, `sheet-${i + 1}.png`) });
      writeFileSync(join(out, `sheet-${i + 1}.json`), JSON.stringify(scene.warnings, null, 1));
    }
  } finally {
    await browser.close();
  }
  expect(sheets.map((x) => x.problem)).toEqual(sheets.map(() => undefined));
});
