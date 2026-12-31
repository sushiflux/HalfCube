// The check of the translations (scripts/i18n): what it finds, how the files are laid out, and that the repository's own files are in order.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { branding } from "../../../app/src/branding.ts";
import { duplicateKeys, formatDataFile, noteOf, parseDataFile, readDataFiles, readNotes } from "../../../scripts/i18n/files.ts";
import { renderGlossary, updateGlossary } from "../../../scripts/i18n/glossary-file.ts";
import { fontCharacters, offeredText, readOffered, translatedLanguages, verdictOf } from "../../../scripts/i18n/languages.ts";
import { checkTexts, countedBy, type Finding, type RuleContext } from "../../../scripts/i18n/rules.ts";
import { fileOfKey, filesOfSource, readSource, type SourceText } from "../../../scripts/i18n/source.ts";

const real = readSource();
const glyphs = fontCharacters();

const SOURCE = new Map<string, SourceText>([
  ["steps.box.title", { de: "Quader", en: "Cuboid" }],
  ["steps.box.hint", { de: "Wähle {count} Flächen in {product}.", en: "Choose {count} faces in {product}." }],
  ["steps.box.left", { de: "{count} Schritte", en: "{count} steps" }],
  ["steps.box.leftOne", { de: "1 Schritt", en: "1 step" }],
  ["steps.box.formula", { de: "Schreibe round(x) in das Feld.", en: "Write round(x) into the field." }],
  ["steps.box.material", { de: "Material", en: "Material" }],
  ["expression.decimalSign", { de: ",", en: "." }],
]);
const GOOD = {
  steps: { box: { title: "Параллелепипед", hint: "Выбери грани ({count}) в {product}.", left: { $plural: "count", one: "{count} шаг", few: "{count} шага", many: "{count} шагов", other: "{count} шага" }, leftOne: "1 шаг", formula: "Введи round(x) в поле.", material: "Материал" } },
};
const SIGN = parseDataFile("expression.json", '{"expression":{"decimalSign":","}}');

function check(box: Record<string, unknown>, { locale = "ru-RU", same = [] as string[] } = {}): Finding[] {
  const context: RuleContext = { source: SOURCE, locale, glyphs, productName: branding.name };
  return checkTexts([parseDataFile("steps/box.json", JSON.stringify({ $same: same, steps: { box: { ...GOOD.steps.box, ...box } } })), SIGN], context);
}
const errors = (found: Finding[]): string[] => found.filter((f) => f.level === "error").map((f) => `${f.kind} ${f.key}`);

describe("the check of a translation", () => {
  it("finds nothing in a good one", () => expect(errors(check({}))).toEqual([]));

  it("finds a missing and a superfluous text", () => {
    expect(errors(check({ title: undefined, other: "Что-то" }))).toEqual(["superfluous steps.box.other", "missing steps.box.title"]);
  });

  it("finds a lost, an invented and a broken placeholder and a written-out product name", () => {
    expect(errors(check({ hint: "Выбери грани в {product}." }))).toEqual(["placeholder steps.box.hint"]);
    expect(errors(check({ hint: "Выбери {count} {what} в {product}." }))).toEqual(["placeholder steps.box.hint"]);
    expect(errors(check({ title: "Параллелепипед }" }))).toEqual(["placeholder steps.box.title"]);
    expect(errors(check({ title: branding.name }))).toContain("placeholder steps.box.title");
  });

  it("finds missing, unknown and unneeded plural forms", () => {
    expect(errors(check({ left: "{count} шагов" }))).toEqual(["plural steps.box.left"]);
    expect(errors(check({ left: { $plural: "count", one: "{count} шаг", other: "{count} шага" } }))).toEqual(["plural steps.box.left"]);
    expect(errors(check({ left: { $plural: "count", one: "{count} шаг", few: "{count} шага", many: "{count} шагов", two: "{count} шага", other: "{count} шага" } }))).toEqual(["plural steps.box.left"]);
    expect(errors(check({ left: { $plural: "number", one: "{count} шаг", few: "{count} шага", many: "{count} шагов", other: "{count} шага" } }))).toEqual(["plural steps.box.left"]);
  });

  it("lets the number go only in a form that stands for one number", () => {
    // In Russian "one" is also 21.
    expect(errors(check({ left: { $plural: "count", one: "шаг", few: "{count} шага", many: "{count} шагов", other: "{count} шага" } }))).toEqual(["placeholder steps.box.left"]);
    expect(errors(check({ left: { $plural: "count", one: "un passo", other: "{count} passi" } }, { locale: "it-IT" }))).toEqual([]);
    // A language with two forms needs none: the key for exactly one is the other form.
    expect(errors(check({ left: "{count} passi" }, { locale: "it-IT" }))).toEqual([]);
  });

  it("finds an untouched English or German text unless it is named as meant", () => {
    expect(errors(check({ title: "Cuboid" }))).toEqual(["untranslated steps.box.title"]);
    expect(errors(check({ title: "Quader" }))).toEqual(["untranslated steps.box.title"]);
    expect(errors(check({ title: "Cuboid" }, { same: ["steps.box.title"] }))).toEqual([]);
    // A word may read like the German one just as well; nobody should need a worse word to pass.
    expect(errors(check({ title: "Quader" }, { same: ["steps.box.title"] }))).toEqual([]);
    expect(errors(check({}, { same: ["steps.box.title"] }))).toEqual(["file steps.box.title"]);
    // The same word in German and English is no sign of a forgotten text.
    expect(errors(check({ material: "Material" }))).toEqual([]);
  });

  it("finds a changed formula word, a letter outside the font, stray spaces and a wrong decimal sign", () => {
    expect(errors(check({ formula: "Введи округл(x) в поле." }))).toEqual(["kept steps.box.formula"]);
    expect(errors(check({ title: "直方体" }))).toEqual(["characters steps.box.title"]);
    expect(errors(check({ title: "Параллелепипед " }))).toEqual(["spaces steps.box.title"]);
    const context: RuleContext = { source: SOURCE, locale: "ru-RU", glyphs, productName: branding.name };
    expect(errors(checkTexts([parseDataFile("expression.json", '{"expression":{"decimalSign":"."}}')], context, new Set(["expression.json"])))).toEqual(["kept expression.decimalSign"]);
  });

  it("asks for no-break spaces in French punctuation, and only there", () => {
    const spaces = (locale: string, title: string): string[] =>
      errors(checkTexts([parseDataFile("steps/box.json", JSON.stringify({ steps: { box: { title } } }))], { source: SOURCE, locale, glyphs, productName: branding.name }, new Set(["steps/box.json"]))).filter((e) => e.startsWith("spaces"));
    for (const title of ["Pavé : droit", "Pavé droit ?", "« Pavé\u00a0»"]) expect(spaces("fr-FR", title)).toEqual(["spaces steps.box.title"]);
    expect(spaces("fr-FR", "«\u00a0Pavé\u00a0»\u00a0: droit\u00a0?")).toEqual([]);
    expect(spaces("es-ES", "Caja : recta")).toEqual([]);
  });

  it("points at a text that is much longer than the German one", () => {
    expect(check({ title: "Прямоугольный параллелепипед" }).filter((f) => f.kind === "length")).toHaveLength(1);
  });

  it("finds a text in the wrong file", () => {
    const context: RuleContext = { source: SOURCE, locale: "ru-RU", glyphs, productName: branding.name };
    expect(errors(checkTexts([parseDataFile("steps/hole.json", '{"steps":{"box":{"title":"Параллелепипед"}}}')], context, new Set(["steps/hole.json"])))).toEqual(["file ", "file steps.box.title"]);
  });
});

describe("the data files", () => {
  it("name a key that stands twice, which JSON itself would swallow", () => {
    expect(duplicateKeys('{"a":{"b":"1","c":"a:{\\"b\\"","b":"2"},"d":{"b":"3"}}')).toEqual(["a.b"]);
    expect(parseDataFile("x.json", "{").problems).toHaveLength(1);
  });

  it("are written in the order of the source and read back the same", () => {
    const texts = new Map<string, unknown>([["steps.box.leftOne", "1 шаг"], ["steps.box.title", "Куб"]]);
    const dir = mkdtempSync(join(tmpdir(), "translations-"));
    try {
      writeFileSync(join(dir, "box.json"), formatDataFile(texts, ["steps.box.title"], SOURCE));
      const [file] = readDataFiles("ru", dir);
      expect([...file!.texts.keys()]).toEqual(["steps.box.title", "steps.box.leftOne"]);
      expect(file!.same).toEqual(["steps.box.title"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("hold one area each, so two people never need the same file", () => {
    expect(fileOfKey("steps.extrude.title")).toBe("steps/extrude.json");
    expect(fileOfKey("main.windowLabel")).toBe("main/general.json");
    expect(fileOfKey("sketch.tools.line")).toBe("sketch.json");
    expect([...filesOfSource(real).keys()]).toEqual(expect.arrayContaining(["setup.json", "library.json", "common.json"]));
    // "main/general.json" holds the texts without a group, so no group may have the name.
    for (const key of real.keys()) expect(key).not.toMatch(/^(main|steps)\.general\./);
  });

  it("count by the number the German text counts by", () => {
    expect(countedBy("steps.box.left", SOURCE)).toBe("count");
    expect(countedBy("steps.box.leftOne", SOURCE)).toBeUndefined();
    expect(countedBy("steps.box.hint", SOURCE)).toBeUndefined();
    expect([...real.keys()].filter((key) => countedBy(key, real) !== undefined).length).toBeGreaterThan(20);
  });
});

describe("the notes for translators", () => {
  it("are given for a text from the widest group to the text itself, and not at all where there is none", () => {
    const notes = { steps: "Steps.", "steps.box": "A box.", "steps.box.title": "Short.", "steps.boxes": "Other." };
    expect(noteOf("steps.box.title", notes)).toBe("Steps. A box. Short.");
    expect(noteOf("steps.hole.title", notes)).toBe("Steps.");
    expect(noteOf("sketch.tools.line", notes)).toBeUndefined();
  });
  it("of the repository reach the texts they are about", () => {
    const notes = readNotes();
    const reached = new Set([...real.keys()].flatMap((key) => key.split(".").map((_, i, parts) => parts.slice(0, i + 1).join("."))));
    expect(Object.keys(notes).length).toBeGreaterThan(0);
    expect(Object.keys(notes).filter((key) => !reached.has(key))).toEqual([]);
  });
});

describe("the translations of the repository", () => {
  const verdicts = translatedLanguages.map((language) => verdictOf(language, real, glyphs));

  it("have no error in a language that is called finished", () => {
    for (const v of verdicts.filter((x) => x.complete)) expect(v.findings.filter((f) => f.level === "error").map((f) => `${v.language} ${f.key} ${f.message}`)).toEqual([]);
  });
  it("are offered exactly when they are finished and pass (npm run check:translations -- --write)", () => {
    expect(readOffered().replaceAll("\r\n", "\n")).toBe(offeredText(verdicts));
  });
  it("have an up-to-date glossary (npm run translations:glossary)", () => {
    expect(translatedLanguages.filter((language) => updateGlossary(language, real, true))).toEqual([]);
  });
  it("keep the words people wrote into a glossary", () => {
    const filled = renderGlossary("it", real, "").replace(/(\| `steps\.hole\.title` \|[^|]*\|[^|]*\|)  \|  \|/, "$1 Foro | a \\| b |");
    expect(filled).toContain("| Foro | a \\| b |");
    expect(renderGlossary("it", real, filled)).toBe(filled);
  });
});
