// The check of the German and English text files (scripts/i18n/catalogue.ts): every kind of mistake is named with its file and key, the type file
// follows the German texts, and a soft hyphen stays visible in the files.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { branding } from "../../../app/src/branding.ts";
import { checkCatalogue, run } from "../../../scripts/i18n/catalogue.ts";
import { formatDataFile, parseDataFile } from "../../../scripts/i18n/files.ts";

let dir: string;
let out: string;
let printed: string[];

/** The folder as the messages name it; it lies outside the repository. */
const at = (path: string): string => `${dir.replaceAll("\\", "/")}/${path}`;

function put(path: string, content: unknown): void {
  const file = join(dir, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, typeof content === "string" ? content : JSON.stringify(content));
}

const HOLE = {
  de: { title: "Bohrung", hint: "Wähle {count} Punkte in {product}.", source: `Quelle: github.com/someone/${branding.name}` },
  en: { title: "Hole", hint: "Choose {count} points.", source: `Source: https://example.org/${branding.name}` },
};
const hole = (language: "de" | "en", change: Record<string, unknown> = {}): void => put(`${language}/steps/hole.json`, { steps: { hole: { ...HOLE[language], ...change } } });

const problems = (): string[] => checkCatalogue(dir).problems;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "catalogue-"));
  out = join(dir, "messages.generated.ts");
  for (const language of ["de", "en"] as const) hole(language);
  put("de/credit.json", { credit: { before: "Gemacht mit", after: "Liebe" } });
  put("en/credit.json", { credit: { before: "Made with", after: "" } });
  put("notes.json", { "steps.hole": "A drilled hole.", "steps.hole.title": "Short." });
  printed = [];
  vi.spyOn(console, "log").mockImplementation((line: string) => void printed.push(line));
  vi.spyOn(console, "error").mockImplementation((line: string) => void printed.push(line));
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

const args = (...more: string[]): string[] => ["--dir", dir, "--out", out, ...more];

describe("the check of the German and English texts", () => {
  it("finds nothing in the files of the repository, and the type file is current", () => {
    const code = run(["--check"]);
    expect({ code, problems: printed.slice(0, -1) }).toEqual({ code: 0, problems: [] });
  });

  it("finds nothing in good files, writes the type file and then calls it current", () => {
    expect(problems()).toEqual([]);
    expect(run(args())).toBe(0);
    expect(readFileSync(out, "utf8")).toBe(
      [
        '// Written by scripts/i18n/catalogue.ts from the German texts. Do not edit; change the texts and run "npm run texts".',
        "",
        "/** The shape of the catalogue of one language. */",
        "export type Messages = {",
        "  credit: {",
        "    before: string;",
        "    after: string;",
        "  };",
        "  steps: {",
        "    hole: {",
        "      title: string;",
        "      hint: string;",
        "      source: string;",
        "    };",
        "  };",
        "};",
        "",
      ].join("\n"),
    );
    expect(run(args("--check"))).toBe(0);
  });

  it("leaves the texts of the setup out of the type", () => {
    put("de/setup.json", { setup: { title: "Installieren" } });
    put("en/setup.json", { setup: { title: "Install" } });
    expect(problems()).toEqual([]);
    expect(checkCatalogue(dir).types).not.toContain("setup");
  });

  it("names a text that English lacks or that only English has", () => {
    hole("en", { title: undefined, depth: "Depth" });
    expect(problems()).toEqual([`${at("en/steps/hole.json")} lacks steps.hole.title.`, `${at("en/steps/hole.json")} has steps.hole.depth, which ${at("de")} does not have.`]);
    expect(run(args())).toBe(1);
    expect(existsSync(out)).toBe(false);
  });

  it("names the command when the type file is not current, and writes nothing while checking", () => {
    expect(run(args("--check"))).toBe(1);
    expect(printed).toContain(`${out.replaceAll("\\", "/")} is out of date; run "npm run texts".`);
    expect(existsSync(out)).toBe(false);
    run(args());
    hole("de", { depth: "Tiefe" });
    hole("en", { depth: "Depth" });
    printed = [];
    expect(run(args("--check"))).toBe(1);
    expect(printed[0]).toBe(`${out.replaceAll("\\", "/")} is out of date; run "npm run texts".`);
  });

  it("names a key that stands twice or in the wrong file", () => {
    put("de/steps/hole.json", `{"steps":{"hole":{"title":"Bohrung","title":"Loch","hint":${JSON.stringify(HOLE.de.hint)},"source":"Quelle"}}}`);
    expect(problems()).toEqual([`${at("de/steps/hole.json")} has the key "steps.hole.title" twice.`]);

    hole("de");
    put("de/credit.json", { credit: { before: "Gemacht mit", after: "Liebe" }, steps: { hole: { title: "Loch" } } });
    expect(problems()).toContain(`${at("de/credit.json")} has steps.hole.title, which belongs in ${at("de/steps/hole.json")}.`);
    expect(problems()).toContain(`${at("de/steps/hole.json")} has steps.hole.title, which ${at("de/credit.json")} has too.`);
  });

  it("names a key that is a text and a group, or has a dot in a name", () => {
    for (const language of ["de", "en"]) {
      put(`${language}/main/general.json`, { main: { keys: "Keys" } });
      put(`${language}/main/keys.json`, { main: { keys: { title: "Keys" } } });
    }
    expect(problems()).toContain(`${at("de/main/keys.json")} has main.keys.title, but main.keys is a text already; a key is a text or a group, not both.`);
    rmSync(join(dir, "de", "main"), { recursive: true });
    rmSync(join(dir, "en", "main"), { recursive: true });

    for (const language of ["de", "en"]) put(`${language}/common.json`, { common: { "a.b": "x" } });
    expect(problems()).toContain(`${at("de/common.json")} has a dot in the name common.a.b; every part of a key is a group of its own.`);
  });

  it("names an empty text and something that is no text", () => {
    hole("de", { title: " " });
    hole("en", { source: ["a"] });
    expect(problems()).toEqual([`${at("de/steps/hole.json")}: steps.hole.title is empty.`, `${at("en/steps/hole.json")}: steps.hole.source is no text.`]);
    // Only the English text after the heart may be empty.
    hole("de");
    hole("en");
    put("de/credit.json", { credit: { before: "Gemacht mit", after: "" } });
    expect(problems()).toEqual([`${at("de/credit.json")}: credit.after is empty.`]);
  });

  it("names placeholders that differ, but lets the product name placeholder be", () => {
    hole("en", { hint: "Choose {number} points in {product}." });
    expect(problems()).toEqual([`${at("en/steps/hole.json")}: steps.hole.hint has the placeholders {number}, the German text {count}.`]);
  });

  it("names a written-out product name, except in a web address", () => {
    hole("de", { title: `${branding.name}-Bohrung` });
    expect(problems()).toEqual([`${at("de/steps/hole.json")}: steps.hole.title writes the product name; it has to be {product}.`]);
  });

  it("names the lowercase product name as a word, not inside a longer name", () => {
    const name = branding.name.toLowerCase();
    hole("de", { title: `Bohrung in ${name}` });
    hole("en", { title: `Hole in ${name}-engine` });
    expect(problems()).toEqual([`${at("de/steps/hole.json")}: steps.hole.title writes the product name; it has to be {product}.`]);
  });

  it("names a soft hyphen that nobody can see in the file", () => {
    hole("de", { title: "Bohr\u00adung" });
    expect(problems()).toEqual([expect.stringMatching(/hole\.json, line \d+, has an invisible soft hyphen; write it as \\u00ad\.$/)]);
  });

  it("names a note on a key that does not exist", () => {
    put("notes.json", { "steps.thread": "A thread.", "steps.hole": "A hole." });
    expect(problems()).toEqual([`${at("notes.json")} has a note for steps.thread, which is no text and no group of ${at("de")}.`]);
  });

  it("stops at a missing folder or a broken file instead of listing every text as lacking", () => {
    put("en/steps/hole.json", "{");
    expect(problems()).toHaveLength(1);
    expect(problems()[0]).toContain(`${at("en/steps/hole.json")} is no valid JSON:`);
    rmSync(join(dir, "en"), { recursive: true });
    expect(problems()).toEqual([`${at("en")} does not exist.`]);
    expect(run(args())).toBe(1);
    expect(existsSync(out)).toBe(false);
  });

  it("refuses an argument it does not know, so a typing mistake never writes", () => {
    expect(() => run(args("--chek"))).toThrow('Unknown argument "--chek"');
    expect(existsSync(out)).toBe(false);
  });
});

describe("a data file with a soft hyphen", () => {
  it("writes it out and reads back the same text", () => {
    const text = "Senk\u00ADdurchmesser";
    const written = formatDataFile(new Map([["steps.hole.title", text]]), [], new Map());
    expect(written).toContain("Senk\\u00addurchmesser");
    expect(written).not.toContain("\u00AD");
    expect(parseDataFile("steps/hole.json", written).texts.get("steps.hole.title")).toBe(text);
  });
});
