import { describe, expect, it } from "vitest";
import { MORE_PAPERS, offeredScales, readEven, readOwnScale, readOwnSize, toleranceKindOf, USUAL_PAPERS } from "../../../app/src/screens/main/drawing/sheet-setup/choices.ts";
import { settings } from "../drawing/sheet-helpers.ts";

describe("paper", () => {
  it("offers every format once", () => {
    const all = [...USUAL_PAPERS.flat(), ...MORE_PAPERS.flat()];
    expect(new Set(all).size).toBe(all.length);
    expect(all).toHaveLength(18);
  });

  it("reads an own size within the limits, with comma or point", () => {
    expect(readOwnSize("600", "350")).toEqual({ size: { width: 600, height: 350 } });
    expect(readOwnSize("600,5", "2000")).toEqual({ size: { width: 600.5, height: 2000 } });
  });

  it("says which side is not a number within the limits", () => {
    expect(readOwnSize("99", "350")).toEqual({ width: true, height: false, tooSmall: false });
    expect(readOwnSize("600", "2001")).toEqual({ width: false, height: true, tooSmall: false });
    expect(readOwnSize("", "x")).toEqual({ width: true, height: true, tooSmall: false });
  });

  it("refuses a paper without room for the title block", () => {
    expect(readOwnSize("100", "100")).toEqual({ width: false, height: false, tooSmall: true });
  });
});

describe("scale", () => {
  it("reads the two fields", () => {
    expect(readOwnScale("1", "2,5")).toEqual({ scale: { paper: 2, model: 5 } });
    expect(readOwnScale("1:7.5", "1")).toEqual({ scale: { paper: 2, model: 15 } });
    expect(readOwnScale("1", "")).toEqual({ problem: "form" });
    expect(readOwnScale("1", "2000")).toEqual({ problem: "range" });
  });

  it("offers the usual ones from the largest, and the present and the largest that fits", () => {
    const names = (list: ReturnType<typeof offeredScales>) => list.map((s) => `${s.paper}:${s.model}`);
    expect(names(offeredScales({ paper: 1, model: 1 }, null))).toEqual(["10:1", "5:1", "2:1", "1:1", "1:2", "1:5", "1:10"]);
    expect(names(offeredScales({ paper: 1, model: 50 }, { paper: 1, model: 20 })).slice(-3)).toEqual(["1:10", "1:20", "1:50"]);
    // An own scale stands in the two fields, not in the list.
    expect(offeredScales({ paper: 2, model: 5 }, null)).toHaveLength(7);
  });
});

describe("general tolerance", () => {
  it("knows which of the three the sheet says", () => {
    expect(toleranceKindOf({})).toBe("text");
    expect(toleranceKindOf({ general: { kind: "value", value: 0.2 } })).toBe("value");
    expect(toleranceKindOf({ general: { kind: "iso2768_1989", grade: "m" } })).toBe("iso");
    expect(toleranceKindOf({ tolerance: "x", general: { kind: "value", value: 1 } })).toBe("text");
  });

  it("takes a plus and minus value above 0 up to 1000 mm", () => {
    expect(readEven("0,2", settings)).toBe(0.2);
    expect(readEven("1000", settings)).toBe(1000);
    for (const bad of ["0", "-1", "1001", "a", ""]) expect(readEven(bad, settings)).toBeNull();
  });

  it("takes it in the unit of the document", () => {
    const inches = { lengthUnit: "in" as const };
    expect(readEven("0.01", inches)).toBeCloseTo(0.254, 12);
    expect(readEven("40", inches)).toBeNull();
  });
});
