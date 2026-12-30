// On request only: writes the sheets of the stored models as SVG and PDF into _build/drawing-scenes/, to look at them. Run with HALFCUBE_DRAWING_PICTURES=1.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { repoRoot } from "../../../config/build-info.ts";
import { writeSheetPdf } from "../../../app/src/drawing/pdf/write.ts";
import { buildScene } from "../../../app/src/drawing/scene.ts";
import { FONTS, WORKTOP_NAMES, namerOf, storedSheet, worktopAsShown } from "./sheet-helpers.ts";
import { sceneSvg } from "./scene-svg.ts";

it.runIf(process.env["HALFCUBE_DRAWING_PICTURES"] === "1")("writes the pictures", () => {
  const folder = join(repoRoot, "_build", "drawing-scenes");
  mkdirSync(folder, { recursive: true });
  const sheets = [
    ["worktop", "base"], ["worktop", "chain"], ["worktop", "table"], ["bracket", "base"], ["bracket", "chain"], ["small-table", "base"],
  ] as const;
  for (const [model, way] of sheets) {
    const { input } = storedSheet(model, way, model === "worktop" ? worktopAsShown : undefined);
    const scene = buildScene(model === "worktop" ? { ...input, openingName: namerOf(model, WORKTOP_NAMES) } : input);
    writeFileSync(join(folder, `${model}-${way}.svg`), sceneSvg(scene, FONTS.regular));
    expect(scene.pending).toBe(false);
    if (way === "base") writeFileSync(join(folder, `${model}-${way}.pdf`), writeSheetPdf({ scene, title: model, fonts: FONTS, picture: () => undefined }).bytes);
  }
});
