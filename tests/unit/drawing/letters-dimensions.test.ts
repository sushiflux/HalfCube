// The letters of sections and details on a whole sheet: 1 mm clear of every line and word that is drawn there, the dimensions with their numbers included. The letters
// give way, the dimensions stay where they are. The distances are worked out here, not with what the program uses to look for a place.
import { describe, expect, it } from "vitest";
import type { DrawingSheet, DrawingView } from "../../../app/src/document/types.ts";
import { textBoxOf } from "../../../app/src/drawing/clear.ts";
import { frameOf } from "../../../app/src/drawing/frames.ts";
import { buildScene } from "../../../app/src/drawing/scene.ts";
import { cutThrough } from "../../../app/src/drawing/section.ts";
import type { SceneBox, SceneMark, SheetScene } from "../../../app/src/drawing/types.ts";
import { inputFor, measure, storedSheet } from "./sheet-helpers.ts";

const { sheet, input } = storedSheet("cabinet-corner");
const plain = buildScene(input);
const top = sheet.views.find((v) => v.kind === "top")!, front = sheet.views.find((v) => v.kind === "front")!;
const same = { shown: [], omitted: [], sight: [] };

/** How far a box is from another one; 0 where they touch. */
const apart = (a: SceneBox, b: SceneBox): number => Math.hypot(Math.max(a.x - b.x - b.width, b.x - a.x - a.width, 0), Math.max(a.y - b.y - b.height, b.y - a.y - a.height, 0));

/** The nearest thing to a letter: straight lines cut into short pieces, words as their boxes. */
function clearOf(letter: SceneBox, marks: readonly SceneMark[]): number {
  let least = Infinity;
  for (const m of marks) {
    if (m.kind === "text") least = Math.min(least, apart(letter, textBoxOf(m, measure)));
    if (m.kind !== "stroke") continue;
    for (const c of m.curves) {
      if (c.kind !== "line") continue;
      for (let i = 0; i <= 400; i++) least = Math.min(least, apart(letter, { x: c.start.x + ((c.end.x - c.start.x) * i) / 400, y: c.start.y + ((c.end.y - c.start.y) * i) / 400, width: 0, height: 0 }));
    }
  }
  return least;
}

/** The letters as they are drawn: capitals, which stand on their base line with nothing below it. */
const letterBoxes = (scene: SheetScene): SceneBox[] =>
  scene.marks.flatMap((m) => (m.kind === "text" && (m.owner.kind === "cutLine" || m.owner.kind === "detailCircle") ? [{ ...textBoxOf(m, measure), height: m.height }] : []));
/** Every letter of the sheet with how far it is from the views and the dimensions. */
const letters = (scene: SheetScene): number[] => {
  const others = scene.marks.filter((m) => ["line", "view", "dimension"].includes(m.owner.kind));
  return letterBoxes(scene).map((box) => clearOf(box, others));
};
const withView = (view: DrawingView): SheetScene => {
  const next: DrawingSheet = { ...sheet, views: [...sheet.views, view] };
  return buildScene(inputFor("cabinet-corner", next));
};

describe("letters beside dimensions", () => {
  const boxes = { top: frameOf(input, plain, top.id)!.box, front: frameOf(input, plain, front.id)!.box };

  it.each(["A", "AA", "WW"])("the letter %s of a cutting line keeps clear, wherever the line lies", (letter) => {
    const bad: unknown[] = [];
    for (const [view, box] of [[top, boxes.top], [front, boxes.front]] as const)
      for (let i = 1; i < 20; i++)
        for (const points of [
          [{ u: -50, v: (box.maxV * i) / 20 }, { u: 260, v: (box.maxV * i) / 20 }],
          [{ u: (box.maxU * i) / 20, v: -50 }, { u: (box.maxU * i) / 20, v: 260 }],
          [{ u: -50, v: (box.maxV * i) / 20 }, { u: 95, v: (box.maxV * i) / 20 }, { u: 95, v: (box.maxV * i) / 20 + 35 }, { u: 260, v: (box.maxV * i) / 20 + 35 }],
        ])
          for (const flip of [false, true]) {
            const cut = cutThrough(points, box);
            if (!cut) continue;
            const scene = withView({ ...same, id: "cut", kind: "section", from: view.id, letter, cut: { ...cut, ...(flip ? { flip } : {}) } });
            const said = scene.warnings.some((w) => w.kind === "letterCrowded"), least = Math.min(...letters(scene));
            // The dimensions stay where they are.
            for (const [id, d] of plain.dimensions) expect(scene.dimensions.get(id)!.box).toEqual(d.box);
            if (least < 1 - 1e-6 || said) bad.push({ view: view.kind, points, flip, said, least });
          }
    expect(bad).toEqual([]);
  });

  it("the letter of a circle keeps clear too", () => {
    const bad: unknown[] = [];
    for (let i = 0; i <= 10; i++)
      for (let k = 0; k <= 10; k++) {
        const circle = { u: (boxes.top.maxU * i) / 10, v: (boxes.top.maxV * k) / 10, radius: 24 };
        const scene = withView({ ...same, id: "round", kind: "detail", from: top.id, letter: "ZZ", circle, scale: { paper: 1, model: 1 } });
        const said = scene.warnings.some((w) => w.kind === "letterCrowded"), least = Math.min(...letters(scene));
        if (least < 1 - 1e-6 || said) bad.push({ circle, said, least });
      }
    expect(bad).toEqual([]);
  });
});
