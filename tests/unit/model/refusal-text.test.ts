// refusalText (model/texts.ts): the sentence of a refusal code. offsetTooLargeMax names the largest distance a curve allows, written in the
// document unit with the decimal separator of the language and rounded down; it says nothing about a number it cannot name correctly.
import { describe, expect, it } from "vitest";
import { makeState } from "../../../app/src/i18n/core.ts";
import { refusalText } from "../../../app/src/model/texts.ts";
import { rejectText } from "../../../app/src/screens/sketch/reject-model.ts";
import type { Rejection } from "../../../app/src/screens/sketch/session.ts";
import { FakeEditor } from "../sketch/fakes.ts";

const de = makeState("de").t;
const en = makeState("en").t;

describe("refusalText: offsetTooLargeMax", () => {
  it("names the limit in both languages, with the separator of the language", () => {
    expect(refusalText(de, "offsetTooLargeMax", { limit: 3.2049 }, { decimalComma: true })).toBe(
      "Der Versatz ist zu groß: Die Kurve ist auf dieser Seite so eng gebogen, dass sich die Kopie umkehren würde. Wähle einen Abstand unter 3,204 mm.",
    );
    expect(refusalText(en, "offsetTooLargeMax", { limit: 3.2049 })).toBe(
      "The offset is too large: on this side the curve bends so tightly that the copy would turn inside out. Choose a distance below 3.204 mm.",
    );
  });

  it("rounds down, never up: the distance named is one the engine accepts", () => {
    expect(refusalText(en, "offsetTooLargeMax", { limit: 4.99999 })).toContain("below 4.999 mm");
    expect(refusalText(en, "offsetTooLargeMax", { limit: 5 })).toContain("below 5 mm");
  });

  it("writes the limit in the unit of the document", () => {
    const settings = { lengthUnit: "in" } as never;
    // 25.4 mm is 1 in; 12.7 mm is 0.5 in.
    expect(refusalText(en, "offsetTooLargeMax", { limit: 12.7 }, { settings })).toContain("below 0.5 in");
  });

  it("says it without a number when no usable number is there or the unit shows nothing but zero", () => {
    const plain = en("sketch.reject.invalidCode.offsetTooLarge");
    for (const limit of [undefined, "x", 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect([String(limit), refusalText(en, "offsetTooLargeMax", limit === undefined ? {} : { limit })]).toEqual([String(limit), plain]);
    }
    expect(refusalText(en, "offsetTooLargeMax", { limit: 0.0004 })).toBe(plain);
    expect(refusalText(en, "offsetTooLargeMax", { limit: 0.01 }, { settings: { lengthUnit: "in" } as never })).toBe(plain);
    expect(plain).not.toMatch(/\d/);
  });

  it("leaves every other code to its own text and numbers", () => {
    expect(refusalText(de, "patternTooMany", { max: 500, got: 501 })).toBe("Eine Anordnung hat höchstens 500 Plätze, du hast 501.");
  });
});

describe("the refusal dialog of an offset that is too large", () => {
  const rejection = (limit: number): Rejection => ({
    action: { kind: "offset" },
    outcome: { ok: false, reason: "invalid", message: "The offset is too large: x", code: "offsetTooLargeMax", params: { limit } },
    view: new FakeEditor().getView(),
  });

  it("carries the limit in the unit and the separator of the document", () => {
    const shown = rejectText(de, rejection(3.2049), true).blocks.map((b) => b.text).join("\n");
    expect(shown).toContain("Wähle einen Abstand unter 3,204 mm.");
    expect(shown).not.toContain("The offset");
    expect(rejectText(en, rejection(3.2049), false).blocks.map((b) => b.text).join("\n")).toContain("Choose a distance below 3.204 mm.");
  });
});
