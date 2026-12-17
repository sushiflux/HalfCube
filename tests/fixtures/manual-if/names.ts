// The names of the parameters in the examples of the manual chapter on "if" in formulas. The formulas are written once with the German names;
// the English manual and the English window read them through NAMES. Shared by the unit test that proves the formulas and the spec that captures the
// figures, so text, test and pictures use the same words.

export type Lang = "de" | "en";

/** German name -> English name. */
export const NAMES: Readonly<Record<string, string>> = {
  Breite: "Width",
  Höhe: "Height",
  Tiefe: "Depth",
  Fächer: "Compartments",
  Fachbreite: "CompartmentWidth",
  Rand: "Frame",
  Steg: "Divider",
  Länge: "Length",
  Schrauben: "Screws",
  Schraubenabstand: "ScrewSpacing",
  Beindicke: "LegThickness",
  Durchmesser: "Diameter",
  Löcher: "Holes",
  Dicke: "Thickness",
  Reihen: "Rows",
  Schraube: "Screw",
  Loch: "Hole",
  // a typo of the mistakes, not a parameter
  Brete: "Wdith",
};

const NAME_WORD = new RegExp(`(?<![\\p{L}\\p{N}_])(${Object.keys(NAMES).join("|")})(?![\\p{L}\\p{N}_])`, "gu");

/** A text of the German manual in the language of the manual: the names of the examples are replaced, nothing else. */
export const inLang = (lang: Lang, text: string): string => (lang === "de" ? text : text.replace(NAME_WORD, (name) => NAMES[name]!));

/** The first part of what the program says when the width of the shelf would give no compartment: the formula of the compartment width divides by the count. */
export const SHELF_REFUSAL: Readonly<Record<Lang, string>> = {
  de: "Die Formel „(Breite - 2 * Rand - (Fächer - 1) * Steg) / Fächer“ vom Parameter „Fachbreite“ lässt sich dann nicht mehr berechnen oder ergibt einen unzulässigen Wert. Durch 0 lässt sich nicht teilen.",
  en: "The formula “(Width - 2 * Frame - (Compartments - 1) * Divider) / Compartments” of the parameter “CompartmentWidth” could then no longer be calculated or would give a value that is not allowed. Division by 0 is not possible.",
};
