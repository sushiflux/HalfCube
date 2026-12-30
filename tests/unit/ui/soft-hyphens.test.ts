import { describe, expect, it } from "vitest";
import { libraryName } from "../../../app/src/i18n/core.ts";
import { shippedLibrary } from "../../../app/src/materials/shipped.ts";
import { shippedSurfaces, shippedText } from "../../../app/src/materials/shipped-surfaces.ts";
import { softHyphens } from "../../../app/src/ui/soft-hyphens.ts";

const shown = (text: string): string => softHyphens(text).replaceAll("\u00ad", "-");

describe("where a long word may break", () => {
  it("breaks between syllables", () => {
    expect(shown("pulverbeschichtet")).toBe("pul-ver-be-schich-tet");
    expect(shown("Edelstahlblech")).toBe("Edel-stahl-blech");
    expect(shown("impiallacciatura")).toBe("impial-lac-cia-tura");
    expect(shown("Contrachapado")).toBe("Con-tra-cha-pado");
    expect(shown("Contreplaqué")).toBe("Con-tre-pla-qué");
    expect(shown("шлифованный")).toBe("шли-фо-ван-ный");
    expect(shown("перфорированная")).toBe("пер-фо-ри-ро-ван-ная");
    expect(shown("изображение…")).toBe("изо-бра-же-ние…");
  });
  it("leaves short words, codes and what is not a letter alone", () => {
    expect(softHyphens("Eiche natur 12345678901234")).toBe("Eiche natur 12345678901234");
    // Whole on a line of its own rather than split at the end of the one before.
    for (const word of ["Kunststoff", "натуральный", "dunkelbraun"]) expect(softHyphens(word)).toBe(word);
    expect(softHyphens("XXXXXXXXXXXXXXXX")).toBe("XXXXXXXXXXXXXXXX");
  });
  it("leaves no piece of a shipped name longer than a tile, in every language", () => {
    const names = (["de", "en", "es", "fr", "it", "ru"] as const).flatMap((l) => [...shippedSurfaces().surfaces.map((s) => shippedText(s.name, l)), ...shippedLibrary().appearances.map((a) => libraryName("appearances", a, l))]);
    expect(names.length).toBeGreaterThan(200);
    const pieces = names.flatMap((n) => softHyphens(n).split(/[\s\u00ad-]+/));
    expect(pieces.filter((p) => p.length > 11)).toEqual([]);
  });
});
