// Conditions in formulas: if(condition; then; else), comparisons, and, or, not. Grammar, dimensions, the tolerance of a comparison, the value that is
// not chosen, the stored spelling, the messages, hostile input, and documents from before the words existed.
import { describe, expect, it } from "vitest";
import { settleExpressions } from "../../../app/src/document/expression-bindings.ts";
import { parseScalarInput, parseValueInput } from "../../../app/src/document/expression-input.ts";
import {
  canonicalExpression,
  CONDITION_WORDS,
  evaluateExpression,
  expressionErrorText,
  expressionNameError,
  MAX_EXPRESSION_LENGTH,
  nameKey,
  parseExpression,
  type EvaluateOptions,
  type ExpressionError,
  type ScopeValue,
} from "../../../app/src/document/expressions.ts";
import { addParameter, parameterNameError, removeParameter, renameParameter, setParameterValue } from "../../../app/src/document/parameters.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { catalogues, formatMessage, lookup } from "../../../app/src/i18n/core.ts";
import { document, rectangle } from "../../fixtures/engine/cases.ts";

const len = (value: number): ScopeValue => ({ value, kind: "length" });
const num = (value: number): ScopeValue => ({ value, kind: "scalar" });
const ang = (value: number): ScopeValue => ({ value, kind: "angle" });
const scope = (values: Record<string, ScopeValue>): Pick<EvaluateOptions, "resolve"> => {
  const map = new Map(Object.entries(values).map(([name, v]) => [nameKey(name), v] as const));
  return { resolve: (key) => map.get(key) };
};
const shelf = scope({ Breite: len(200), Höhe: len(350), n: num(3), w: ang(30) });
const value = (text: string, options: EvaluateOptions = shelf): number => {
  const r = evaluateExpression(text, options);
  if (!r.ok) throw new Error(`"${text}" failed: ${r.error.code} at ${r.error.position}`);
  return r.value;
};
const error = (text: string, options: EvaluateOptions = shelf): ExpressionError => {
  const r = evaluateExpression(text, options);
  if (r.ok) throw new Error(`"${text}" should fail but gave ${r.value}`);
  return r.error;
};
/** The code and the part of the text the error points at. */
const at = (text: string, options: EvaluateOptions = shelf): [string, string] => {
  const e = error(text, options);
  return [e.code, text.slice(e.position, e.position + e.length)];
};
const words = (e: ExpressionError, language: "de" | "en" = "de"): string => expressionErrorText(e, (key, params) => formatMessage(lookup(catalogues[language], key), params));
/** Whether a condition holds. */
const holds = (condition: string, options: EvaluateOptions = shelf): boolean => value(`if(${condition}; 1; 0)`, options) === 1;

describe("if and the comparisons", () => {
  it("chooses by the condition, nested as well", () => {
    expect(value("if(Breite >= 200 mm; 2; 1)")).toBe(2);
    expect(value("if(Breite >= 300 mm; 3; if(Breite >= 200 mm; 2; 1))")).toBe(2);
    expect(value("if(Breite > 200 mm; 2; 1) * 10 mm + 5 mm")).toBe(15);
    expect(value("max(if(n = 3; 4; 5); 2)")).toBe(4);
  });
  it("knows every sign, also the typographic ones and those of programming languages", () => {
    for (const [op, less, same, more] of [
      ["=", false, true, false], ["==", false, true, false], ["<>", true, false, true], ["!=", true, false, true], ["≠", true, false, true],
      ["<", true, false, false], ["<=", true, true, false], ["≤", true, true, false], [">", false, false, true], [">=", false, true, true], ["≥", false, true, true],
    ] as const) {
      expect([op, holds(`2 ${op} 3`), holds(`3 ${op} 3`), holds(`4 ${op} 3`), holds(`2${op}3`)]).toEqual([op, less, same, more, less]);
    }
  });
  it("joins comparisons with and, or, not: not before and before or, all looser than the signs", () => {
    expect(holds("Breite >= 200 mm and Höhe > 300 mm")).toBe(true);
    expect(holds("Breite > 200 mm and Höhe > 300 mm")).toBe(false);
    expect(holds("1 = 1 or 1 = 2 and 1 = 3")).toBe(true);
    expect(holds("(1 = 1 or 1 = 2) and 1 = 3")).toBe(false);
    expect(holds("not 1 = 2 and 1 = 1")).toBe(true);
    expect(holds("not (1 = 1 and 2 = 2)")).toBe(false);
    expect(holds("not not 1 = 1")).toBe(true);
    expect(holds("1 + 1 = 2 AND Not 3 * 2 < 5")).toBe(true);
  });
  it("needs exactly three parts", () => {
    expect(error("if(1 = 1; 2)")).toMatchObject({ code: "ifParts", args: { found: 2 } });
    expect(error("if()")).toMatchObject({ code: "ifParts", args: { found: 0 } });
    expect(error("if(1 = 1; 2; 3; 4)")).toMatchObject({ code: "ifParts", args: { found: 4 } });
    expect(at("if(1 = 1; ; 3)")).toEqual(["unexpectedToken", ";"]);
  });
  it("refuses a chain of comparisons at its second sign", () => {
    const e = error("if(1 < n < 5; 1; 2)");
    expect([e.code, e.position]).toEqual(["chainedComparison", 9]);
  });
});

describe("dimensions", () => {
  it("compares only equal dimensions, at the sign", () => {
    expect(at("if(Breite > w; 1; 2)")).toEqual(["dimensionMismatch", ">"]);
    expect(at("if(Breite >= n; 1; 2)")).toEqual(["dimensionMismatch", ">="]);
    expect(error("if(Breite > w; 1; 2)").args).toEqual({ left: "length", right: "angle", op: ">" });
  });
  it("reads a bare number in the unit of the other side, and writes the unit into the stored text", () => {
    expect(holds("Breite = 200")).toBe(true);
    expect(holds("Breite = 20", { ...shelf, settings: { lengthUnit: "cm" } })).toBe(true);
    const inches = parseScalarInput("if(Breite >= 8; 2; 1)", { settings: { lengthUnit: "in" }, scope: shelf as never });
    expect(inches).toEqual({ ok: true, value: { value: 1, expression: "if(Breite >= 8 in; 2; 1)" } });
  });
  it("needs the same dimension in both values; a bare one adapts as in a sum", () => {
    expect(value("if(n = 3; 5; Breite)")).toBe(5);
    expect(evaluateExpression("if(n = 3; 5; Breite)", shelf)).toMatchObject({ kind: "length" });
    expect(at("if(n = 3; Breite; w)")).toEqual(["branchKinds", "w"]);
    expect(at("if(n = 3; Breite; n)")).toEqual(["branchKinds", "n"]);
  });
  it("pins the unit to each value of a bare if, not to the whole", () => {
    expect(parseValueInput("if(Breite > 200; 2; 1 + 1)", { kind: "length", scope: shelf as never })).toEqual({
      ok: true,
      value: { value: 2, unit: "mm", expression: "if(Breite > 200 mm; 2 mm; (1 + 1) * 1 mm)" },
    });
    expect(parseValueInput("Breite + if(n = 3; if(n > 5; 1; 2); 3)", { kind: "length", settings: { lengthUnit: "cm" }, scope: shelf as never })).toMatchObject({
      value: { value: 220, expression: "Breite + if(n = 3; if(n > 5; 1 cm; 2 cm); 3 cm)" },
    });
  });
  it("keeps truth values out of every place a number belongs, naming the part", () => {
    expect(at("(1 = 1) + 2")).toEqual(["truthNotNumber", "1 = 1"]);
    expect(at("max(1 = 1; 2)")).toEqual(["truthNotNumber", "1 = 1"]);
    expect(at("if(1 = 1; 2 = 2; 3)")).toEqual(["truthNotNumber", "2 = 2"]);
    expect(at("if((1 = 1) = (2 = 2); 1; 2)")).toEqual(["truthNotNumber", "1 = 1"]);
    expect(at("if(n; 1; 2)")).toEqual(["conditionNeeded", "n"]);
    expect(at("if(1 = 1 and n; 1; 2)")).toEqual(["conditionNeeded", "n"]);
    expect(at("not n")).toEqual(["conditionNeeded", "n"]);
  });
  it("a truth value is no result of a field, whatever the field holds", () => {
    for (const expected of ["length", "angle", "scalar"] as const) expect(error("Breite > 100 mm", { ...shelf, expected })).toMatchObject({ code: "truthResult", args: { expected } });
    expect(error("Breite > 100 mm").code).toBe("truthResult");
  });
});

describe("the tolerance of a comparison", () => {
  it("does not see float noise, in either direction and for every unit", () => {
    expect(holds("0.1 + 0.2 = 0.3")).toBe(true);
    expect(holds("0.1 + 0.2 > 0.3")).toBe(false);
    expect(holds("0.1 + 0.2 <= 0.3")).toBe(true);
    expect(holds("Breite = 20 cm")).toBe(true);
    expect(holds("Breite >= 0.2 m")).toBe(true);
    expect(holds("25.4 mm = 1 in")).toBe(true);
    expect(holds("10 * 0.1 in = 1 in")).toBe(true);
    expect(holds("pi * 1 rad = 180°")).toBe(true);
    const thirds = scope({ a: len(Number((200 / 3).toPrecision(12))) });
    expect(holds("3 * a = 200 mm", thirds)).toBe(true);
    expect(holds("3 * a >= 200 mm", thirds)).toBe(true);
  });
  it("sees every difference somebody can mean", () => {
    expect(holds("200.000001 mm > 200 mm")).toBe(true);
    expect(holds("499999.99999 mm < 500000 mm")).toBe(true);
    expect(holds("0.000001 mm > 0 mm")).toBe(true);
  });
});

describe("the value that is not chosen", () => {
  it("may have a calculation error", () => {
    const zero = scope({ n: num(0), x: num(-4) });
    expect(value("if(n = 0; 7; 10 / n)", zero)).toBe(7);
    expect(value("if(x < 0; 0; sqrt(x))", zero)).toBe(0);
    expect(value("if(1 = 1; 1; tan(90°) + asin(5) / 1° + 10 ^ 400 + 0 ^ -1)", zero)).toBe(1);
    expect(value("if(n <> 0 and 10 / n > 2; 1; 2)", zero)).toBe(2);
    expect(value("if(n = 0 or 10 / n > 2; 1; 2)", zero)).toBe(1);
    expect(error("if(n = 0; 10 / n; 7)", zero).code).toBe("divisionByZero");
    expect(error("if(10 / n > 2; 1; 2)", zero).code).toBe("divisionByZero");
  });
  it("must still parse, name values that exist and have the right dimension", () => {
    expect(at("if(1 = 1; 1; Tiefe)")).toEqual(["unknownName", "Tiefe"]);
    expect(at("if(1 = 1; 1 mm; 2 mm + 3°)")).toEqual(["dimensionMismatch", "+"]);
    expect(at("if(1 = 1; 1; 2 +)")).toEqual(["unexpectedToken", ")"]);
    expect(at("if(1 = 2 and Breite > w; 1; 2)")).toEqual(["dimensionMismatch", ">"]);
  });
  it("counts as used: for the references and for a loop", () => {
    const parsed = parseExpression("if(n = 3; Breite; Höhe)");
    expect(parsed.ok && parsed.references.map((r) => r.name)).toEqual(["n", "Breite", "Höhe"]);
    const store = new DocumentStore(document(rectangle()));
    addParameter(store, "A", "10 mm");
    addParameter(store, "B", "if(A > 5 mm; 3 mm; A)");
    const a = store.getSnapshot().parameters[0]!.id;
    expect(setParameterValue(store, a, "if(1 = 1; 10 mm; B)")).toMatchObject({ ok: false, expression: { code: "cycle" } });
    expect(removeParameter(store, a)).toMatchObject({ ok: false, error: "inUse" });
    expect(renameParameter(store, a, "Weite")).toMatchObject({ ok: true });
    expect(store.getSnapshot().parameters[1]!.expression).toBe("if(Weite > 5 mm; 3 mm; Weite)");
  });
});

describe("one stored spelling", () => {
  it("writes the plain signs and lower case words, and leaves everything else as typed", () => {
    expect(canonicalExpression("IF(Breite≥200 mm AND Höhe ≠ 3 mm or Not a==b ; 2×3; 1)")).toBe("if(Breite>=200 mm and Höhe <> 3 mm or not a=b ; 2×3; 1)");
    expect(canonicalExpression("Breite / 2")).toBe("Breite / 2");
    expect(parseValueInput("If(Breite ≤ 200; 1; 2)", { kind: "length", scope: shelf as never })).toMatchObject({ value: { expression: "if(Breite <= 200 mm; 1 mm; 2 mm)" } });
  });
});

describe("words of other languages", () => {
  it("are answered with the right word, where they stand", () => {
    expect(at("wenn(Breite > 1 mm; 1; 2)")).toEqual(["foreignWord", "wenn"]);
    expect(error("Wenn(1 = 1; 1; 2)").args).toEqual({ typed: "Wenn", word: "if" });
    expect(error("if(1 = 1 und 2 = 2; 1; 2)").args).toEqual({ typed: "und", word: "and" });
    expect(error("if(1 = 1 oder 2 = 2; 1; 2)").args).toEqual({ typed: "oder", word: "or" });
    expect(error("if(nicht 1 = 1; 1; 2)").args).toEqual({ typed: "nicht", word: "not" });
    expect(error("if(nicht(1 = 1); 1; 2)").args).toEqual({ typed: "nicht", word: "not" });
    expect(error("if(1 = 1; 1 sonst 2)").code).toBe("elseWord");
    expect(error("if(1 = 1; 1; else 2)").code).toBe("elseWord");
    expect(words(error("wenn(1 = 1; 1; 2)"))).toContain("Schreib „if“ statt „wenn“");
    expect(words(error("wenn(1 = 1; 1; 2)"), "en")).toContain("Write “if” instead of “wenn”");
  });
  it("stay free as names", () => {
    const store = new DocumentStore(document(rectangle()));
    for (const name of ["wenn", "und", "oder", "nicht", "sonst", "else"]) expect([name, addParameter(store, name, "5 mm").ok]).toEqual([name, true]);
    expect(addParameter(store, "x", "wenn + und + sonst")).toMatchObject({ ok: true, parameter: { value: { value: 15 } } });
    // With a parameter of that name the word is that parameter, so a missing sign is what is wrong.
    expect(error("2 und 3", scope({ und: num(1) })).code).toBe("unexpectedToken");
  });
  it("explains and, or, not and if where they are used like a name or a function", () => {
    expect(error("and(1 = 1; 2 = 2)")).toMatchObject({ code: "wordNeedsValues", args: { name: "and" } });
    expect(error("2 + or").code).toBe("wordNeedsValues");
    expect(error("if + 2").code).toBe("ifNeedsParen");
    expect(error("2 not 3").code).toBe("wordNeedsValues");
  });
});

describe("documents from before the words existed", () => {
  it("keep parameters called if, and, or, not, and every formula with them", () => {
    const values = scope({ if: len(10), and: len(20), or: len(30), not: len(40) });
    // Every form a name could have had in a formula that was valid then.
    expect(value("if + and + or + not", values)).toBe(100);
    expect(value("-if * 2 / and", values)).toBe(-1);
    expect(value("not - and", values)).toBe(20);
    expect(value("not * 2", values)).toBe(80);
    expect(value("max(not; and)", values)).toBe(40);
    expect(value("(or)^2 / (if)", values)).toBe(90);
    // The words work beside them.
    expect(value("if(and > 5 mm and not (or < and); if; not)", values)).toBe(10);
  });
  it("open, follow and save as before; the name can stay, but no new parameter gets it", () => {
    const base = document(rectangle());
    const old = {
      ...base,
      parameters: [
        { id: "q90", name: "If", value: { value: 10, unit: "mm" as const }, expression: "10 mm" },
        { id: "q91", name: "x", value: { value: 25, unit: "mm" as const }, expression: "If * 2 + 5 mm" },
      ],
      nextId: 100,
    };
    expect(documentProblems(old)).toEqual([]);
    const opened = settleExpressions(old);
    expect(opened).toMatchObject({ ok: true, doc: old, changes: [] });
    const store = new DocumentStore(old);
    expect(setParameterValue(store, "q90", "20 mm")).toMatchObject({ ok: true });
    expect(store.getSnapshot().parameters[1]).toMatchObject({ value: { value: 45 }, expression: "If * 2 + 5 mm" });
    expect(parameterNameError(store.getSnapshot(), "if", "q90")).toBeNull();
    expect(renameParameter(store, "q90", "IF")).toMatchObject({ ok: true });
    expect(store.getSnapshot().parameters[1]!.expression).toBe("IF * 2 + 5 mm");
    for (const word of CONDITION_WORDS) {
      expect(expressionNameError(word.toUpperCase())).toBe("reservedWord");
      expect(addParameter(store, word, "1 mm")).toMatchObject({ ok: false, field: "name", error: "reservedWord" });
      expect(renameParameter(store, "q91", word)).toMatchObject({ ok: false, error: "reservedWord" });
    }
  });
});

describe("a count", () => {
  const count = { min: 1, max: 500 };
  it("is whole up to float noise, and never rounded", () => {
    expect(parseScalarInput("Breite / 100 mm", { scope: shelf as never, count })).toEqual({ ok: true, value: { value: 2, expression: "Breite / 100 mm" } });
    expect(value("3 * 0.1 * 10", { count, expected: "scalar" })).toBe(3);
    const e = error("Breite / 80 mm", { ...shelf, count, expected: "scalar", decimalComma: true });
    expect(e).toMatchObject({ code: "countNotWhole", args: { value: "2,5" } });
    expect(words(e)).toMatch(/2,5.*round.*floor.*ceil/);
    expect(value("floor(Breite / 80 mm)", { ...shelf, count, expected: "scalar" })).toBe(2);
    expect(error("2.0000001", { count, expected: "scalar" }).code).toBe("countNotWhole");
  });
  it("names the limit and the value that was calculated", () => {
    expect(error("n - 3", { ...shelf, count, expected: "scalar" })).toMatchObject({ code: "countTooSmall", args: { value: 0, min: 1 } });
    expect(words(error("n * 200", { ...shelf, count, expected: "scalar" }))).toBe("Die Formel ergibt 600. Hier sind höchstens 500 möglich.");
    expect(error("Breite", { ...shelf, count, expected: "scalar" }).code).toBe("resultKind");
  });
});

describe("hostile input", () => {
  const timed = (text: string): number => {
    const start = performance.now();
    evaluateExpression(text, shelf);
    return performance.now() - start;
  };
  it("is refused by the limits, also deep in conditions", () => {
    const deep = (n: number): string => `${"if(1=1;".repeat(n)}1${";2)".repeat(n)}`;
    expect(value(deep(32))).toBe(1);
    expect(error(deep(33)).code).toBe("tooDeep");
    expect(error(`${"not ".repeat(40)}1=1`).code).toBe("tooDeep");
    expect(error(`if(1=1;1;${"1+".repeat(MAX_EXPRESSION_LENGTH)}1)`).code).toBe("tooLong");
  });
  it("costs little for many comparisons, operators and quiet parts", () => {
    const many = `if(${Array.from({ length: 120 }, () => "1=1").join(" and ")};1;2)`;
    expect(many.length).toBeLessThan(MAX_EXPRESSION_LENGTH);
    expect(value(many)).toBe(1);
    const branches = `${"if(1=2;1/0+".repeat(31)}1${";2)".repeat(31)}`;
    for (const text of [many, branches, "=".repeat(1000), "<>".repeat(500), "not ".repeat(250), "if(".repeat(333), "and ".repeat(250), "1<".repeat(499) + "1"]) expect([text.slice(0, 20), timed(text) < 50]).toEqual([text.slice(0, 20), true]);
  });
  it("never throws, whatever the order of the tokens", () => {
    const tokens = ["if", "(", ")", ";", "and", "or", "not", "=", "<=", "1", "2 mm", "Breite", "+", "/", "0", "wenn", "else", "^", ","];
    let seed = 7;
    const next = (): number => (seed = (seed * 1103515245 + 12345) % 2147483648);
    for (let i = 0; i < 20000; i++) {
      const text = Array.from({ length: 1 + (next() % 12) }, () => tokens[next() % tokens.length]).join(" ");
      const r = evaluateExpression(text, shelf);
      // A number that means the same in its stored spelling, or an error inside the text.
      const fine = r.ok ? Number.isFinite(r.value) && value(canonicalExpression(text)) === r.value : r.error.position + r.error.length <= text.length;
      expect([text, fine]).toEqual([text, true]);
    }
  });
});
