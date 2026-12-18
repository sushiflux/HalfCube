// Texts of the interface that were wrong or misleading once and are pinned here: plural of the problem count, the unit lists of the
// quantity errors (true to the parser), the unit in the extrude label, one spelling of "Early access", and keys that were removed.
import { describe, expect, it } from "vitest";
import { catalogues, formatMessage, lookup } from "../../../app/src/i18n/core.ts";
import { LENGTH_UNITS } from "../../../app/src/document/units.ts";
import { parseQuantity, typedUnitLists } from "../../../app/src/document/quantity.ts";
import { quantityErrorText } from "../../../app/src/model/texts.ts";
import type { ContentLanguage as Language } from "../../../app/src/i18n/registry.ts";
import type { MessageKey } from "../../../app/src/i18n/types.ts";

const translate = (language: Language) => (key: MessageKey, params?: Record<string, string | number>) => formatMessage(lookup(catalogues[language], key), params);

describe("the problem count of the status bar", () => {
  it("has a singular and counts failures and warnings as problems", () => {
    for (const language of ["de", "en"] as const) {
      const t = translate(language);
      expect(t("main.status.problemsOne")).toMatch(/^1 /);
      expect(t("main.status.problems", { count: 3 })).toMatch(/^3 /);
    }
    expect(translate("en")("main.status.problemsOne")).toBe("1 problem in the timeline");
    expect(translate("en")("main.status.problems", { count: 2 })).toBe("2 problems in the timeline");
    expect(translate("de")("main.status.problemsOne")).toBe("1 Problem in der Zeitleiste");
    // Warnings are counted too, so neither language says "error" for the count or the window title.
    for (const key of ["main.status.problems", "main.status.problemsOne", "main.status.problemsTitle"] as const) {
      expect(lookup(catalogues.en, key)).not.toMatch(/error/i);
      expect(lookup(catalogues.de, key)).not.toMatch(/fehler/i);
    }
  });
});

describe("the words of the timeline texts that were mixed up with other things", () => {
  it("the reason of a running step says cancel in English, like the other texts of a running step", () => {
    expect(translate("en")("steps.timeline.menuReasonStepRunning")).toBe("Confirm or cancel the running step first.");
    expect(lookup(catalogues.en, "main.sketchPlane.menuStepRunning")).toContain("Confirm or cancel the running step first");
    expect(lookup(catalogues.en, "main.toolbar.commandRunning")).toContain("Confirm or cancel");
    expect(translate("de")("steps.timeline.menuReasonStepRunning")).toBe("Bestätige oder beende zuerst den laufenden Schritt.");
  });

  it("a failed switch-on of a step is not called “undone” (that is the word of Undo)", () => {
    expect(translate("en")("steps.timeline.suppressFailedOffTitle", { name: "Extrusion1" })).toBe("The suppression of “Extrusion1” could not be removed");
    expect(translate("de")("steps.timeline.suppressFailedOffTitle", { name: "Extrusion1" })).toBe("Die Unterdrückung von „Extrusion1“ konnte nicht aufgehoben werden");
    expect(lookup(catalogues.en, "steps.timeline.suppressFailedOffTitle")).not.toMatch(/undo/i);
  });
});

describe("the unit lists of the quantity errors", () => {
  it("name every length suffix the parser reads, with its short form, and every angle unit", () => {
    const { lengths, angles } = typedUnitLists();
    for (const unit of LENGTH_UNITS) {
      expect(parseQuantity(`1${unit.label}`, "length").ok).toBe(true);
      expect(lengths).toContain(unit.label);
      for (const alias of unit.aliases.slice(0, 1)) {
        expect(parseQuantity(`1${alias}`, "length").ok).toBe(true);
        expect(lengths).toContain(alias);
      }
    }
    expect(lengths).toBe(`mm, cm, m, in ("), ft (')`);
    expect(angles).toBe("°, deg, rad");
    expect(angles.split(", ").map((angle) => parseQuantity(`1${angle}`, "angle").ok)).toEqual([true, true, true]);
  });

  it("show in the texts of an unknown unit and of a unit of the other kind", () => {
    for (const language of ["de", "en"] as const) {
      const t = translate(language);
      const unknown = parseQuantity("40 yd", "length");
      if (unknown.ok) throw new Error("yd is no unit");
      const text = quantityErrorText(t, unknown, "length");
      expect(text).toContain(`ft (')`);
      expect(text).toContain("°, deg, rad");
      expect(text).toContain("yd");
      const wrong = parseQuantity("40°", "length");
      if (wrong.ok) throw new Error("° is no length");
      expect(quantityErrorText(t, wrong, "length")).toContain(`ft (')`);
      const lengthForAngle = parseQuantity("40 mm", "angle");
      if (lengthForAngle.ok) throw new Error("mm is no angle");
      expect(quantityErrorText(t, lengthForAngle, "angle")).toContain("°, deg, rad");
    }
  });
});

describe("the labels of the extrude field", () => {
  it("name the document unit, never always millimetres", () => {
    for (const language of ["de", "en"] as const) {
      const t = translate(language);
      for (const key of ["steps.extrude.distanceLabel", "steps.extrude.thicknessLabel"] as const) {
        const text = t(key, { unit: language === "de" ? "Zoll" : "Inch" });
        expect(text).toContain(language === "de" ? "Zoll" : "Inch");
        expect(text).not.toMatch(/millimet/i);
        expect(lookup(catalogues[language], key)).toContain("{unit}");
      }
    }
  });
});

describe("one spelling of Early access", () => {
  it("is the same in the About view and the status bar (main.status.earlyAccess)", () => {
    expect(lookup(catalogues.en, "about.early")).toBe(lookup(catalogues.en, "main.status.earlyAccess"));
    expect(lookup(catalogues.en, "about.early")).toBe("Early access");
  });
});

describe("texts that were removed", () => {
  const present = (language: Language, key: string): boolean => {
    try {
      lookup(catalogues[language], key as MessageKey);
      return true;
    } catch {
      return false;
    }
  };
  it("are gone from both catalogues", () => {
    for (const language of ["de", "en"] as const) {
      const keys = ["sketch.prompt.label", "main.extrude.cut", "main.extrude.laterTip", "steps.extrude.cut", "steps.extrude.laterTip", "main.timeline.editing", "main.timeline.editStep", "expression.binding.resultHint"];
      expect(keys.filter((key) => present(language, key))).toEqual([]);
    }
  });
});
