// The formulas of the user manual chapter on "if" in formulas (German manual and English manual, chapter 7 "Wenn-Dann"/"If-then"): every formula that
// the text prints, with the results of its tables, and the messages of its mistakes in both languages. The formulas are written once with the German
// names and read in English through NAMES, so the German and the English manual say the same. A last test reads both manuals and fails for a formula in
// that chapter (or any formula with "if(" anywhere) that is not proven here: the text cannot drift away from the program.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { documentScope } from "../../../app/src/document/expression-bindings.ts";
import { parseScalarInput, parseValueInput } from "../../../app/src/document/expression-input.ts";
import {
  evaluateExpression,
  expressionErrorText,
  nameKey,
  type EvaluateOptions,
  type ExpressionErrorCode,
  type ScopeValue,
  type ValueKind,
} from "../../../app/src/document/expressions.ts";
import { addParameter, inferParameterKind, parameterNameError, setParameterValue } from "../../../app/src/document/parameters.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { bindingRefusalText } from "../../../app/src/model/expression-texts.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { inLang, NAMES, SHELF_REFUSAL, type Lang } from "../../fixtures/manual-if/names.ts";
import { okResult, setup } from "../commands/helpers.ts";

const LANGS: readonly Lang[] = ["de", "en"];
const translate = (lang: Lang): Translate => (key, params) => formatMessage(lookup(catalogues[lang], key), params);

describe("the names of the examples", () => {
  it("are allowed parameter names in both languages", () => {
    const doc = createEmptyDocument({ rootName: "Teil", documentId: "doc-names" });
    for (const [de, en] of Object.entries(NAMES)) {
      if (de === "Brete") continue; // the typo of the mistakes, not a name of a parameter
      expect([de, parameterNameError(doc, de)]).toEqual([de, null]);
      expect([en, parameterNameError(doc, en)]).toEqual([en, null]);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Examples with parameters: the formula in a parameter, the values after each change of what it follows.

interface Row {
  /** The parameters that are typed anew (name: text), in this order. */
  readonly set: Readonly<Record<string, string>>;
  /** The values the parameters have afterwards (mm for a length, the plain number for a number). */
  readonly expect: Readonly<Record<string, number>>;
}
interface Example {
  readonly id: string;
  /** In the order they are made. unit: what the parameter is afterwards when nobody chooses (a count is a number, a length a length). */
  readonly parameters: readonly { name: string; text: string; unit: "mm" | "number" }[];
  readonly rows: readonly Row[];
  /** The parameters that are used as a count in the program: the formula must be accepted in a count field (the smallest count the field takes). */
  readonly counts?: { readonly names: readonly string[]; readonly min: number };
  /** The formulas the text prints besides the ones of the parameters (shorter forms, other spellings that give the same). */
  readonly alsoPrinted?: readonly string[];
}

const EXAMPLES: readonly Example[] = [
  {
    id: "the shelf: a count of compartments from the width, and the width of one compartment from the count",
    parameters: [
      { name: "Breite", text: "100 mm", unit: "mm" },
      { name: "Höhe", text: "100 mm", unit: "mm" },
      { name: "Rand", text: "10 mm", unit: "mm" },
      { name: "Steg", text: "5 mm", unit: "mm" },
      { name: "Fächer", text: "if(Breite >= 300 mm; 3; if(Breite >= 200 mm; 2; 1))", unit: "number" },
      { name: "Fachbreite", text: "(Breite - 2 * Rand - (Fächer - 1) * Steg) / Fächer", unit: "mm" },
    ],
    // A formula as a key is a field of the shelf (the height of a compartment, the distance between two places): worked out as a length.
    rows: [
      { set: {}, expect: { Fächer: 1, Fachbreite: 80, "Höhe - 2 * Rand": 80, "Fachbreite + Steg": 85 } },
      { set: { Breite: "199 mm" }, expect: { Fächer: 1 } },
      { set: { Breite: "200 mm" }, expect: { Fächer: 2, Fachbreite: 87.5, "Fachbreite + Steg": 92.5 } },
      { set: { Breite: "250 mm" }, expect: { Fächer: 2 } },
      { set: { Breite: "299 mm" }, expect: { Fächer: 2 } },
      { set: { Breite: "300 mm" }, expect: { Fächer: 3, Fachbreite: 90, "Fachbreite + Steg": 95 } },
      { set: { Breite: "500 mm" }, expect: { Fächer: 3 } },
      { set: { Breite: "100 mm" }, expect: { Fächer: 1, Fachbreite: 80 } },
    ],
    counts: { names: ["Fächer"], min: 1 },
  },
  {
    id: "the shelf with the questions in the wrong order: 300 mm never gives 3",
    parameters: [
      { name: "Breite", text: "100 mm", unit: "mm" },
      { name: "Fächer", text: "if(Breite >= 200 mm; 2; if(Breite >= 300 mm; 3; 1))", unit: "number" },
    ],
    rows: [
      { set: {}, expect: { Fächer: 1 } },
      { set: { Breite: "200 mm" }, expect: { Fächer: 2 } },
      { set: { Breite: "300 mm" }, expect: { Fächer: 2 } },
      { set: { Breite: "400 mm" }, expect: { Fächer: 2 } },
    ],
  },
  {
    id: "the shelf the other way round: the smallest limit first, with < (the same result as the right order with >=)",
    parameters: [
      { name: "Breite", text: "100 mm", unit: "mm" },
      { name: "Fächer", text: "if(Breite < 200 mm; 1; if(Breite < 300 mm; 2; 3))", unit: "number" },
    ],
    rows: [
      { set: {}, expect: { Fächer: 1 } },
      { set: { Breite: "199 mm" }, expect: { Fächer: 1 } },
      { set: { Breite: "200 mm" }, expect: { Fächer: 2 } },
      { set: { Breite: "299 mm" }, expect: { Fächer: 2 } },
      { set: { Breite: "300 mm" }, expect: { Fächer: 3 } },
      { set: { Breite: "400 mm" }, expect: { Fächer: 3 } },
    ],
  },
  {
    id: "greater than and greater than or equal differ exactly at the limit",
    parameters: [
      { name: "Breite", text: "100 mm", unit: "mm" },
      { name: "Über", text: "if(Breite > 200 mm; 2; 1)", unit: "number" },
      { name: "Ab", text: "if(Breite >= 200 mm; 2; 1)", unit: "number" },
    ],
    rows: [
      { set: { Breite: "199 mm" }, expect: { Über: 1, Ab: 1 } },
      { set: { Breite: "200 mm" }, expect: { Über: 1, Ab: 2 } },
      { set: { Breite: "201 mm" }, expect: { Über: 2, Ab: 2 } },
      // 20 cm and 200 mm are the same width: tiny leftovers of a calculation do not decide a comparison
      { set: { Breite: "20 cm" }, expect: { Über: 1, Ab: 2 } },
    ],
  },
  {
    id: "a box with a lid: the screws from the length, the distance of the screws from the count (never divided by 0: there are at least 2)",
    parameters: [
      { name: "Länge", text: "100 mm", unit: "mm" },
      { name: "Rand", text: "10 mm", unit: "mm" },
      { name: "Schrauben", text: "if(Länge >= 200 mm; 4; if(Länge >= 120 mm; 3; 2))", unit: "number" },
      { name: "Schraubenabstand", text: "(Länge - 2 * Rand) / (Schrauben - 1)", unit: "mm" },
    ],
    rows: [
      { set: {}, expect: { Schrauben: 2, Schraubenabstand: 80 } },
      { set: { Länge: "120 mm" }, expect: { Schrauben: 3, Schraubenabstand: 50 } },
      { set: { Länge: "160 mm" }, expect: { Schrauben: 3, Schraubenabstand: 70 } },
      { set: { Länge: "200 mm" }, expect: { Schrauben: 4, Schraubenabstand: 60 } },
      { set: { Länge: "230 mm" }, expect: { Schrauben: 4, Schraubenabstand: 70 } },
    ],
    counts: { names: ["Schrauben"], min: 2 },
  },
  {
    id: "a table: the thickness of the legs from the length, a length as the result",
    parameters: [
      { name: "Länge", text: "800 mm", unit: "mm" },
      { name: "Beindicke", text: "if(Länge > 1500 mm; 60 mm; if(Länge > 1000 mm; 45 mm; 30 mm))", unit: "mm" },
    ],
    rows: [
      { set: {}, expect: { Beindicke: 30 } },
      { set: { Länge: "1000 mm" }, expect: { Beindicke: 30 } },
      { set: { Länge: "1200 mm" }, expect: { Beindicke: 45 } },
      { set: { Länge: "1500 mm" }, expect: { Beindicke: 45 } },
      { set: { Länge: "1800 mm" }, expect: { Beindicke: 60 } },
    ],
  },
  {
    id: "an if in the middle of a calculation: the hole for a screw is the screw plus a clearance that depends on its size",
    parameters: [
      { name: "Schraube", text: "4 mm", unit: "mm" },
      { name: "Loch", text: "Schraube + if(Schraube <= 5 mm; 1 mm; 2 mm)", unit: "mm" },
    ],
    rows: [
      { set: {}, expect: { Loch: 5 } },
      { set: { Schraube: "5 mm" }, expect: { Loch: 6 } },
      { set: { Schraube: "6 mm" }, expect: { Loch: 8 } },
      { set: { Schraube: "8 mm" }, expect: { Loch: 10 } },
    ],
  },
  {
    id: "a flange: the holes of the circle from the diameter",
    parameters: [
      { name: "Durchmesser", text: "100 mm", unit: "mm" },
      { name: "Löcher", text: "if(Durchmesser >= 150 mm; 8; if(Durchmesser >= 80 mm; 6; 4))", unit: "number" },
    ],
    rows: [
      { set: { Durchmesser: "60 mm" }, expect: { Löcher: 4 } },
      { set: { Durchmesser: "79 mm" }, expect: { Löcher: 4 } },
      { set: { Durchmesser: "80 mm" }, expect: { Löcher: 6 } },
      { set: { Durchmesser: "100 mm" }, expect: { Löcher: 6, "Durchmesser / 2 - 12 mm": 38 } },
      { set: { Durchmesser: "149 mm" }, expect: { Löcher: 6 } },
      { set: { Durchmesser: "150 mm" }, expect: { Löcher: 8, "Durchmesser / 2 - 12 mm": 63 } },
      { set: { Durchmesser: "200 mm" }, expect: { Löcher: 8 } },
    ],
    counts: { names: ["Löcher"], min: 2 },
  },
  {
    id: "two conditions with or: the board gets thicker when it is wide or tall",
    parameters: [
      { name: "Breite", text: "500 mm", unit: "mm" },
      { name: "Höhe", text: "1000 mm", unit: "mm" },
      { name: "Dicke", text: "if(Breite > 600 mm or Höhe > 1200 mm; 25 mm; 19 mm)", unit: "mm" },
    ],
    rows: [
      { set: {}, expect: { Dicke: 19 } },
      { set: { Breite: "600 mm", Höhe: "1200 mm" }, expect: { Dicke: 19 } },
      { set: { Breite: "700 mm", Höhe: "1000 mm" }, expect: { Dicke: 25 } },
      { set: { Breite: "500 mm", Höhe: "1300 mm" }, expect: { Dicke: 25 } },
      { set: { Breite: "700 mm", Höhe: "1300 mm" }, expect: { Dicke: 25 } },
    ],
  },
  {
    id: "two conditions with and: a second row of compartments only for a shelf that is wide and tall",
    parameters: [
      { name: "Breite", text: "100 mm", unit: "mm" },
      { name: "Höhe", text: "300 mm", unit: "mm" },
      { name: "Reihen", text: "if(Breite >= 200 mm and Höhe >= 400 mm; 2; 1)", unit: "number" },
    ],
    rows: [
      { set: {}, expect: { Reihen: 1 } },
      { set: { Breite: "300 mm" }, expect: { Reihen: 1 } },
      { set: { Breite: "100 mm", Höhe: "500 mm" }, expect: { Reihen: 1 } },
      { set: { Breite: "300 mm", Höhe: "500 mm" }, expect: { Reihen: 2 } },
      { set: { Breite: "200 mm", Höhe: "400 mm" }, expect: { Reihen: 2 } },
    ],
    counts: { names: ["Reihen"], min: 1 },
  },
  {
    id: "and before or: without brackets the and is read first, with brackets the or",
    parameters: [
      { name: "Breite", text: "500 mm", unit: "mm" },
      { name: "Höhe", text: "1300 mm", unit: "mm" },
      { name: "Tiefe", text: "300 mm", unit: "mm" },
      { name: "Dicke", text: "if(Höhe > 1200 mm or Breite > 600 mm and Tiefe > 400 mm; 25 mm; 19 mm)", unit: "mm" },
      { name: "Klammer", text: "if((Höhe > 1200 mm or Breite > 600 mm) and Tiefe > 400 mm; 25 mm; 19 mm)", unit: "mm" },
    ],
    rows: [
      { set: {}, expect: { Dicke: 25, Klammer: 19 } },
      { set: { Tiefe: "500 mm" }, expect: { Dicke: 25, Klammer: 25 } },
      { set: { Höhe: "1000 mm", Tiefe: "300 mm", Breite: "700 mm" }, expect: { Dicke: 19, Klammer: 19 } },
    ],
  },
  {
    id: "the same shelf without if: one compartment for every 100 mm, at least 1 and at most 4",
    parameters: [
      { name: "Breite", text: "50 mm", unit: "mm" },
      { name: "Fächer", text: "min(4; max(1; floor(Breite / 100 mm)))", unit: "number" },
    ],
    rows: [
      { set: {}, expect: { Fächer: 1 } },
      { set: { Breite: "100 mm" }, expect: { Fächer: 1 } },
      { set: { Breite: "199 mm" }, expect: { Fächer: 1 } },
      { set: { Breite: "200 mm" }, expect: { Fächer: 2 } },
      { set: { Breite: "300 mm" }, expect: { Fächer: 3 } },
      { set: { Breite: "400 mm" }, expect: { Fächer: 4 } },
      { set: { Breite: "500 mm" }, expect: { Fächer: 4 } },
    ],
    counts: { names: ["Fächer"], min: 1 },
  },
];

function parameterValue(store: DocumentStore, name: string): { value: number; unit: string } {
  const p = store.getSnapshot().parameters.find((q) => nameKey(q.name) === nameKey(name));
  if (!p) throw new Error(`no parameter ${name}`);
  return p.value;
}

describe.each(LANGS)("the examples of the manual with parameters (%s)", (lang) => {
  it.each(EXAMPLES.map((e) => [e.id, e] as const))("%s", (_id, example) => {
    const store = new DocumentStore(createEmptyDocument({ rootName: "Teil", documentId: "doc-manual-if" }));
    const name = (n: string): string => inLang(lang, n);
    const idOf = (n: string): string => store.getSnapshot().parameters.find((q) => nameKey(q.name) === nameKey(name(n)))!.id;
    for (const p of example.parameters) {
      // Nobody chooses the unit: the program decides as the parameter dialog does (a formula that gives a plain number is a number).
      const text = inLang(lang, p.text);
      const kind = inferParameterKind(store.getSnapshot(), text);
      const made = addParameter(store, name(p.name), text, kind);
      expect(made, `${name(p.name)} = ${text}`).toMatchObject({ ok: true });
      expect([name(p.name), parameterValue(store, name(p.name)).unit]).toEqual([name(p.name), p.unit]);
    }
    /** What a key of `expect` is now: a parameter, or else a formula typed into a field of the model (a length). */
    const valueNow = (key: string): number => {
      const doc = store.getSnapshot();
      if (doc.parameters.some((q) => nameKey(q.name) === nameKey(name(key)))) return parameterValue(store, name(key)).value;
      const read = parseValueInput(inLang(lang, key), { kind: "length", settings: doc.settings, scope: documentScope(doc) });
      if (!read.ok) throw new Error(`the field formula "${key}" is not accepted: ${read.error}`);
      return read.value.value;
    };
    for (const row of example.rows) {
      for (const [n, text] of Object.entries(row.set)) expect(setParameterValue(store, idOf(n), text), `${name(n)} := ${text}`).toMatchObject({ ok: true });
      const at = `${Object.entries(row.set).map(([n, t]) => `${name(n)} = ${t}`).join(", ")}`;
      for (const [n, value] of Object.entries(row.expect)) expect([at, inLang(lang, n), valueNow(n)]).toEqual([at, inLang(lang, n), value]);
      for (const n of example.counts?.names ?? []) {
        // The parameter is a count: the field of a pattern takes it by name, and the formula itself in the same field.
        const doc = store.getSnapshot();
        const count = { min: example.counts!.min, max: 500 };
        const byName = parseScalarInput(name(n), { settings: doc.settings, scope: documentScope(doc), count });
        expect(byName, `${at}: the count ${name(n)}`).toMatchObject({ ok: true, value: { value: row.expect[n] ?? valueNow(n) } });
        const formula = example.parameters.find((p) => p.name === n)!.text;
        const typed = parseScalarInput(inLang(lang, formula), { settings: doc.settings, scope: documentScope(doc), count });
        expect(typed, `${at}: the formula of ${name(n)} in a count field`).toMatchObject({ ok: true });
      }
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------
// The parts of an if, in the words the text uses.

const len = (value: number): ScopeValue => ({ value, kind: "length" });
const num = (value: number): ScopeValue => ({ value, kind: "scalar" });
const scopeOf = (lang: Lang, values: Record<string, ScopeValue>): Pick<EvaluateOptions, "resolve"> => {
  const map = new Map(Object.entries(values).map(([n, v]) => [nameKey(inLang(lang, n)), v] as const));
  return { resolve: (key) => map.get(key) };
};
const valueOf = (lang: Lang, text: string, values: Record<string, ScopeValue>, expected?: ValueKind): number => {
  const r = evaluateExpression(inLang(lang, text), { ...scopeOf(lang, values), ...(expected ? { expected } : {}) });
  if (!r.ok) throw new Error(`"${text}" failed: ${r.error.code}`);
  return r.value;
};

/** The formulas of the basics (the short section on "if" in the chapter on formulas, and the chapter on counts) with what they give. */
const BASICS: readonly { text: string; values: Record<string, ScopeValue>; expected: number; kind?: ValueKind }[] = [
  { text: "if(Breite >= 200 mm; 2; 1)", values: { Breite: len(100) }, expected: 1 },
  { text: "if(Breite >= 200 mm; 2; 1)", values: { Breite: len(200) }, expected: 2 },
  { text: "if(Breite >= 200 mm; 4; 2)", values: { Breite: len(100) }, expected: 2 },
  { text: "if(Breite >= 200 mm; 4; 2)", values: { Breite: len(250) }, expected: 4 },
  { text: "if(Breite < 200 mm; 1; 2)", values: { Breite: len(100) }, expected: 1 },
  { text: "if(Breite < 200 mm; 1; 2)", values: { Breite: len(200) }, expected: 2 },
  { text: "if(n = 1; 0 mm; 5 mm)", values: { n: num(1) }, expected: 0 },
  { text: "if(n = 1; 0 mm; 5 mm)", values: { n: num(2) }, expected: 5 },
  { text: "if(Breite > 200 mm and Tiefe > 100 mm; 2; 1)", values: { Breite: len(250), Tiefe: len(150) }, expected: 2 },
  { text: "if(Breite > 200 mm and Tiefe > 100 mm; 2; 1)", values: { Breite: len(250), Tiefe: len(100) }, expected: 1 },
  { text: "if(Breite > 200 mm or Tiefe > 100 mm; 2; 1)", values: { Breite: len(100), Tiefe: len(150) }, expected: 2 },
  { text: "if(Breite > 200 mm or Tiefe > 100 mm; 2; 1)", values: { Breite: len(100), Tiefe: len(100) }, expected: 1 },
  { text: "if(not (Breite > 200 mm); 1; 2)", values: { Breite: len(200) }, expected: 1 },
  { text: "if(not (Breite > 200 mm); 1; 2)", values: { Breite: len(300) }, expected: 2 },
  // the first step of building a stair formula: one question, then the next question replaces the last result
  { text: "if(Breite >= 300 mm; 3; 1)", values: { Breite: len(100) }, expected: 1 },
  { text: "if(Breite >= 300 mm; 3; 1)", values: { Breite: len(200) }, expected: 1 },
  { text: "if(Breite >= 300 mm; 3; 1)", values: { Breite: len(300) }, expected: 3 },
  // not (A > B) says the same as A <= B
  { text: "if(Breite <= 200 mm; 1; 2)", values: { Breite: len(200) }, expected: 1 },
  { text: "if(Breite <= 200 mm; 1; 2)", values: { Breite: len(300) }, expected: 2 },
  { text: "if(Breite >= 400 mm; 4; if(Breite >= 200 mm; 2; 1))", values: { Breite: len(400) }, expected: 4 },
  { text: "if(Breite >= 400 mm; 4; if(Breite >= 200 mm; 2; 1))", values: { Breite: len(300) }, expected: 2 },
  { text: "if(Breite >= 400 mm; 4; if(Breite >= 200 mm; 2; 1))", values: { Breite: len(100) }, expected: 1 },
  { text: "if(n = 0; 0; 10 / n)", values: { n: num(0) }, expected: 0 },
  { text: "if(n = 0; 0; 10 / n)", values: { n: num(4) }, expected: 2.5 },
  { text: "1 + if(n > 3; 2; 1)", values: { n: num(4) }, expected: 3 },
  { text: "1 + if(n > 3; 2; 1)", values: { n: num(3) }, expected: 2 },
  { text: "Breite > 100 mm and Breite < 200 mm", values: { Breite: len(150) }, expected: Number.NaN },
  // equal within the rounding of a calculation: 20 cm are 200 mm
  { text: "if(Breite = 200 mm; 1; 0)", values: { Breite: len(200) }, expected: 1 },
  { text: "if(20 cm = 200 mm; 1; 0)", values: {}, expected: 1 },
  { text: "if(Breite >= 200; 2; 1)", values: { Breite: len(200) }, expected: 2 },
  { text: "floor(Breite / 80 mm)", values: { Breite: len(200) }, expected: 2, kind: "scalar" },
];

describe.each(LANGS)("the basics of if (%s)", (lang) => {
  it.each(BASICS.filter((b) => !Number.isNaN(b.expected)).map((b) => [`${b.text} with ${JSON.stringify(b.values)}`, b] as const))("%s", (_name, basic) => {
    expect(valueOf(lang, basic.text, basic.values, basic.kind)).toBe(basic.expected);
  });

  it("a number without a unit next to a length is read in the unit of the document, and the stored formula says so", () => {
    const doc = createEmptyDocument({ rootName: "Teil", documentId: "doc-unit" });
    const store = new DocumentStore(doc);
    const w = inLang(lang, "Breite");
    expect(addParameter(store, w, "250 mm")).toMatchObject({ ok: true });
    const typed = parseScalarInput(inLang(lang, "if(Breite >= 200; 2; 1)"), { settings: store.getSnapshot().settings, scope: documentScope(store.getSnapshot()) });
    expect(typed).toMatchObject({ ok: true, value: { value: 2, expression: inLang(lang, "if(Breite >= 200 mm; 2; 1)") } });
  });

  it("two comparisons are joined with and; the range of a width is 150 mm inside 100 to 200 mm and not 250 mm", () => {
    const range = "if(Breite > 100 mm and Breite < 200 mm; 1; 0)";
    expect(valueOf(lang, range, { Breite: len(150) })).toBe(1);
    expect(valueOf(lang, range, { Breite: len(250) })).toBe(0);
    expect(valueOf(lang, range, { Breite: len(100) })).toBe(0);
  });

  it("writing if in capitals or a comma with a space behind it also works; the words are the same in every language", () => {
    expect(valueOf(lang, "IF(Breite >= 200 mm AND Höhe >= 100 mm; 2; 1)", { Breite: len(200), Höhe: len(100) })).toBe(2);
    expect(valueOf(lang, "if(Breite >= 200 mm, 2, 1)", { Breite: len(200) })).toBe(2);
  });
});

describe("a number or a length as the result", () => {
  it("if(…; 2; 1) in a parameter that was made a length gives 2 mm, and a count field refuses it; as a number it is accepted", () => {
    for (const lang of LANGS) {
      const store = new DocumentStore(createEmptyDocument({ rootName: "Teil", documentId: "doc-kind" }));
      const t = translate(lang);
      const n = (name: string): string => inLang(lang, name);
      expect(addParameter(store, n("Breite"), "250 mm")).toMatchObject({ ok: true });
      // chosen "mm" by hand: "2" is read as the length 2 mm
      expect(addParameter(store, n("Fächer"), inLang(lang, "if(Breite >= 200 mm; 2; 1)"), "length")).toMatchObject({ ok: true, parameter: { value: { value: 2, unit: "mm" } } });
      const doc = store.getSnapshot();
      const byName = parseScalarInput(n("Fächer"), { settings: doc.settings, scope: documentScope(doc), count: { min: 1, max: 500 } });
      if (byName.ok || byName.error !== "expression" || !byName.expression) throw new Error("the count field should refuse a length");
      expect([byName.expression.code, expressionErrorText(byName.expression, t)]).toEqual([
        "resultKind",
        lang === "de" ? "Erwartet wird: Zahl. Die Formel ergibt: Länge." : "Expected: number. The formula gives: length.",
      ]);
      // the kind of a parameter stays as it was made: a number refuses a length (the same message), a length takes a bare 2 as 2 mm
      expect(addParameter(store, n("Zahlfach"), "2", "scalar")).toMatchObject({ ok: true, parameter: { value: { value: 2, unit: "number" } } });
      const refusedLength = setParameterValue(store, store.getSnapshot().parameters.find((q) => nameKey(q.name) === nameKey(n("Zahlfach")))!.id, inLang(lang, "if(Breite >= 200 mm; 2 mm; 1 mm)"));
      if (refusedLength.ok || refusedLength.error !== "expression" || !refusedLength.expression) throw new Error("a number should refuse a length");
      expect(expressionErrorText(refusedLength.expression, t)).toBe(lang === "de" ? "Erwartet wird: Zahl. Die Formel ergibt: Länge." : "Expected: number. The formula gives: length.");
      // the length parameter of this example took the bare 2 as 2 mm when it was made
      // a length field takes the number as a length
      expect(parseValueInput(inLang(lang, "if(Breite >= 200 mm; 2; 1)"), { kind: "length", settings: doc.settings, scope: documentScope(doc) })).toMatchObject({ ok: true, value: { value: 2, unit: "mm" } });
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------
// The mistakes: what is typed, what the field says in both languages, what to do.

interface Mistake {
  readonly text: string;
  readonly code: ExpressionErrorCode;
  readonly de: string;
  readonly en: string;
  /** What the field holds; a count field (count) takes a whole number from 1. */
  readonly expected?: ValueKind;
  readonly count?: boolean;
  /** The values of the names when they are not the ones of WIDTHS. */
  readonly values?: Record<string, ScopeValue>;
  /** The fix and what it gives (checked as well). */
  readonly fixed: { text: string; value: number };
}
const WIDTHS = { Breite: len(200), Höhe: len(100), Fächer: num(2) };
const MISTAKES: readonly Mistake[] = [
  {
    text: "if(Breite >= 200 mm; 2,1)",
    code: "ifParts",
    de: "„if“ braucht genau drei Teile, getrennt mit Semikolon: if(Bedingung; Wert, wenn sie stimmt; Wert, wenn nicht). Gefunden: 2.",
    en: "“if” needs exactly three parts, separated by semicolons: if(condition; value if true; value if not). Found: 2.",
    fixed: { text: "if(Breite >= 200 mm; 2; 1)", value: 2 },
  },
  {
    text: "wenn(Breite >= 200 mm; 2; 1)",
    code: "foreignWord",
    de: "Schreib „if“ statt „wenn“. Die Wörter der Formeln sind in jeder Sprache gleich.",
    en: "Write “if” instead of “wenn”. The words of formulas are the same in every language.",
    fixed: { text: "if(Breite >= 200 mm; 2; 1)", value: 2 },
  },
  {
    text: "if(Breite >= 200 mm und Höhe >= 100 mm; 2; 1)",
    code: "foreignWord",
    de: "Schreib „and“ statt „und“. Die Wörter der Formeln sind in jeder Sprache gleich.",
    en: "Write “and” instead of “und”. The words of formulas are the same in every language.",
    fixed: { text: "if(Breite >= 200 mm and Höhe >= 100 mm; 2; 1)", value: 2 },
  },
  {
    text: "if(Breite >= 200 mm then 2 else 1)",
    code: "elseWord",
    de: "„then“ brauchst du nicht. Trenne die Teile mit Semikolon: if(Bedingung; Wert, wenn sie stimmt; Wert, wenn nicht).",
    en: "You do not need “then”. Separate the parts with semicolons: if(condition; value if true; value if not).",
    fixed: { text: "if(Breite >= 200 mm; 2; 1)", value: 2 },
  },
  {
    text: "if(100 mm < Breite < 300 mm; 2; 1)",
    code: "chainedComparison",
    de: "Hier ist ein zweiter Vergleich. Verbinde beide mit „and“, zum Beispiel A > 1 and A < 3.",
    en: "This is a second comparison. Join the two with “and”, for example A > 1 and A < 3.",
    fixed: { text: "if(Breite > 100 mm and Breite < 300 mm; 2; 1)", value: 2 },
  },
  {
    text: "if(Breite => 200 mm; 2; 1)",
    code: "unexpectedToken",
    de: "Hier passt „>“ nicht.",
    en: "“>” does not fit here.",
    fixed: { text: "if(Breite >= 200 mm; 2; 1)", value: 2 },
  },
  {
    text: "if(Breite >= 200 mm; 2; 1",
    code: "unclosedParen",
    de: "Diese Klammer wird nicht geschlossen.",
    en: "This bracket is never closed.",
    fixed: { text: "if(Breite >= 200 mm; 2; 1)", value: 2 },
  },
  {
    text: "if Breite >= 200 mm; 2; 1",
    code: "unexpectedToken",
    de: "Hier passt „Breite“ nicht.",
    en: "“Breite” does not fit here.",
    fixed: { text: "if(Breite >= 200 mm; 2; 1)", value: 2 },
  },
  {
    text: "Breite >= 200 mm",
    code: "truthResult",
    expected: "scalar",
    de: "Die Formel ist nur ein Vergleich und ergibt keinen Wert. Erwartet wird: Zahl. Zum Beispiel if(Breite >= 200 mm; 2; 1).",
    en: "The formula is only a comparison and gives no value. Expected: number. For example if(Width >= 200 mm; 2; 1).",
    fixed: { text: "if(Breite >= 200 mm; 2; 1)", value: 2 },
  },
  {
    text: "if(Breite; 2; 1)",
    code: "conditionNeeded",
    de: "„Breite“ ist keine Bedingung. Vergleiche zwei Werte, zum Beispiel Breite >= 200 mm.",
    en: "“Breite” is not a condition. Compare two values, for example Width >= 200 mm.",
    fixed: { text: "if(Breite >= 200 mm; 2; 1)", value: 2 },
  },
  {
    text: "if(Fächer > 2 mm; 1; 0)",
    code: "dimensionMismatch",
    de: "Zahl > Länge geht nicht.",
    en: "number > length is not possible.",
    fixed: { text: "if(Fächer > 2; 1; 0)", value: 0 },
  },
  {
    text: "if(Breite >= 200 mm; 2 mm; 1)",
    code: "resultKind",
    expected: "scalar",
    count: true,
    de: "Erwartet wird: Zahl. Die Formel ergibt: Länge.",
    en: "Expected: number. The formula gives: length.",
    fixed: { text: "if(Breite >= 200 mm; 2; 1)", value: 2 },
  },
  {
    text: "if(Breite >= 200 mm; 2 mm; 1 mm)",
    code: "resultKind",
    expected: "scalar",
    de: "Erwartet wird: Zahl. Die Formel ergibt: Länge.",
    en: "Expected: number. The formula gives: length.",
    fixed: { text: "if(Breite >= 200 mm; 2; 1)", value: 2 },
  },
  {
    text: "Breite / 100 mm",
    values: { Breite: len(250) },
    code: "countNotWhole",
    expected: "scalar",
    count: true,
    de: "Eine Anzahl muss eine ganze Zahl sein, die Formel ergibt 2,5. Mit round(…), floor(…) oder ceil(…) legst du fest, wie gerundet wird.",
    en: "A count must be a whole number, the formula gives 2.5. Use round(…), floor(…) or ceil(…) to say how to round.",
    fixed: { text: "floor(Breite / 100 mm)", value: 2 },
  },
  {
    text: "if(Breite >= 400 mm; 0; 1)",
    values: { Breite: len(400) },
    code: "countTooSmall",
    expected: "scalar",
    count: true,
    de: "Die Formel ergibt 0. Hier ist mindestens 1 nötig.",
    en: "The formula gives 0. At least 1 is needed here.",
    fixed: { text: "if(Breite >= 400 mm; 1; 2)", value: 1 },
  },
  {
    text: "if(Brete >= 200 mm; 2; 1)",
    code: "unknownName",
    de: "„Brete“ ist weder ein Parameter noch ein Maß.",
    en: "“Wdith” is neither a parameter nor a dimension.",
    fixed: { text: "if(Breite >= 200 mm; 2; 1)", value: 2 },
  },
  {
    text: "if(Breite >= 200 mm; Fächer; 5 mm)",
    code: "branchKinds",
    de: "Beide Werte von „if“ müssen dieselbe Größe haben: Zahl und Länge gehen nicht zusammen.",
    en: "Both values of “if” must be of the same kind: number and length do not go together.",
    fixed: { text: "if(Breite >= 200 mm; Fächer; 5)", value: 2 },
  },
];

describe.each(LANGS)("the mistakes and what the field says (%s)", (lang) => {
  it.each(MISTAKES.map((m) => [m.text, m] as const))("%s", (_name, mistake) => {
    // The decimal comma of the German manual: "2,1" and "2,5" are decimals in German and English alike; the text is the same in both manuals.
    const text = inLang(lang, mistake.text);
    const scope = scopeOf(lang, { ...WIDTHS, ...mistake.values });
    const field = { ...(mistake.expected ? { expected: mistake.expected } : {}), ...(mistake.count ? { count: { min: 1, max: 500 } } : {}) };
    const r = evaluateExpression(text, { ...scope, ...field, decimalComma: lang === "de" });
    if (r.ok) throw new Error(`"${text}" should fail but gave ${r.value}`);
    expect(r.error.code).toBe(mistake.code);
    expect(expressionErrorText(r.error, translate(lang))).toBe(lang === "de" ? mistake.de : inLang(lang, mistake.en));
    const fixed = evaluateExpression(inLang(lang, mistake.fixed.text), { ...scope, ...field });
    expect(fixed, `${mistake.fixed.text}`).toMatchObject({ ok: true, value: mistake.fixed.value });
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------
// The program against the real model: bodies that follow the formula, and a change that would give a count of 0.

const REFUSAL = {
  de: "Die Formel „Fächer“ vom Feld „Anzahl“ von Muster1 lässt sich dann nicht mehr berechnen oder ergibt einen unzulässigen Wert. Die Formel ergibt 0. Hier ist mindestens 1 nötig.",
  en: "The formula “Fächer” of the field “Count” of Muster1 could then no longer be calculated or would give a value that is not allowed. The formula gives 0. At least 1 is needed here.",
} as const;

describe.each(LANGS)("the shelf refuses a width that would give no compartment (%s)", (lang) => {
  it("names the formula of the compartment width that would divide by 0, and nothing changes", () => {
    const store = new DocumentStore(createEmptyDocument({ rootName: "Teil", documentId: "doc-shelf-zero" }));
    const n = (name: string): string => inLang(lang, name);
    for (const [name, text] of [["Breite", "100 mm"], ["Rand", "10 mm"], ["Steg", "5 mm"], ["Fächer", "if(Breite >= 400 mm; 0; 1)"], ["Fachbreite", "(Breite - 2 * Rand - (Fächer - 1) * Steg) / Fächer"]] as const) {
      const made = addParameter(store, n(name), inLang(lang, text), inferParameterKind(store.getSnapshot(), inLang(lang, text)));
      expect(made).toMatchObject({ ok: true });
    }
    const width = store.getSnapshot().parameters.find((q) => nameKey(q.name) === nameKey(n("Breite")))!.id;
    expect(setParameterValue(store, width, "399 mm")).toMatchObject({ ok: true });
    const before = store.getSnapshot();
    const refused = setParameterValue(store, width, "400 mm");
    if (refused.ok || refused.field !== "value" || refused.error !== "refused") throw new Error("the change to 400 mm should be refused");
    expect(store.getSnapshot()).toBe(before);
    expect(bindingRefusalText(translate(lang), refused.refusal)).toContain(SHELF_REFUSAL[lang]);
  });
});

describe("a pattern of bodies whose count follows the formula (the model with the stand-in engine)", () => {
  it("has 1, 2 and 3 bodies at 100, 200 and 300 mm: the number of bodies follows the formula in both directions", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const parameter = async (name: string, value: string) => okResult<{ parameter: { id: string } }>(await commands.run("parameter.add", { name, value }));
    const width = (await parameter("Breite", "100 mm")).parameter.id;
    const compartments = (await parameter("Fächer", "if(Breite >= 300 mm; 3; if(Breite >= 200 mm; 2; 1))")).parameter;
    expect(store.getSnapshot().parameters.find((p) => p.id === compartments.id)!.value).toEqual({ value: 1, unit: "number" });
    okResult(await commands.run("pattern.create", { objects: ["b1"], direction1: { kind: "originAxis", axis: "x" }, count1: "Fächer", spacing1: "30 mm" }));
    const bodies = (): number => store.getSnapshot().components.flatMap((c) => c.bodies).length;
    expect(bodies()).toBe(1);
    for (const [mm, count] of [[200, 2], [300, 3], [100, 1], [250, 2]] as const) {
      expect(await commands.run("parameter.set", { id: width, value: `${mm} mm` })).toMatchObject({ ok: true });
      expect([mm, bodies()]).toEqual([mm, count]);
    }
  });

  it("a formula that gives 0 for a wider shelf is accepted while the width is small (the value that is not chosen is not calculated) and refused when the width reaches the limit", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const width = okResult<{ parameter: { id: string } }>(await commands.run("parameter.add", { name: "Breite", value: "100 mm" })).parameter.id;
    okResult(await commands.run("parameter.add", { name: "Fächer", value: "if(Breite >= 400 mm; 0; 1)" }));
    okResult(await commands.run("pattern.create", { objects: ["b1"], direction1: { kind: "originAxis", axis: "x" }, count1: "Fächer", spacing1: "30 mm" }));
    expect(await commands.run("parameter.set", { id: width, value: "399 mm" })).toMatchObject({ ok: true });
    const before = store.getSnapshot();
    const refused = setParameterValue(store, width, "400 mm");
    if (refused.ok || refused.field !== "value" || refused.error !== "refused") throw new Error("the change to 400 mm should be refused");
    // Nothing changed: the width, the formula and the bodies are as they were.
    expect(store.getSnapshot()).toBe(before);
    expect(bindingRefusalText(translate("de"), refused.refusal)).toBe(REFUSAL.de);
    expect(bindingRefusalText(translate("en"), refused.refusal)).toBe(REFUSAL.en);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Conditions the text quotes on their own (without the rest of the if): whether they hold for the values the text names.

const CONDITIONS: readonly { text: string; values: Record<string, ScopeValue>; holds: boolean }[] = [
  { text: "Breite >= 200 mm", values: { Breite: len(200) }, holds: true },
  { text: "Breite >= 200 mm", values: { Breite: len(199) }, holds: false },
  { text: "Breite > 200 mm", values: { Breite: len(200) }, holds: false },
  { text: "Breite < 200 mm", values: { Breite: len(199) }, holds: true },
  { text: "Breite <= 200 mm", values: { Breite: len(200) }, holds: true },
  { text: "Breite = 200 mm", values: { Breite: len(200) }, holds: true },
  { text: "Breite <> 200 mm", values: { Breite: len(200) }, holds: false },
  { text: "Breite >= 300 mm", values: { Breite: len(300) }, holds: true },
  { text: "Breite < 300 mm", values: { Breite: len(300) }, holds: false },
  { text: "Breite > 100 mm and Breite < 200 mm", values: { Breite: len(150) }, holds: true },
  { text: "Breite > 100 mm and Breite < 200 mm", values: { Breite: len(200) }, holds: false },
  { text: "Breite > 600 mm or Höhe > 1200 mm", values: { Breite: len(500), Höhe: len(1300) }, holds: true },
  { text: "Breite > 600 mm or Höhe > 1200 mm", values: { Breite: len(500), Höhe: len(1200) }, holds: false },
  { text: "Breite >= 200 mm and Höhe >= 400 mm", values: { Breite: len(300), Höhe: len(300) }, holds: false },
  { text: "Breite >= 200 mm and Höhe >= 400 mm", values: { Breite: len(300), Höhe: len(400) }, holds: true },
  { text: "not (Breite > 200 mm)", values: { Breite: len(150) }, holds: true },
  { text: "Fächer > 2", values: { Fächer: num(3) }, holds: true },
  { text: "Fächer = 1", values: { Fächer: num(1) }, holds: true },
];

describe.each(LANGS)("the conditions of the text (%s)", (lang) => {
  it.each(CONDITIONS.map((c) => [`${c.text} with ${JSON.stringify(c.values)} is ${c.holds}`, c] as const))("%s", (_name, c) => {
    expect(valueOf(lang, `if(${c.text}; 1; 0)`, c.values)).toBe(c.holds ? 1 : 0);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------
// The guard: the text of the manuals against everything above.

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const MANUALS: readonly { lang: Lang; file: string; chapter: RegExp }[] = [
  { lang: "de", file: process.env["HALFCUBE_MANUAL_DE"] ?? join(root, "docs", "handbuch", "de", "HANDBUCH.md"), chapter: /^## 7\.12 / },
  { lang: "en", file: process.env["HALFCUBE_MANUAL_EN"] ?? join(root, "docs", "handbuch", "en", "HANDBOOK.md"), chapter: /^## 7\.12 / },
];
const normal = (text: string): string => text.replace(/\s+/g, " ").trim().replace(/^=\s*/, "");
/** The forms that show the pattern of an if with words instead of values (no formula of the program). */
const FORMS: ReadonlySet<string> = new Set([
  "if(Bedingung; Wert, wenn sie stimmt; Wert, wenn nicht)",
  "if(condition; value if true; value if not)",
  "if(Bedingung; dann; sonst)",
  "if(condition; then; else)",
]);

/** The formulas a language prints: the formulas of the examples, the mistakes with their fixes, the basics, in the language's names. */
function proven(lang: Lang): Set<string> {
  const all = new Set<string>();
  const add = (text: string): void => {
    all.add(normal(inLang(lang, text)));
  };
  for (const e of EXAMPLES) {
    for (const p of e.parameters) add(p.text);
    for (const t of e.alsoPrinted ?? []) add(t);
    // the formulas of fields, which the rows work out
    for (const row of e.rows) for (const key of Object.keys(row.expect)) if (!e.parameters.some((p) => p.name === key)) add(key);
  }
  for (const m of MISTAKES) {
    add(m.text);
    add(m.fixed.text);
  }
  for (const b of BASICS) add(b.text);
  for (const c of CONDITIONS) add(c.text);
  return all;
}

/** Every code span and every line of a fenced block in the text. */
function codeOf(markdown: string): string[] {
  const found: string[] = [];
  const withoutFences = markdown.replace(/^(```|~~~)[^\n]*\n([\s\S]*?)^\1[^\n]*$/gm, (_m, _f, body: string) => {
    for (const line of body.split("\n")) if (line.trim() !== "") found.push(line);
    return "";
  });
  for (const m of withoutFences.matchAll(/`([^`\n]+)`/g)) found.push(m[1]!);
  return found;
}

/** The text of the chapter: from its heading to the next heading of the same or a higher level. */
function chapterOf(markdown: string, heading: RegExp): string | null {
  const lines = markdown.split("\n");
  const start = lines.findIndex((l) => heading.test(l));
  if (start < 0) return null;
  const level = /^#+/.exec(lines[start]!)![0].length;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    const m = /^(#+) /.exec(lines[i]!);
    if (m && m[1]!.length <= level) {
      end = i;
      break;
    }
  }
  return lines.slice(start, end).join("\n");
}

/** A code span that is no formula: a single word, name or sign without a space (if, and, ;, >=, Breite), or a quantity such as 200 mm. */
const isSnippet = (code: string): boolean => /^[^\s()]+$/u.test(code) || /^\d+([.,]\d+)?\s?(mm|cm|m|°)$/u.test(code);

describe("the manual text", () => {
  for (const { lang, file, chapter } of MANUALS) {
    it(`${lang}: every formula with if( in the manual is proven above, and so is every formula in the chapter on if`, () => {
      if (!existsSync(file)) throw new Error(`the manual ${file} does not exist`);
      const markdown = readFileSync(file, "utf8");
      const known = proven(lang);
      const unknown: string[] = [];
      for (const code of codeOf(markdown)) {
        const text = normal(code);
        if (/(?<![\p{L}\p{N}_])if\s*\(/iu.test(text) && !known.has(text) && !FORMS.has(text)) unknown.push(text);
      }
      // The chapter on if (a heading "7.12 ..."), when the manual has it: every span of code in it is a proven formula or a single word or sign.
      const section = chapterOf(markdown, chapter);
      for (const code of section === null ? [] : codeOf(section)) {
        const text = normal(code);
        if (!known.has(text) && !FORMS.has(text) && !isSnippet(text) && !isSnippet(code.trim())) unknown.push(text);
      }
      expect([...new Set(unknown)], "formulas in the manual that this test does not prove").toEqual([]);
      // The messages the chapter quotes are the ones the program gives (the tests above check what the program says): the table of the mistakes names every one.
      const flat = (text: string): string => text.replace(/\s+/g, " ");
      const said = [...MISTAKES.map((m) => (lang === "de" ? m.de : inLang(lang, m.en))), SHELF_REFUSAL[lang]].map(flat);
      const missing = section === null ? [] : said.filter((message) => !flat(section).includes(message));
      expect(missing, "messages of the program that the chapter does not quote").toEqual([]);
    });
  }
});
