// A rectangular pattern whose second direction is not given follows the first: the spacing is the first one with its formula, the direction is
// a quarter turn on, written as "(formula) + 90". A parameter that changes turns and stretches both directions (model/sketch-shapes/pattern.ts).
import { beforeEach, describe, expect, it } from "vitest";
import { addParameter, setParameterValue } from "../../../app/src/document/parameters.ts";
import { quarterTurnAfter } from "../../../app/src/model/sketch-shapes/pattern.ts";
import { deg, mm, openWith, type Opened } from "./copy-fixture.ts";

let s: Opened;
beforeEach(async () => {
  s = await openWith({ points: [{ id: "p1", x: 0, y: 0 }], lines: [], circles: [], constraints: [] });
  addParameter(s.store, "Abstand", "5");
  addParameter(s.store, "Winkel", "0°", "angle");
});

const parameterId = (name: string): string => s.store.getSnapshot().parameters.find((p) => p.name === name)!.id;

describe("the second direction of a rectangular pattern", () => {
  it("is the first spacing with its formula and a quarter turn on from the first direction, with the formula plus 90", async () => {
    const out = await s.editor.addShape("pattern", {
      kind: "rectangular",
      sources: ["p1"],
      count1: 2,
      count2: 2,
      direction1: { value: 0, unit: "deg", expression: "Winkel" },
      spacing1: { value: 15, unit: "mm", expression: "Abstand * 3" },
    });
    expect(out).toEqual({ ok: true });
    expect(s.now().patterns![0]).toMatchObject({
      direction1: { value: 0, unit: "deg", expression: "Winkel" },
      spacing1: { value: 15, unit: "mm", expression: "Abstand * 3" },
      direction2: { value: 90, unit: "deg", expression: "(Winkel) + 90" },
      spacing2: { value: 15, unit: "mm", expression: "Abstand * 3" },
    });
  });

  it("follows a parameter that changes: both directions are calculated again", async () => {
    await s.editor.addShape("pattern", {
      kind: "rectangular",
      sources: ["p1"],
      count1: 2,
      count2: 3,
      direction1: { value: 0, unit: "deg", expression: "Winkel" },
      spacing1: { value: 15, unit: "mm", expression: "Abstand * 3" },
    });
    expect(setParameterValue(s.store, parameterId("Abstand"), "8 mm")).toMatchObject({ ok: true });
    expect(setParameterValue(s.store, parameterId("Winkel"), "30°")).toMatchObject({ ok: true });
    const p = s.now().patterns![0]!;
    expect([p.spacing1!.value, p.direction1!.value]).toEqual([24, 30]);
    expect([p.spacing2!.value, p.direction2!.value]).toEqual([24, 120]);
    expect([p.spacing2!.expression, p.direction2!.expression]).toEqual(["Abstand * 3", "(Winkel) + 90"]);
  });

  it("without formulas it is the plain value, as before", async () => {
    await s.editor.addShape("pattern", { kind: "rectangular", sources: ["p1"], count1: 2, count2: 2, direction1: deg(20), spacing1: mm(12) });
    expect(s.now().patterns![0]).toMatchObject({ direction2: { value: 110, unit: "deg" }, spacing2: { value: 12, unit: "mm" } });
    expect(s.now().patterns![0]!.direction2).not.toHaveProperty("expression");
    expect(s.now().patterns![0]!.spacing2).not.toHaveProperty("expression");
  });

  it("a second direction or spacing that is given stays as given", async () => {
    await s.editor.addShape("pattern", {
      kind: "rectangular",
      sources: ["p1"],
      count1: 2,
      count2: 2,
      direction1: { value: 0, unit: "deg", expression: "Winkel" },
      spacing1: { value: 15, unit: "mm", expression: "Abstand * 3" },
      direction2: deg(45),
      spacing2: mm(7),
    });
    expect(s.now().patterns![0]).toMatchObject({ direction2: { value: 45, unit: "deg" }, spacing2: { value: 7, unit: "mm" } });
  });

  it("quarterTurnAfter keeps the text of the formula whole, in brackets", () => {
    expect(quarterTurnAfter({ value: 10, unit: "deg", expression: "a + b" })).toEqual({ value: 100, unit: "deg", expression: "(a + b) + 90" });
    expect(quarterTurnAfter(deg(0))).toEqual(deg(90));
  });
});
