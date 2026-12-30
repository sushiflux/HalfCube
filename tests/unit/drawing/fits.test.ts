// The tolerance classes of ISO 286: values at chosen sizes, both sides of every limit of the system, and what a hole and a shaft give together.
import { describe, expect, it } from "vitest";
import { LISTED_FITS, fitOf } from "../../../app/src/drawing/fits.ts";
import { MAX_FIT_SIZE_MM, limitsOf, parseClass } from "../../../app/src/drawing/iso286.ts";

/** "size class upper lower" in µm. */
const KNOWN = `
3 H7 10 0; 3 N9 -4 -29; 3 K9 0 -25; 6 js6 4 -4
8 K6 2 -7; 10 f7 -13 -28; 12 P9 -18 -61; 18 E8 59 32
20 d9 -65 -117; 25 a11 -300 -430; 25 H7 21 0; 25 g6 -7 -20
25 K7 6 -15; 25 M8 4 -29; 25 P7 -14 -35; 25 S6 -31 -44
25 p6 35 22; 25 s6 48 35; 30 m6 21 8; 35 H8 39 0
35 N9 0 -62; 40 g11 -9 -169; 50 JS9 31 -31; 50 k6 18 2
60 u6 106 87; 80 j6 12 -7; 80 J7 18 -12; 100 R7 -38 -73
120 h9 0 -87; 130 N4 -23 -35; 150 f6 -43 -68; 200 c11 -240 -530
300 M6 -9 -41; 300 M7 0 -52; 300 M9 -20 -150; 300 k8 81 0
400 E7 182 125; 500 zc8 2697 2600; 500 H18 9700 0
`;

const limits = (code: string, size: number) => {
  const r = limitsOf(code, size);
  return r.state === "ok" ? [r.upper, r.lower] : r.state;
};

describe("limit deviations", () => {
  const rows = KNOWN.split(/[;\n]/).map((s) => s.trim()).filter(Boolean).map((s) => s.split(" ") as [string, string, string, string]);

  it.each(rows)("%s %s is %s / %s", (size, code, upper, lower) => {
    expect(limits(code, Number(size))).toEqual([Number(upper), Number(lower)]);
  });

  it("takes a step over its beginning up to and including its end", () => {
    expect(limits("H7", 3)).toEqual([10, 0]);
    expect(limits("H7", 3.001)).toEqual([12, 0]);
    expect(limits("H7", 30)).toEqual([21, 0]);
    expect(limits("H7", 30.001)).toEqual([25, 0]);
    // The finer steps of the positions: 24 and 30 lie in one step of the grades.
    expect(limits("t6", 24)).toBe("notForSize");
    expect(limits("t6", 24.001)).toEqual([54, 41]);
  });

  it("has values up to 500 mm and none above", () => {
    expect(MAX_FIT_SIZE_MM).toBe(500);
    expect(limits("H7", 500)).toEqual([63, 0]);
    expect(limits("H7", 500.001)).toBe("tooLarge");
    expect(limits("H7", 0)).toBe("notForSize");
    expect(limits("H7", 0.001)).toEqual([10, 0]);
  });

  it.each([
    ["a11", 1, 1.001], ["B11", 1, 1.001], ["H14", 1, 1.001], ["N9", 1, 1.001],
    ["t6", 24, 24.001], ["v6", 14, 14.001], ["y6", 18, 18.001],
    ["cd7", 10.001, 10], ["EF7", 10.001, 10], ["fg7", 10.001, 10],
    ["j8", 3.001, 3], ["K9", 3.001, 3],
    // Above 3 mm the correction of the holes is known for the grades 3 to 8 only.
    ["K2", 3.001, 3],
  ] as const)("has no %s at %s mm, but at %s mm", (code, without, within) => {
    expect(limits(code, without)).toBe("notForSize");
    expect(limits(code, within)).toBeInstanceOf(Array);
  });

  it("keeps IT up to IT13 down to the smallest sizes", () => {
    expect(limits("H13", 1)).toEqual([140, 0]);
  });

  it("uses k for the grades 4 to 7 only", () => {
    expect(limits("k3", 25)).toEqual([4, 0]);
    expect(limits("k4", 25)).toEqual([8, 2]);
    expect(limits("k7", 25)).toEqual([23, 2]);
    expect(limits("k8", 25)).toEqual([33, 0]);
  });

  it("corrects holes up to grade 8 from K to N and up to grade 7 from P on", () => {
    expect(limits("M8", 25)).toEqual([4, -29]);
    expect(limits("M9", 25)).toEqual([-8, -60]);
    expect(limits("P7", 25)).toEqual([-14, -35]);
    expect(limits("P8", 25)).toEqual([-22, -55]);
    expect(limits("N8", 3)).toEqual([-4, -18]);
  });

  it("has one value of its own, M6 over 250 up to 315 mm", () => {
    expect(limits("M6", 250)).toEqual([-8, -37]);
    expect(limits("M6", 250.001)).toEqual([-9, -41]);
    expect(limits("M6", 315)).toEqual([-9, -41]);
    expect(limits("M6", 315.001)).toEqual([-10, -46]);
  });

  it("gives half the grade to each side of js, as exact as it is", () => {
    expect(limits("JS7", 25)).toEqual([10.5, -10.5]);
    expect(limits("js01", 2)).toEqual([0.15, -0.15]);
  });

  it("knows the classes and nothing else", () => {
    const none = ["H77", "H19", "H07", "I7", "l6", "O7", "q6", "W8", "QQ99", "Js7", "j4", "j9", "J5", "J9", "H", "7", ""];
    expect(none.filter((code) => limits(code, 25) !== "unknownClass")).toEqual([]);
    expect(parseClass("H01")).toEqual({ letters: "h", grade: 0, hole: true });
    expect(parseClass("zc18")).toEqual({ letters: "zc", grade: 19, hole: false });
    expect(limits("H0", 25)).toEqual([1, 0]);
    expect(limits("H1", 25)).toEqual([1.5, 0]);
  });
});

describe("a hole and a shaft together", () => {
  it.each([
    ["g6", 0.041, 0.007, "clearance"],
    ["f7", 0.074, 0.02, "clearance"],
    ["h6", 0.034, 0, "clearance"],
    ["k6", 0.019, -0.015, "transition"],
    ["n6", 0.006, -0.028, "transition"],
    ["p6", -0.001, -0.035, "interference"],
    ["s6", -0.014, -0.048, "interference"],
  ] as const)("25 H%#/%s: up to %s, at least %s mm, %s", (shaft, max, min, kind) => {
    const hole = shaft === "f7" ? "H8" : "H7";
    expect(fitOf(hole, shaft, 25)).toEqual({ state: "ok", hole, shaft, kind, maxClearance: max, minClearance: min });
  });

  it("reads the same whichever of the two the dimension carries", () => {
    expect(fitOf("g6", "H7", 25)).toEqual(fitOf("H7", "g6", 25));
  });

  it("says nothing of two holes or two shafts, and names the class without values", () => {
    expect(fitOf("H7", "G7", 25)).toBeUndefined();
    expect(fitOf("h6", "g6", 25)).toBeUndefined();
    expect(fitOf("H7", "g99", 25)).toEqual({ state: "unknownClass", code: "g99" });
    expect(fitOf("H7", "t6", 20)).toEqual({ state: "notForSize", code: "t6" });
    expect(fitOf("g6", "H7", 501)).toEqual({ state: "tooLarge", code: "H7" });
  });

  it("lists pairs that exist, hole first", () => {
    const listed = [...LISTED_FITS.basisHole, ...LISTED_FITS.basisShaft];
    expect(listed.filter(([hole, shaft]) => fitOf(hole, shaft, 30)?.state !== "ok")).toEqual([]);
  });
});
