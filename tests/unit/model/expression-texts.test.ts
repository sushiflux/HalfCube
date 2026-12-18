// The words for what formulas say about a change (model/expression-texts.ts), in both languages: German writes the place a formula belongs to
// in the dative after "von" ("vom Maß", "vom Parameter") and the subject of a sentence in the nominative with a capital letter; no sentence
// joins "von" with a nominative ("von das Maß", "von der Parameter"). English writes the place in lower case after "of" and "by" ("of the
// dimension d3", "by the parameter") and the subject of a sentence with a capital letter ("The dimension d3 ... is still in use").
import { describe, expect, it } from "vitest";
import type { BindingRefusal, BindingWhere } from "../../../app/src/document/expression-bindings.ts";
import { makeExpressionError } from "../../../app/src/document/expressions.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import type { ContentLanguage as Language } from "../../../app/src/i18n/registry.ts";
import { bindingRefusalText, bindingSubjectText, bindingWhereText } from "../../../app/src/model/expression-texts.ts";

const translate = (language: Language): Translate => (key, params) => formatMessage(lookup(catalogues[language], key), params);

const parameter: BindingWhere = { kind: "parameter", name: "Breite" };
const dimension: BindingWhere = { kind: "dimension", name: "d3", sketch: "Skizze1" };
const field: BindingWhere = { kind: "field", field: "distance", feature: "Extrusion1" };
const unknownField: BindingWhere = { kind: "field", field: "depth", feature: "Extrusion1" };

const inUse = (what: BindingWhere, users: BindingWhere[]): BindingRefusal => ({ kind: "inUse", what, users });
const invalid = (where: BindingWhere, expression = "d0 - 30"): BindingRefusal => ({
  kind: "invalid",
  problems: [{ id: "x", where, expression, error: makeExpressionError("notPositive", 0, 1) }],
});

describe("where a formula belongs, in German", () => {
  const t = translate("de");

  it("writes a calculated number with the decimal sign of the language", () => {
    const refusal: BindingRefusal = { kind: "invalid", problems: [{ id: "x", where: parameter, expression: "n", error: makeExpressionError("countNotWhole", 0, 1, { value: "2.5" }) }] };
    expect(bindingRefusalText(translate("de"), refusal)).toContain("die Formel ergibt 2,5.");
    expect(bindingRefusalText(translate("en"), refusal)).toContain("the formula gives 2.5.");
  });
  it("is the dative with its preposition at the end of a phrase, for every kind", () => {
    expect(bindingWhereText(t, parameter)).toBe("vom Parameter „Breite“");
    expect(bindingWhereText(t, dimension)).toBe("vom Maß d3 in Skizze1");
    // The field is named like the step's dialog names it (steps.extrude.distance: "Abstand").
    expect(bindingWhereText(t, field)).toBe("vom Feld „Abstand“ von Extrusion1");
    // A field the catalogue does not know is named by its own key, and the words around it do not depend on its gender.
    expect(bindingWhereText(t, unknownField)).toBe("vom Feld „depth“ von Extrusion1");
    // The quantities of a sketch pattern have their own names.
    expect(bindingWhereText(t, { kind: "field", field: "patternSpacing1", feature: "Skizze1" })).toBe("vom Feld „Abstand 1 des Musters“ von Skizze1");
    expect(bindingWhereText(t, { kind: "field", field: "patternAngle", feature: "Skizze1" })).toBe("vom Feld „Winkel des Musters“ von Skizze1");
  });

  it("is the nominative with a capital letter as the subject of a sentence, for every kind", () => {
    expect(bindingSubjectText(t, parameter)).toBe("Der Parameter „Breite“");
    expect(bindingSubjectText(t, dimension)).toBe("Das Maß d3 in Skizze1");
    expect(bindingSubjectText(t, field)).toBe("Das Feld „Abstand“ von Extrusion1");
  });

  it("the sentences of a refused change are grammatical for every kind", () => {
    expect(bindingRefusalText(t, inUse(dimension, [dimension]))).toBe("Das Maß d3 in Skizze1 wird noch gebraucht, und zwar vom Maß d3 in Skizze1. Ändere oder entferne zuerst diese Formeln.");
    expect(bindingRefusalText(t, inUse(parameter, [field, dimension, parameter]))).toBe(
      "Der Parameter „Breite“ wird noch gebraucht, und zwar vom Feld „Abstand“ von Extrusion1, vom Maß d3 in Skizze1, vom Parameter „Breite“. Ändere oder entferne zuerst diese Formeln.",
    );
    expect(bindingRefusalText(t, inUse(field, [parameter]))).toBe("Das Feld „Abstand“ von Extrusion1 wird noch gebraucht, und zwar vom Parameter „Breite“. Ändere oder entferne zuerst diese Formeln.");
    expect(bindingRefusalText(t, invalid(dimension))).toContain("Die Formel „d0 - 30“ vom Maß d3 in Skizze1 lässt sich dann nicht mehr berechnen oder ergibt einen unzulässigen Wert.");
    expect(bindingRefusalText(t, invalid(parameter))).toContain("Die Formel „d0 - 30“ vom Parameter „Breite“ lässt sich dann");
    expect(bindingRefusalText(t, invalid(field))).toContain("Die Formel „d0 - 30“ vom Feld „Abstand“ von Extrusion1 lässt sich dann");
  });

  it("no text of the family joins a preposition with a nominative", () => {
    const all = [parameter, dimension, field, unknownField];
    const texts = all.flatMap((where) => [bindingRefusalText(t, inUse(where, all)), bindingRefusalText(t, invalid(where, "1"))]);
    for (const text of texts) {
      expect(text).not.toMatch(/\bvon (das|der|die|dem) /);
      expect(text).not.toMatch(/\bvon (Parameter|Maß|Feld)\b/);
      // A sentence starts with a capital letter, also when it starts with the subject.
      expect(text).toMatch(/^[A-ZÄÖÜ]/);
    }
  });
});

describe("where a formula belongs, in English", () => {
  const t = translate("en");

  it("is a lower-case phrase that reads after \"of\" and \"by\", for every kind", () => {
    expect(bindingWhereText(t, parameter)).toBe("the parameter “Breite”");
    expect(bindingWhereText(t, dimension)).toBe("the dimension d3 in Skizze1");
    // The field is named like the step's dialog names it (steps.extrude.distance: "Distance"), not by a bare word that would read "of length of …".
    expect(bindingWhereText(t, field)).toBe("the field “Distance” of Extrusion1");
    expect(bindingWhereText(t, unknownField)).toBe("the field “depth” of Extrusion1");
  });

  it("is the same words with a capital letter as the subject of a sentence, for every kind", () => {
    expect(bindingSubjectText(t, parameter)).toBe("The parameter “Breite”");
    expect(bindingSubjectText(t, dimension)).toBe("The dimension d3 in Skizze1");
    expect(bindingSubjectText(t, field)).toBe("The field “Distance” of Extrusion1");
    for (const where of [parameter, dimension, field, unknownField]) {
      expect(bindingSubjectText(t, where)).toBe(bindingWhereText(t, where).replace(/^t/, "T"));
    }
  });

  it("the sentences of a refused change start with a capital letter and read naturally for every kind", () => {
    expect(bindingRefusalText(t, inUse(dimension, [parameter, field]))).toBe(
      "The dimension d3 in Skizze1 is still in use, by the parameter “Breite”, the field “Distance” of Extrusion1. Change or remove those formulas first.",
    );
    expect(bindingRefusalText(t, inUse(parameter, [field, dimension, parameter]))).toBe(
      "The parameter “Breite” is still in use, by the field “Distance” of Extrusion1, the dimension d3 in Skizze1, the parameter “Breite”. Change or remove those formulas first.",
    );
    expect(bindingRefusalText(t, inUse(field, [parameter]))).toBe("The field “Distance” of Extrusion1 is still in use, by the parameter “Breite”. Change or remove those formulas first.");
    expect(bindingRefusalText(t, invalid(parameter, "2 * d0"))).toContain("The formula “2 * d0” of the parameter “Breite” could then no longer be calculated");
    expect(bindingRefusalText(t, invalid(dimension))).toContain("The formula “d0 - 30” of the dimension d3 in Skizze1 could then no longer be calculated or would give a value that is not allowed.");
    expect(bindingRefusalText(t, invalid(field))).toContain("The formula “d0 - 30” of the field “Distance” of Extrusion1 could then");
  });

  it("no text of the family starts in lower case", () => {
    const all = [parameter, dimension, field, unknownField];
    const texts = all.flatMap((where) => [bindingRefusalText(t, inUse(where, all)), bindingRefusalText(t, invalid(where, "1"))]);
    for (const text of texts) expect(text).toMatch(/^[A-Z]/);
  });

  it("has the same keys as German for the place and the subject", () => {
    expect(Object.keys(catalogues.en.expression.binding.subject).sort()).toEqual(Object.keys(catalogues.de.expression.binding.subject).sort());
    expect(Object.keys(catalogues.en.expression.binding.where).sort()).toEqual(Object.keys(catalogues.de.expression.binding.where).sort());
  });
});
