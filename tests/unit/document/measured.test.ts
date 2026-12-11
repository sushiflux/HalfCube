// The numbers of the checking tools (document/measured.ts): nothing real reads as 0, the noise of a computation does, the digits a number keeps in every unit and
// both languages, and the form a spreadsheet reads.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { measuredCell, measuredNumber, measuredText, measuredUnit, type MeasuredFormat, type MeasuredKind } from "../../../app/src/document/measured.ts";
import type { DocumentSettings, LengthUnit } from "../../../app/src/document/types.ts";

const settings = createEmptyDocument({ rootName: "Part" }).settings;
const f = (decimalComma: boolean, over: Partial<DocumentSettings> = {}): MeasuredFormat => ({ decimalComma, settings: { ...settings, ...over } });
const en = f(false);
const de = f(true);
const unit = (lengthUnit: LengthUnit) => f(false, { lengthUnit });

describe("a number as it is shown", () => {
  it("has the decimals of the document and no zeros at the end", () => {
    expect(measuredNumber("length", 12.5, de)).toBe("12,5");
    expect(measuredNumber("length", 12.34567, en)).toBe("12.346");
    expect(measuredNumber("length", 12.34567, f(false, { lengthDecimals: 1 }))).toBe("12.3");
    expect(measuredNumber("length", 100, f(false, { lengthDecimals: 0 }))).toBe("100");
    expect(measuredNumber("area", 1884.9555921, en)).toBe("1884.956");
    expect(measuredNumber("angle", 45.12345, de)).toBe("45,123");
  });

  it("is never 0 when it is something: a small cube in every unit", () => {
    expect(measuredNumber("volume", 8, unit("in"))).toBe("0.0004882");
    expect(measuredNumber("volume", 1000, unit("m"))).toBe("0.000001");
    expect(measuredNumber("volume", 8, unit("ft"))).toBe("2.825e-7");
    expect(measuredNumber("volume", 8, unit("m"))).toBe("8e-9");
    expect(measuredNumber("area", 24, unit("m"))).toBe("0.000024");
    expect(measuredNumber("length", 0.4, unit("m"))).toBe("0.0004");
    expect(measuredNumber("length", 0.0004, en)).toBe("0.0004");
    expect(measuredNumber("length", 0.25, f(false, { lengthDecimals: 0 }))).toBe("0.25");
    expect(measuredNumber("angle", 0.0004, en)).toBe("0.0004");
    for (const lengthUnit of ["mm", "cm", "m", "in", "ft"] as const) {
      for (const [kind, stored] of [["length", 0.001], ["area", 1e-6], ["volume", 1e-9], ["moment", 1e-15]] as [MeasuredKind, number][]) {
        for (const lengthDecimals of [0, 3, 6]) expect(measuredNumber(kind, stored, f(true, { lengthUnit, lengthDecimals })), `${kind} ${lengthUnit}`).toMatch(/[1-9]/);
      }
    }
  });

  it("is 0 when it is only the error of the computation, and has no minus then", () => {
    expect(measuredNumber("length", 1.6e-12, en)).toBe("0");
    expect(measuredNumber("length", -1e-9, en)).toBe("0");
    expect(measuredNumber("length", -0, en)).toBe("0");
    expect(measuredNumber("moment", -1.59872e-12, en, 1e-2)).toBe("0");
    expect(measuredNumber("moment", -0.5, en, 1e-2)).toBe("−0.5");
  });

  it("keeps every digit before the decimal sign, without groups, and drops decimals that say nothing", () => {
    expect(measuredNumber("moment", 16533333.3333, en)).toBe("16533333");
    expect(measuredNumber("moment", 1234567890.4, de)).toBe("1234567890");
    expect(measuredNumber("volume", 123456.789, de)).toBe("123456,79");
    expect(measuredNumber("volume", 24000.0000000001, en)).toBe("24000");
    expect(measuredNumber("moment", 4.123456789e13, de)).toBe("4,1234568e13");
  });

  it("has a true minus sign and the decimal sign of the language", () => {
    expect(measuredNumber("length", -20, en)).toBe("−20");
    expect(measuredNumber("length", -2.5, de)).toBe("−2,5");
  });

  it("rounds up into the next digit without losing one", () => {
    expect(measuredNumber("length", 0.99996, en)).toBe("1");
    expect(measuredNumber("length", 9.99996, en)).toBe("10");
  });

  it("is a dash when there is none", () => {
    expect(measuredNumber("volume", Number.NaN, en)).toBe("–");
    expect(measuredNumber("volume", Infinity, en)).toBe("–");
  });

  it("carries the unit of its kind", () => {
    expect((["length", "area", "volume", "moment", "angle"] as const).map((k) => measuredUnit(k, settings))).toEqual(["mm", "mm²", "mm³", "mm⁵", "°"]);
    expect(measuredText("volume", 25.4 ** 3, unit("in"))).toBe("1 in³");
    expect(measuredText("angle", 45, de)).toBe("45°");
  });
});

describe("a number for the clipboard", () => {
  it("is complete, whatever the decimals of the document", () => {
    expect(measuredCell("length", 100 / 3, f(false, { lengthDecimals: 0 }))).toBe("33.33333333");
    expect(measuredCell("area", 1884.95559215, en)).toBe("1884.955592");
    expect(measuredCell("moment", 16533333.3333333, en)).toBe("16533333.33");
    expect(measuredCell("volume", 24000.0000000001, en)).toBe("24000");
    expect(measuredCell("moment", 123456789012345, en)).toBe("123456789000000");
  });

  it("is read as a number by a spreadsheet: hyphen, no groups, decimal sign of the language", () => {
    expect(measuredCell("length", -1234.5, de)).toBe("-1234,5");
    expect(measuredCell("volume", 8, unit("m"))).toBe("8e-9");
    expect(measuredCell("length", 1e-12, en)).toBe("0");
    expect(measuredCell("volume", Number.NaN, en)).toBe("");
    for (const x of [1e-9, 0.00123456, 0.5, 1, 12.34, 99999.5, 1e8, 3.3e17]) expect(Number(measuredCell("moment", x, en))).toBeCloseTo(x, 10 - Math.ceil(Math.log10(x)) - 1);
  });
});
