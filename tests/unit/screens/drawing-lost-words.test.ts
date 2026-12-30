// What the card of a lost dimension says: a section that no longer shows the hole has lost no edge, and the dimension comes back with the view.
import { describe, expect, it } from "vitest";
import type { DrawingDimension } from "../../../app/src/document/types.ts";
import { frameOf } from "../../../app/src/drawing/frames.ts";
import { buildScene } from "../../../app/src/drawing/scene.ts";
import { catalogues, lookup } from "../../../app/src/i18n/core.ts";
import { hiddenReason, lostWords } from "../../../app/src/screens/main/drawing/edit/lost-words.ts";
import { refOf } from "../../../app/src/screens/main/drawing/edit/sheet-geometry.ts";
import { storedSheet } from "../drawing/sheet-helpers.ts";

const { input, sheet } = storedSheet("cabinet-corner");
const view = sheet.views.find((v) => v.kind === "front")!;
const lines = frameOf(input, buildScene(input), view.id)!.whole!.lines;
const edge = lines.find((l) => l.visible && l.class === "sharp")!;
const dimension: DrawingDimension = {
  id: "d1", view: view.id, kind: "diameter", a: { kind: "edge", at: refOf(input.answers.bodies[edge.entry]!), edge: edge.name },
  place: { kind: "leader", to: { x: 10, y: -10 } }, was: 8,
};
/** `shown`: the names of the lines that show the hole, as a section says them. */
const reasonWith = (shown: readonly string[]) => {
  const anchors = new Map(input.answers.anchors).set("d1", { a: { state: "ok", shape: { kind: "circle", center: { x: 0, y: 0, z: 0 }, axis: { x: 0, y: -1, z: 0 }, radius: 4 } }, lines: [{ own: new Set(shown) }] });
  const own = { ...input, answers: { ...input.answers, anchors } };
  return hiddenReason(own, buildScene(own), dimension);
};

describe("a lost dimension", () => {
  it("whose hole the view does not show says so, not that an edge is gone", () => {
    expect(reasonWith(["no line of this view"])).toBe("notShown");
    expect(reasonWith([edge.name])).toBeNull();
    expect(lostWords("notShown", undefined)).toEqual({ head: "main.drawingEdit.bar.notShown", why: "main.drawingEdit.bar.comesBack" });
  });

  it("says in German and English that it comes back with the view", () => {
    for (const language of ["de", "en"] as const) {
      const said = Object.values(lostWords("notShown", undefined)).map((key) => lookup(catalogues[language], key));
      expect(said.join(" ")).toMatch(language === "de" ? /zeigt die Stelle nicht mehr .*kommt wieder/ : /no longer shows the place .*comes back/);
      expect(said.join(" ")).not.toMatch(/Kante|edge/);
    }
  });

  it("over the bend, of a chamfer and of a gone edge keeps its own words", () => {
    expect(lostWords("overBend", undefined)).toEqual({ head: "main.drawing.refused.overBend" });
    expect(lostWords(null, undefined)).toEqual({ head: "main.drawingEdit.bar.lost" });
    expect(lostWords(null, "notSquare")).toEqual({ head: "main.drawingEdit.bar.lost", why: "main.drawing.refused.chamferNotSquare" });
    expect(lostWords(null, "notAlike")).toEqual({ why: "main.drawing.refused.chamferNotAlike" });
  });
});
