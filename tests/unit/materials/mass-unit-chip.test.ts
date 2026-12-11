// The select field of the mass unit (MassUnitChip.tsx): what it shows closed, in both languages, and the badge of a collapsed node. The opening, the keys and
// the choice are the same code as the length unit's select field (UnitSelect.tsx); only the list of units and the words differ.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, describe, expect, it } from "vitest";
import { MASS_UNITS } from "../../../app/src/document/settings.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import { MassUnitBadge, MassUnitChip, massUnitName, massUnitShort } from "../../../app/src/screens/main/MassUnitChip.tsx";

afterAll(() => i18n.setLanguage("de"));

describe("the words of the units", () => {
  it("names every unit in both languages", () => {
    const de = makeState("de").t;
    const en = makeState("en").t;
    expect(MASS_UNITS.map((u) => massUnitName(de, u))).toEqual(["Gramm", "Kilogramm", "Pfund"]);
    expect(MASS_UNITS.map((u) => massUnitName(en, u))).toEqual(["Gram", "Kilogram", "Pound"]);
    expect(MASS_UNITS.map((u) => massUnitShort(de, u))).toEqual(["g", "kg", "lb"]);
  });
});

describe("the closed field", () => {
  it("shows the short unit, says which unit it is for a screen reader, and is a list button", () => {
    i18n.setLanguage("de");
    const html = renderToStaticMarkup(createElement(MassUnitChip, { value: "kg", onChange: () => undefined }));
    expect(html).toContain('data-testid="mass-unit-select"');
    expect(html).toContain('data-unit="kg"');
    expect(html).toContain('aria-label="Masseneinheit: Kilogramm"');
    expect(html).toContain('aria-haspopup="listbox"');
    expect(html).toContain("<span>kg</span>");
    expect(html).not.toContain("mass-unit-list");
  });

  it("is in English with the English language, and can be locked with a reason", () => {
    i18n.setLanguage("en");
    const html = renderToStaticMarkup(createElement(MassUnitChip, { value: "lb", onChange: () => undefined, disabledReason: "A function is open." }));
    expect(html).toContain('aria-label="Mass unit: Pound"');
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain("A function is open.");
  });
});

describe("the badge", () => {
  it("is a passive chip with the unit and its name for a screen reader", () => {
    i18n.setLanguage("de");
    const html = renderToStaticMarkup(createElement(MassUnitBadge, { value: "g" }));
    expect(html).toContain('data-testid="mass-unit-chip"');
    expect(html).toContain('aria-label="Masseneinheit des Dokuments: Gramm"');
    expect(html).not.toContain("<button");
  });
});
