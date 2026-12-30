// The card at a dimension: what typed fields amount to and which of them are refused, what carries over between the kinds, the classes of the list, the facts of a fit,
// the place of the card, and that the commands take what it sends. The texts of both languages are complete.
import { describe, expect, it } from "vitest";
import type { DrawingDimension, DrawingTolerance } from "../../../app/src/document/types.ts";
import type { DimensionFormat } from "../../../app/src/drawing/tolerance.ts";
import { catalogues } from "../../../app/src/i18n/core.ts";
import {
  checkDraft,
  classGroups,
  classIssue,
  classTexts,
  draftOf,
  fieldText,
  fitFacts,
  isHole,
  measureFor,
  placeCard,
  readNumber,
  sameTolerance,
  signedText,
  sizeText,
  switchKind,
  takesFit,
  unitOf,
  type Draft,
  type Measure,
} from "../../../app/src/screens/main/drawing/tolerance/tolerance-model.ts";
import { okResult } from "../commands/helpers.ts";
import { drawingIn, step } from "../commands/drawing-steps.ts";
import { drawingModel } from "../drawing/fake-drawing-engine.ts";

const format: DimensionFormat = { settings: { lengthUnit: "mm" }, decimalComma: true };
const at = (nominal: number): Measure => ({ angle: false, nominal, format });
const inch: Measure = { angle: false, nominal: 25.4, format: { settings: { lengthUnit: "in" }, decimalComma: false } };
const empty: Draft = { kind: "none", value: "", upper: "", lower: "", max: "", min: "", code: "", partner: "", show: "both" };
const draft = (kind: Draft["kind"], fields: Partial<Draft> = {}): Draft => ({ ...empty, ...fields, kind });

describe("numbers in the fields", () => {
  it("read with comma, point and both minus signs, and nothing else", () => {
    expect(["0,1", "0.1", " +2 ", "-,5", "−0,05", "3."].map(readNumber)).toEqual([0.1, 0.1, 2, -0.5, -0.05, 3]);
    expect(["", "a", "1,2,3", "1e3", "Infinity", "-", "2 mm"].map(readNumber)).toEqual([null, null, null, null, null, null, null]);
  });

  it("are written in the unit of the document without spare zeros", () => {
    expect(fieldText(0.1, at(8))).toBe("0,1");
    expect(fieldText(-0, at(8))).toBe("0");
    expect(fieldText(2.54, inch)).toBe("0.1");
    expect(signedText(0.015, at(8))).toBe("+0,015");
    expect(signedText(-0.01, at(8))).toBe("−0,01");
    expect(signedText(0, at(8))).toBe("0");
    expect(unitOf(at(8))).toBe("mm");
    expect(unitOf({ ...at(8), angle: true })).toBe("°");
    expect(sizeText(7.96, at(8), 2)).toBe("7,96");
  });

  it("of a listed class have the same number of decimals, at least three in mm", () => {
    expect(classTexts(0.09, 0, at(8))).toEqual(["+0,090", "0"]);
    expect(classTexts(0.005, -0.01, at(8))).toEqual(["+0,005", "−0,010"]);
    expect(classTexts(2.54, 0, inch)).toEqual(["+0.1", "0"]);
  });
});

describe("what the fields amount to", () => {
  const checked = (kind: Draft["kind"], fields: Partial<Draft>, m = at(40)) => checkDraft(draft(kind, fields), m);

  it("is nothing for none, and nothing yet while a field is empty", () => {
    expect(checkDraft(empty, at(40))).toEqual({ state: "ok", tolerance: null });
    for (const kind of ["even", "deviations", "limits", "fit"] as const) expect(checked(kind, {})).toEqual({ state: "incomplete" });
    expect(checked("deviations", { upper: "0,1" })).toEqual({ state: "incomplete" });
  });

  it("is a tolerance when the values keep the rules", () => {
    expect(checked("even", { value: "0,1" })).toEqual({ state: "ok", tolerance: { kind: "even", value: 0.1 } });
    expect(checked("deviations", { upper: "0,2", lower: "-0,1" })).toEqual({ state: "ok", tolerance: { kind: "deviations", upper: 0.2, lower: -0.1 } });
    expect(checked("limits", { max: "40,1", min: "39,95" })).toEqual({ state: "ok", tolerance: { kind: "limits", upper: 0.1, lower: -0.05 } });
    expect(checked("fit", { code: "H7" })).toEqual({ state: "ok", tolerance: { kind: "fit", code: "H7", show: "both" } });
    expect(checked("fit", { code: "H7", partner: "g6", show: "code" })).toEqual({ state: "ok", tolerance: { kind: "fit", code: "H7", show: "code", partner: "g6" } });
    expect(checked("even", { value: "0.1" }, inch)).toEqual({ state: "ok", tolerance: { kind: "even", value: 2.54 } });
  });

  it("names the field and the rule that is broken", () => {
    expect(checked("even", { value: "x" })).toMatchObject({ field: "value", issue: "number" });
    expect(checked("even", { value: "0" })).toMatchObject({ field: "value", issue: "positive" });
    expect(checked("even", { value: "-1" })).toMatchObject({ field: "value", issue: "positive" });
    expect(checked("even", { value: "1000,1" })).toMatchObject({ field: "value", issue: "range" });
    expect(checked("even", { value: "1000" })).toMatchObject({ state: "ok" });
    expect(checked("deviations", { upper: "0", lower: "0,1" })).toMatchObject({ field: "lower", issue: "order" });
    expect(checked("deviations", { upper: "1001", lower: "0" })).toMatchObject({ field: "upper", issue: "range" });
    expect(checked("limits", { max: "39", min: "40" })).toMatchObject({ field: "min", issue: "limitsOrder" });
    expect(checked("limits", { max: "1041", min: "40" })).toMatchObject({ field: "max", issue: "range" });
    expect(checkDraft(draft("even", { value: "361" }), { ...at(90), angle: true })).toMatchObject({ issue: "range" });
    expect(checkDraft(draft("even", { value: "360" }), { ...at(90), angle: true })).toMatchObject({ state: "ok" });
  });
});

describe("another kind", () => {
  it("keeps what the user gave and makes nothing up", () => {
    const even = draft("even", { value: "0,1" });
    const two = switchKind(even, "deviations", at(40));
    expect(two).toMatchObject({ upper: "0,1", lower: "-0,1" });
    expect(switchKind(two, "limits", at(40))).toMatchObject({ max: "40,1", min: "39,9" });
    expect(switchKind(two, "even", at(40))).toMatchObject({ value: "0,1" });
    const uneven = switchKind(draft("deviations", { upper: "0,2", lower: "-0,1" }), "even", at(40));
    expect(uneven.value).toBe("");
    expect(checkDraft(uneven, at(40))).toEqual({ state: "incomplete" });
    for (const kind of ["even", "deviations", "limits", "fit"] as const) expect(checkDraft(switchKind(empty, kind, at(40)), at(40))).toEqual({ state: "incomplete" });
  });

  it("is read back from a stored tolerance", () => {
    const d = (tolerance?: DrawingTolerance) => draftOf({ kind: "distance", ...(tolerance ? { tolerance } : {}) }, at(40));
    expect(d()).toEqual(empty);
    expect(d({ kind: "even", value: 0.1 })).toMatchObject({ kind: "even", value: "0,1", upper: "0,1", lower: "-0,1" });
    expect(d({ kind: "limits", upper: 0.1, lower: 0 })).toMatchObject({ max: "40,1", min: "40", value: "" });
    expect(d({ kind: "fit", code: "H7", show: "code" })).toMatchObject({ code: "H7", partner: "", show: "code" });
    for (const t of [{ kind: "even", value: 0.1 }, { kind: "deviations", upper: 0.2, lower: -0.1 }, { kind: "fit", code: "H7", show: "both", partner: "g6" }] as const) {
      const again = checkDraft(d(t), at(40));
      expect(again.state === "ok" && sameTolerance(again.tolerance, t)).toBe(true);
    }
  });

  it("tells two tolerances apart", () => {
    expect(sameTolerance(undefined, null)).toBe(true);
    expect(sameTolerance({ kind: "even", value: 0.1 }, undefined)).toBe(false);
    expect(sameTolerance({ kind: "deviations", upper: 1, lower: 0 }, { kind: "limits", upper: 1, lower: 0 })).toBe(false);
    expect(sameTolerance({ kind: "fit", code: "H7", show: "both" }, { kind: "fit", code: "H7", show: "code" })).toBe(false);
  });

  it("offers a fit only for sizes a hole or a shaft can have", () => {
    const kinds: DrawingDimension["kind"][] = ["distance", "thickness", "diameter", "radius", "angle", "chamfer"];
    expect(kinds.filter(takesFit)).toEqual(["distance", "thickness", "diameter"]);
  });

  it("counts from the printed number", () => {
    expect(measureFor({ kind: "distance", decimals: 0 }, 7.96, format).nominal).toBe(8);
    expect(measureFor({ kind: "distance" }, 7.96, format).nominal).toBe(7.96);
    expect(measureFor({ kind: "angle" }, 45, format).angle).toBe(true);
  });
});

describe("classes", () => {
  it("are refused with the reason", () => {
    expect(classIssue("H7", 8)).toBeNull();
    expect(classIssue("7H", 8)).toBe("form");
    expect(classIssue("H7", 600)).toBe("tooLarge");
    expect(classIssue("g6", 8, "H7")).toBeNull();
    expect(classIssue("H8", 8, "H7")).toBe("partnerKind");
    expect(isHole("H7")).toBe(true);
    expect(isHole("g6")).toBe(false);
  });

  it("are listed by what they do at this size", () => {
    const fits = { atLeast: (l: number) => l === 0, above: (l: number) => l > 0, atMost: (_l: number, u: number) => u === 0, below: (_l: number, u: number) => u < 0, around: (l: number, u: number) => l < 0 && u > 0 };
    for (const hole of [true, false]) {
      const groups = classGroups(hole, 8);
      const listed = groups.flatMap(({ zone, classes }) => classes.map((c) => ({ zone, ...c })));
      expect(groups.length).toBeGreaterThan(2);
      expect(listed.filter((c) => isHole(c.code) !== hole || !(c.upper > c.lower) || !fits[c.zone](c.lower, c.upper))).toEqual([]);
    }
    expect(classGroups(true, 8).find((g) => g.zone === "atLeast")!.classes.map((c) => c.code)).toEqual(["H7", "H8", "H9", "H11"]);
    expect(classGroups(true, 600)).toEqual([]);
  });

  it("say in positive numbers how two parts fit", () => {
    expect(fitFacts("H7", "g6", 8)).toEqual({ kind: "clearance", from: 0.005, to: 0.029 });
    expect(fitFacts("g6", "H7", 8)).toEqual({ kind: "clearance", from: 0.005, to: 0.029 });
    expect(fitFacts("H7", "s6", 8)).toEqual({ kind: "interference", from: 0.008, to: 0.032 });
    expect(fitFacts("H7", "k6", 8)).toEqual({ kind: "transition", play: 0.014, tight: 0.01 });
    expect(fitFacts("H7", "H8", 8)).toBeNull();
    expect(fitFacts("H7", "g6", 600)).toBeNull();
  });
});

describe("the place of the card", () => {
  const place = { k: 2, x: 100, y: 50 }, size = { width: 1000, height: 700 }, card = { width: 420, height: 240 };
  const box = (x: number, y: number) => ({ x, y, width: 20, height: 5 });
  const covers = (at: { left: number; top: number }, b: ReturnType<typeof box>) => {
    const x = place.x + b.x * place.k, y = place.y + b.y * place.k;
    return at.left < x + b.width * place.k && at.left + card.width > x && at.top < y + b.height * place.k && at.top + card.height > y;
  };

  it("is below the dimension, else above, else beside it, and never on it", () => {
    expect(placeCard(box(100, 50), place, size, card)).toEqual({ left: 110, top: 174 });
    const low = box(100, 300);
    expect(placeCard(low, place, size, card).top).toBe(650 - 14 - 240);
    const tall = { width: 420, height: 600 };
    expect(placeCard(box(50, 150), place, size, tall).left).toBe(100 + 70 * 2 + 14);
    for (const b of [box(100, 50), box(100, 300), box(0, 0), box(440, 320)]) expect(covers(placeCard(b, place, size, card), b)).toBe(false);
  });

  it("stays on the table", () => {
    for (const b of [box(0, 0), box(440, 0), box(0, 320), box(440, 320)]) {
      const at = placeCard(b, place, size, card);
      expect(at.left).toBeGreaterThanOrEqual(8);
      expect(at.left + card.width).toBeLessThanOrEqual(size.width - 8);
      expect(at.top).toBeGreaterThanOrEqual(8);
      expect(at.top + card.height).toBeLessThanOrEqual(size.height - 8);
    }
  });
});

describe("what the card sends", () => {
  async function created() {
    const s = drawingModel("bracket");
    okResult(await s.commands.run("drawing.create", {}));
    return s;
  }
  const dimensions = (s: ReturnType<typeof drawingModel>) => drawingIn(s).sheets[0]!.dimensions;

  it("is taken by the commands, one step each", async () => {
    const s = await created();
    const [first, second] = dimensions(s).filter((d) => d.kind === "distance") as [DrawingDimension, DrawingDimension];
    const fields: Draft[] = [
      draft("even", { value: "0,1" }),
      draft("deviations", { upper: "0,2", lower: "-0,1" }),
      draft("limits", { max: "40,1", min: "39,9" }),
      draft("fit", { code: "H7", partner: "g6" }),
      draft("fit", { code: "h6", show: "deviations" }),
      empty,
    ];
    for (const typed of fields) {
      const result = checkDraft(typed, at(40));
      if (result.state !== "ok") throw new Error(JSON.stringify(result));
      await step(s, "drawing.dimension.setTolerance", { dimension: first.id, tolerance: result.tolerance });
      expect(dimensions(s).find((d) => d.id === first.id)!.tolerance).toEqual(result.tolerance ?? undefined);
    }
    for (const change of [{ after: "x" }, { before: "y" }, { decimals: 2 }, { decimals: null }, { bracket: true }, { exact: true }]) {
      await step(s, "drawing.dimension.set", { dimension: first.id, ...change });
    }
    const hole = dimensions(s).find((d) => d.kind === "diameter")!;
    await step(s, "drawing.dimension.set", { dimension: hole.id, full: !hole.full });
    await step(s, "drawing.dimension.setTolerance", { dimension: first.id, tolerance: { kind: "even", value: 0.1 } });
    await step(s, "drawing.dimension.copyTolerance", { from: first.id, to: second.id });
  });
});

describe("the texts", () => {
  const keys = (value: unknown, path = ""): string[] => (value && typeof value === "object" ? Object.entries(value).flatMap(([k, v]) => keys(v, `${path}.${k}`)) : [path]);

  it("are there in both languages, with the same placeholders", () => {
    const de = catalogues.de.main.drawingTolerance, en = catalogues.en.main.drawingTolerance;
    expect(keys(de)).toEqual(keys(en));
    const read = (from: unknown, path: string): string => String(path.split(".").slice(1).reduce((at, key) => (at as Record<string, unknown>)[key], from));
    const holes = (from: unknown) => keys(from).map((path) => read(from, path).match(/\{\w+\}/g)?.sort() ?? []);
    expect(holes(de)).toEqual(holes(en));
  });
});
