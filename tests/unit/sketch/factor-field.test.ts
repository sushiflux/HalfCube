// The field kind "factor" of the typed fields (screens/sketch/typed-fields.ts): a number without a unit, a plain number or a formula, greater than 0.
import { describe, expect, it } from "vitest";
import { TypedFields } from "../../../app/src/screens/sketch/typed-fields.ts";
import { catalogues, formatMessage, lookup } from "../../../app/src/i18n/core.ts";
import type { ContentLanguage as Language } from "../../../app/src/i18n/registry.ts";
import { fieldErrorText } from "../../../app/src/model/texts.ts";

const fields = () => new TypedFields<"scaleFactor">([{ id: "scaleFactor", kind: "factor" }]);

describe("a factor field", () => {
  it("reads a plain number (German comma too) as a factor and no length or count", () => {
    const f = fields();
    f.open("2,5", "scaleFactor");
    expect(f.factor("scaleFactor")).toEqual({ value: 2.5 });
    expect(f.value("scaleFactor")).toBeUndefined();
    expect(f.count("scaleFactor")).toBeUndefined();
    expect(f.hasValues).toBe(true);
  });

  it("refuses zero, a negative number and text, and says so", () => {
    for (const text of ["0", "-2", "abc"]) {
      const f = fields();
      f.open(text, "scaleFactor");
      expect(f.parse("scaleFactor")).toMatchObject({ ok: false });
      expect(f.factor("scaleFactor")).toBeUndefined();
      expect(f.hasError()).toBe(true);
    }
  });

  it("stays calm while nothing is typed", () => {
    const f = fields();
    expect(f.parse("scaleFactor")).toBeNull();
    expect(f.factor("scaleFactor")).toBeUndefined();
  });
});

describe("the message of a factor field (German and English)", () => {
  const say = (language: Language, text: string): string => {
    const f = fields();
    f.open(text, "scaleFactor");
    const read = f.parse("scaleFactor");
    if (!read || read.ok) throw new Error(`"${text}" should not read as a factor`);
    return fieldErrorText((key, params) => formatMessage(lookup(catalogues[language], key), params), read, "factor");
  };

  it("a unit or a word behind the number says that a factor is a number without a unit", () => {
    for (const text of ["2x", "2 mm", "1,5 cm", "30°", "4 in"]) {
      expect([text, say("de", text)]).toEqual([text, `„${text}“ ist kein Faktor: Gib eine Zahl ohne Einheit ein, z. B. 1,5.`]);
      expect([text, say("en", text)]).toEqual([text, `“${text}” is not a factor: enter a number without a unit, e.g. 1.5.`]);
    }
  });

  it("never lists the units of lengths and angles", () => {
    for (const language of ["de", "en"] as const) expect(say(language, "2x")).not.toMatch(/mm|cm/);
  });

  it("an unknown name keeps saying that it is neither a parameter nor a dimension", () => {
    expect(say("de", "abc")).toBe("„abc“ ist weder ein Parameter noch ein Maß.");
    expect(say("en", "abc")).toBe("“abc” is neither a parameter nor a dimension.");
  });

  it("a formula that yields a length says what it yields, a formula with a typo keeps its own message", () => {
    expect(say("de", "(2 mm) * 3")).not.toMatch(/kein Faktor/);
    expect(say("en", "2 +")).not.toMatch(/not a factor/);
  });
});
