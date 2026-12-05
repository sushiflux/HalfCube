// The live check of the text dialog (screens/sketch/text-form.ts): on every key the values are either the outlines the shape will store or ONE
// concrete problem, in the words of the interface. Checked: the order of the verdict, each problem with its words in German and English,
// the calm states (an untouched empty text, fonts still loading), the height in the document unit with the decimal comma, and the limits.
import { beforeAll, describe, expect, it } from "vitest";
import type { DocumentSettings } from "../../../app/src/document/types.ts";
import { catalogues, formatMessage, lookup } from "../../../app/src/i18n/core.ts";
import type { Translate } from "../../../app/src/i18n/core.ts";
import type { MessageKey } from "../../../app/src/i18n/types.ts";
import { forgetFonts } from "../../../app/src/fonts/outline.ts";
import { MAX_SKETCH_GEOMETRY } from "../../../app/src/engine/generated/protocol.ts";
import {
  checkText,
  heightText,
  sketchGeometryCount,
  startForm,
  textHintText,
  textProblemText,
  TEXT_START_HEIGHT_MM,
  type CheckInput,
  type TextFormLocale,
  type TextFormValues,
  type TextProblem,
  type TextVerdict,
} from "../../../app/src/screens/sketch/text-form.ts";
import { registerShippedFonts } from "../fonts/font-files.ts";
import { FakeEditor } from "./fakes.ts";

beforeAll(() => registerShippedFonts());

const de: Translate = (key: MessageKey, params) => formatMessage(lookup(catalogues.de, key), params);
const en: Translate = (key: MessageKey, params) => formatMessage(lookup(catalogues.en, key), params);

const mmSettings: DocumentSettings = { lengthUnit: "mm" };
const locale = (over: Partial<TextFormLocale> = {}): TextFormLocale => ({ settings: mmSettings, decimalComma: false, ...over });
const form = (over: Partial<TextFormValues> = {}): TextFormValues => ({ ...startForm(), text: "Hallo", ...over });
const check = (over: Partial<CheckInput> & { form?: TextFormValues } = {}): TextVerdict => checkText({ form: form(), touched: { text: true }, locale: locale(), ...over });

type Failed = Extract<TextVerdict, { ok: false }>;
function failed(verdict: TextVerdict): Failed {
  if (verdict.ok) throw new Error("The values were accepted, a problem was expected.");
  return verdict;
}
const problemOf = (over: Partial<CheckInput> & { form?: TextFormValues } = {}): TextProblem => failed(check(over)).problem;

describe("values that make a text", () => {
  it("start as an empty text in Geist, weight 400 and 10 mm", () => {
    expect(startForm()).toEqual({ text: "", font: "Geist", weight: "400", height: null });
    expect(TEXT_START_HEIGHT_MM).toBe(10);
    expect(heightText(startForm(), locale())).toBe("10");
  });

  it("are accepted with the outlines, the weight as a number and the height as a plain length in mm", () => {
    const v = check({ form: form({ text: "Hallo", weight: "700", height: "5" }) });
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v).toMatchObject({ text: "Hallo", font: "Geist", weight: 700, height: { value: 5, unit: "mm" } });
    expect(v.outline.contours.length).toBeGreaterThan(0);
    expect(v.outline.advance).toBeGreaterThan(0);
  });

  it("the start height (10 mm) is accepted without anything typed into the height", () => {
    const v = check();
    expect(v.ok && v.height).toEqual({ value: 10, unit: "mm" });
  });

  it("the font is the one chosen", () => {
    const mono = check({ form: form({ font: "Geist Mono", text: "iiii" }) });
    const prop = check({ form: form({ font: "Geist", text: "iiii" }) });
    // Monospaced: every character as wide as the widest, so "iiii" is wider than in the proportional font.
    expect(mono.ok && prop.ok && mono.outline.advance > prop.outline.advance).toBe(true);
  });

  it("a height in another unit is read in that unit and stored in mm; the start value is written in it", () => {
    const inch: TextFormLocale = locale({ settings: { lengthUnit: "in" }, decimalComma: true });
    expect(heightText(startForm(), inch)).toBe("0,394");
    const v = check({ form: form({ height: "0,5" }), locale: inch });
    expect(v.ok && v.height.value).toBeCloseTo(12.7, 6);
    const typedUnit = check({ form: form({ height: "2 cm" }) });
    expect(typedUnit.ok && typedUnit.height.value).toBe(20);
  });

  it("a sum of numbers is computed and kept as its value: the stored height never carries a formula", () => {
    const v = check({ form: form({ height: "2 * 5" }) });
    expect(v.ok && v.height).toEqual({ value: 10, unit: "mm" });
  });
});

describe("the problems, one at a time and concrete", () => {
  it("an empty text: calm while untouched, a problem once it was typed and cleared", () => {
    const calm = failed(check({ form: form({ text: "" }), touched: { text: false } }));
    expect(calm).toMatchObject({ problem: { code: "emptyText" }, field: "text", shown: false });
    expect(failed(check({ form: form({ text: "" }), touched: { text: true } })).shown).toBe(true);
  });

  it("a text of spaces only has nothing to show", () => {
    expect(failed(check({ form: form({ text: "   " }) }))).toMatchObject({ problem: { code: "noOutline" }, field: "text", shown: true });
  });

  it("a line break in the text", () => {
    expect(problemOf({ form: form({ text: "eins\nzwei" }) })).toEqual({ code: "lineBreak" });
  });

  it("characters without a glyph, with the font and the characters named", () => {
    expect(problemOf({ form: form({ text: "Preis 5 € 漢" }) })).toEqual({ code: "missingGlyphs", font: "Geist", chars: ["漢"] });
    expect(problemOf({ form: form({ text: "😀 漢 字", font: "Geist Mono" }) })).toEqual({ code: "missingGlyphs", font: "Geist Mono", chars: ["😀", "漢", "字"] });
  });

  it("a weight that is empty, not a whole number, or outside 100 to 900", () => {
    expect(failed(check({ form: form({ weight: "" }) }))).toMatchObject({ problem: { code: "weightEmpty" }, field: "weight", shown: true });
    for (const weight of ["abc", "4.5", "4,5", "-400", "40 0", "1e3"]) expect(problemOf({ form: form({ weight }) })).toMatchObject({ code: "weightInteger" });
    for (const weight of ["0", "99", "901", "1000"]) expect(problemOf({ form: form({ weight }) })).toEqual({ code: "weightRange", weight: Number(weight) });
    expect(check({ form: form({ weight: "100" }) }).ok).toBe(true);
    expect(check({ form: form({ weight: " 900 " }) }).ok).toBe(true);
  });

  it("a height that is empty, 0, negative, not a number, or too large", () => {
    expect(failed(check({ form: form({ height: "" }) }))).toMatchObject({ problem: { code: "height", parse: { error: "empty" } }, field: "height", shown: true });
    expect(problemOf({ form: form({ height: "0" }) })).toMatchObject({ code: "height", parse: { error: "zero" } });
    expect(problemOf({ form: form({ height: "-3" }) })).toMatchObject({ code: "height", parse: { error: "notPositive" } });
    expect(problemOf({ form: form({ height: "zehn" }) })).toMatchObject({ code: "height", parse: { error: "notANumber" } });
    expect(problemOf({ form: form({ height: "10 kg" }) })).toMatchObject({ code: "height", parse: { error: "unknownUnit" } });
    expect(problemOf({ form: form({ height: "9000000" }) })).toMatchObject({ code: "height", parse: { error: "tooLarge" } });
  });

  it("the number fields come before the text: a wrong weight or height is told even while the text is empty", () => {
    expect(problemOf({ form: form({ text: "", weight: "5" }), touched: { text: false } })).toMatchObject({ code: "weightRange" });
    expect(problemOf({ form: form({ text: "", height: "0" }), touched: { text: false } })).toMatchObject({ code: "height" });
    // The weight before the height.
    expect(problemOf({ form: form({ weight: "5", height: "0" }) })).toMatchObject({ code: "weightRange" });
  });

  it("a text wider than the model, from a large height", () => {
    expect(failed(check({ form: form({ text: "W".repeat(300), height: "400000" }) }))).toMatchObject({ problem: { code: "tooWide" }, field: "height" });
  });

  it("a text that would reach beyond the model from where it is placed", () => {
    const p = problemOf({ form: form({ text: "Hallo", height: "100000" }), at: [499_000, 0] });
    expect(p).toMatchObject({ code: "tooWide" });
    expect(check({ form: form({ text: "Hallo", height: "100000" }), at: [0, 0] }).ok).toBe(true);
  });

  it("fonts that are not loaded yet: a calm hint while loading, a problem when loading failed", () => {
    forgetFonts();
    try {
      expect(failed(check())).toMatchObject({ problem: { code: "fontsLoading" }, field: "font", shown: false });
      expect(failed(check({ fontsFailed: "HTTP 404" }))).toMatchObject({ problem: { code: "fontsFailed", message: "HTTP 404" }, shown: true });
      // The numbers are told before the fonts matter.
      expect(problemOf({ form: form({ weight: "5" }) })).toMatchObject({ code: "weightRange" });
    } finally {
      registerShippedFonts();
    }
    expect(check().ok).toBe(true);
  });
});

describe("the limit of the sketch", () => {
  it("counts the points, the curves and the segments of every text already in the sketch", () => {
    const editor = new FakeEditor();
    expect(sketchGeometryCount(editor.getView())).toBe(0);
    editor.view.points.push({ id: "p1", x: 0, y: 0, state: "under" }, { id: "p2", x: 1, y: 0, state: "under" });
    editor.view.texts.push({ id: "t1", text: "x", font: "Geist", weight: 400, height: { value: 1, unit: "mm" }, anchor: "p1", direction: "p2", advance: 1, construction: false, state: "under", contours: [{ path: [0, 0, 0, 1, 1, 0, 1, 1, 1, 2, 0, 1, 2, 2] }] });
    expect(sketchGeometryCount(editor.getView())).toBe(2 + 3);
  });

  it("refuses a text that would take the sketch over its limit, saying how many and how many are allowed", () => {
    const editor = new FakeEditor();
    // A sketch that is full but for a handful of elements.
    for (let i = 0; i < MAX_SKETCH_GEOMETRY - 20; i++) editor.view.points.push({ id: `p${i}`, x: 0, y: 0, state: "under" });
    const v = failed(check({ form: form({ text: "Hallo Welt" }), view: editor.getView() }));
    expect(v).toMatchObject({ problem: { code: "tooManyOutlines", allowed: MAX_SKETCH_GEOMETRY }, field: "text", shown: true });
    expect((v.problem as Extract<TextProblem, { code: "tooManyOutlines" }>).count).toBeGreaterThan(MAX_SKETCH_GEOMETRY);
    // A short text still fits in the same sketch?  One letter has far more than 20 segments, so it does not either; an empty sketch takes both.
    expect(check({ form: form({ text: "Hallo Welt" }), view: new FakeEditor().getView() }).ok).toBe(true);
  });
});

describe("the words", () => {
  const loc = locale({ decimalComma: true });
  const say = (t: Translate, p: TextProblem) => textProblemText(t, p, loc);

  it("name the missing characters and the font, in the singular and the plural, and at most five of them", () => {
    expect(say(de, { code: "missingGlyphs", font: "Geist", chars: ["€"] })).toBe("Die Schrift Geist hat kein Zeichen für „€“. Entferne es oder wähle eine andere Schrift.");
    expect(say(de, { code: "missingGlyphs", font: "Geist Mono", chars: ["漢", "字"] })).toBe("Die Schrift Geist Mono hat keine Zeichen für „漢“, „字“. Entferne sie oder wähle eine andere Schrift.");
    expect(say(en, { code: "missingGlyphs", font: "Geist", chars: ["€"] })).toBe("The font Geist has no glyph for “€”. Remove it or choose another font.");
    expect(say(de, { code: "missingGlyphs", font: "Geist", chars: ["a", "b", "c", "d", "e", "f", "g"] })).toContain("„e“ …");
  });

  it("say what is wrong with the text, in both languages", () => {
    expect(say(de, { code: "emptyText" })).toBe("Gib den Text ein.");
    expect(say(en, { code: "emptyText" })).toBe("Enter the text.");
    expect(say(de, { code: "lineBreak" })).toContain("einzelne Zeile");
    expect(say(en, { code: "lineBreak" })).toContain("single line");
    expect(say(de, { code: "noOutline" })).toContain("nur Leerzeichen");
    expect(say(en, { code: "noOutline" })).toContain("only spaces");
  });

  it("say what is wrong with the weight, with the range", () => {
    expect(say(de, { code: "weightEmpty" })).toBe("Gib eine Schriftstärke ein, eine ganze Zahl von 100 bis 900.");
    expect(say(de, { code: "weightInteger", text: " 4,5 " })).toBe("„4,5“ ist keine Schriftstärke. Erlaubt ist eine ganze Zahl von 100 bis 900.");
    expect(say(de, { code: "weightRange", weight: 950 })).toBe("Die Schriftstärke 950 liegt außerhalb von 100 bis 900.");
    expect(say(en, { code: "weightRange", weight: 50 })).toBe("The font weight 50 is outside 100 to 900.");
  });

  it("say what is wrong with the height: its own words for empty, 0 and negative, the length field's words for the rest", () => {
    const problem = (height: string): TextProblem => failed(check({ form: form({ height }) })).problem;
    expect(say(de, problem(""))).toBe("Gib die Höhe der Großbuchstaben ein.");
    expect(say(de, problem("0"))).toBe("Die Höhe darf nicht 0 sein. Sie ist die Höhe der Großbuchstaben.");
    expect(say(en, problem("0"))).toBe("The height must not be 0. It is the height of the capital letters.");
    expect(say(de, problem("-1"))).toBe("Die Höhe muss größer als 0 sein.");
    // Not a number: the sentence every length field has, naming what was typed.
    expect(say(de, problem("zehn"))).toContain("zehn");
    expect(say(en, problem("10 kg"))).toContain("kg");
  });

  it("say the size of a text that is too wide or has too many outlines, with the numbers", () => {
    // Both numbers: how long the text would be and the longest the model allows.
    expect(say(de, { code: "tooWide", width: 1234.5 })).toBe("Der Text wäre 1234,5 mm lang. Das Modell erlaubt höchstens 500000 mm. Kürze den Text oder verkleinere die Höhe.");
    expect(textProblemText(en, { code: "tooWide", width: 1234.5 }, locale())).toBe("The text would be 1234.5 mm long. The model allows at most 500000 mm. Shorten the text or reduce the height.");
    expect(say(de, { code: "tooManyOutlines", count: 10012, allowed: 10000 })).toContain("10012 Punkte, Kurven und Umrisssegmente, erlaubt sind 10000");
    expect(say(en, { code: "tooManyOutlines", count: 10012, allowed: 10000 })).toContain("10012 points, curves and outline segments, 10000 are allowed");
  });

  it("say the state of the fonts and a refusal of the sketch", () => {
    expect(say(de, { code: "fontsLoading" })).toBe("Die Schriften werden geladen …");
    expect(say(de, { code: "fontsFailed", message: "HTTP 404" })).toBe("Die Schriften konnten nicht geladen werden: HTTP 404");
    expect(say(en, { code: "refused", message: "x" })).toBe("The text is not possible: x");
  });

  it("have a word for every problem in both languages (no missing key, no leftover placeholder)", () => {
    const some: TextProblem[] = [
      { code: "weightEmpty" },
      { code: "weightInteger", text: "x" },
      { code: "weightRange", weight: 1 },
      { code: "emptyText" },
      { code: "lineBreak" },
      { code: "noOutline" },
      { code: "missingGlyphs", font: "Geist", chars: ["a"] },
      { code: "missingGlyphs", font: "Geist", chars: ["a", "b"] },
      { code: "tooWide", width: 1 },
      { code: "tooManyOutlines", count: 2, allowed: 1 },
      { code: "fontsLoading" },
      { code: "fontsFailed", message: "m" },
      { code: "refused", message: "m" },
      failed(check({ form: form({ height: "" }) })).problem,
    ];
    for (const t of [de, en]) {
      for (const p of some) expect(say(t, p)).not.toMatch(/\{\w+\}/);
    }
  });

  it("the hint under the fields gives the width of the text", () => {
    const v = check({ form: form({ text: "Hallo" }) });
    if (!v.ok) throw new Error("expected a text");
    expect(textHintText(de, v, loc)).toMatch(/^Breite \d+,\d+ mm\. Ein Klick in die Skizze setzt den Text neu, Ziehen dreht ihn\.$/);
    expect(textHintText(en, v, locale())).toMatch(/^Width \d+\.\d+ mm\./);
  });
});
