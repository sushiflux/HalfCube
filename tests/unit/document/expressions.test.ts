// Expressions: precedence, units and mixed units, dimension analysis, functions, names, the decimal comma, error positions
// and the limits against hostile input.
import { describe, expect, it } from "vitest";
import {
  EXPRESSION_ERROR_CODES,
  FUNCTION_NAMES,
  MAX_EXPRESSION_DEPTH,
  MAX_EXPRESSION_LENGTH,
  MAX_FUNCTION_ARGUMENTS,
  evaluateExpression,
  expressionErrorText,
  expressionNameError,
  nameKey,
  parseExpression,
  type EvaluateOptions,
  type ExpressionError,
  type ExpressionErrorCode,
  type ScopeValue,
} from "../../../app/src/document/expressions.ts";
import { catalogues, formatMessage, lookup } from "../../../app/src/i18n/core.ts";
import type { MessageKey } from "../../../app/src/i18n/types.ts";

/** A scope with a few names (keys are nameKey()). */
const scope = (values: Record<string, ScopeValue>): Pick<EvaluateOptions, "resolve"> => {
  const map = new Map(Object.entries(values).map(([name, v]) => [nameKey(name), v] as const));
  return { resolve: (key) => map.get(key) };
};
const len = (value: number): ScopeValue => ({ value, kind: "length" });
const ang = (value: number): ScopeValue => ({ value, kind: "angle" });
const num = (value: number): ScopeValue => ({ value, kind: "scalar" });

const ok = (text: string, options: EvaluateOptions = {}): { value: number; kind: string } => {
  const r = evaluateExpression(text, options);
  if (!r.ok) throw new Error(`"${text}" failed: ${r.error.code} at ${r.error.position}`);
  return { value: r.value, kind: r.kind };
};
const value = (text: string, options: EvaluateOptions = {}): number => ok(text, options).value;
const error = (text: string, options: EvaluateOptions = {}): ExpressionError => {
  const r = evaluateExpression(text, options);
  if (r.ok) throw new Error(`"${text}" should fail but gave ${r.value}`);
  return r.error;
};
const code = (text: string, options: EvaluateOptions = {}): ExpressionErrorCode => error(text, options).code;

describe("precedence and operators", () => {
  it("multiplies before adding and honours brackets", () => {
    expect(value("2+3*4")).toBe(14);
    expect(value("(2+3)*4")).toBe(20);
    expect(value("2*3+4*5")).toBe(26);
    expect(value("1 + 2 * (3 + 4) * 5")).toBe(71);
  });
  it("is left-associative for - and /", () => {
    expect(value("10-2-3")).toBe(5);
    expect(value("12/3/2")).toBe(2);
    expect(value("2*3/4")).toBe(1.5);
  });
  it("is right-associative for ^ and binds it tighter than unary minus", () => {
    expect(value("2^3^2")).toBe(512);
    expect(value("-2^2")).toBe(-4);
    expect(value("(-2)^2")).toBe(4);
    expect(value("2^-2")).toBe(0.25);
    expect(value("2*3^2")).toBe(18);
  });
  it("reads unary signs, also stacked", () => {
    expect(value("-3")).toBe(-3);
    expect(value("+5")).toBe(5);
    expect(value("--3")).toBe(3);
    expect(value("2*-3")).toBe(-6);
    expect(value("-(-3)")).toBe(3);
    expect(value("5 - -2")).toBe(7);
  });
  it("accepts the typographic operators", () => {
    expect(value("6 × 7")).toBe(42);
    expect(value("6 · 7")).toBe(42);
    expect(value("84 ÷ 2")).toBe(42);
    expect(value("5 − 8")).toBe(-3);
  });
  it("ignores white space of every kind and rounds float noise away", () => {
    expect(value("  1 +\t2 + 3  ")).toBe(6);
    expect(value("0.1 + 0.2")).toBe(0.3);
    expect(value("pi")).toBe(3.14159265359);
  });
  it("has no implicit multiplication", () => {
    expect(code("2 (3)")).toBe("unexpectedToken");
    expect(code("(2)(3)")).toBe("unexpectedToken");
  });
});

describe("numbers and units", () => {
  it("reads lengths in mm", () => {
    expect(ok("10 mm")).toEqual({ value: 10, kind: "length" });
    expect(value("4 cm")).toBe(40);
    expect(value("1 in")).toBe(25.4);
    expect(value("2 m")).toBe(2000);
    expect(value("2 ft")).toBe(609.6);
    expect(value('5"')).toBe(127);
    expect(value("2'")).toBe(609.6);
    expect(value("1,5 in")).toBe(38.1);
    expect(value("10mm")).toBe(10);
  });
  it("ignores the case of a unit", () => {
    expect(value("10 MM")).toBe(10);
    expect(value("1 In")).toBe(25.4);
    expect(value("30 DEG", { expected: "angle" })).toBe(30);
  });
  it("reads angles in degrees", () => {
    expect(ok("30°")).toEqual({ value: 30, kind: "angle" });
    expect(value("30 deg")).toBe(30);
    expect(value("1 rad")).toBe(57.2957795131);
    expect(value("pi * 1 rad")).toBe(180);
  });
  it("reads the decimal comma and point like quantity.ts", () => {
    expect(value("12,5 mm")).toBe(12.5);
    expect(value("12.5 mm")).toBe(12.5);
    expect(value(".5 mm")).toBe(0.5);
    expect(value("1.")).toBe(1);
    expect(value("1e3 mm")).toBe(1000);
    expect(value("1,5 + 2,5")).toBe(4);
    expect(value("2.5E-1")).toBe(0.25);
  });
  it("refuses malformed numbers instead of guessing", () => {
    for (const text of ["1.2.3", "1,2.5", "1.2,3", "1,2,3", "5.5.", "9".repeat(400), "1e999"]) expect(code(text)).toBe("badNumber");
    expect(error("1.2,3").position).toBe(0);
    expect(error("1.2,3").args).toEqual({ text: "1.2,3" });
    expect(error("1 + 1,2,3").position).toBe(4);
  });
  it("names an unknown unit", () => {
    const e = error("40 yd");
    expect(e).toMatchObject({ code: "unknownUnit", position: 3, length: 2, args: { unit: "yd" } });
    expect(code("2 d0")).toBe("unknownUnit");
    expect(code("2em")).toBe("unknownUnit");
  });
  it("refuses a unit that does not follow a number", () => {
    expect(code("mm + 2")).toBe("unexpectedUnit");
    expect(code("(1+2) mm")).toBe("unexpectedUnit");
    expect(code("10 mm mm")).toBe("unexpectedUnit");
    expect(code("°")).toBe("unexpectedUnit");
    expect(code('"')).toBe("unexpectedUnit");
  });
});

describe("mixed units and bare numbers", () => {
  it("adds lengths of different units", () => {
    expect(value("10 mm + 1 in")).toBe(35.4);
    expect(value("20 cm + 20 m")).toBe(20200);
    expect(value("1 ft - 1 in")).toBe(279.4);
  });
  it("reads a bare number as the document unit when it meets a length", () => {
    expect(value("20 cm + 20 m + 2")).toBe(20202);
    expect(value("20 cm + 20 m + 2", { settings: { lengthUnit: "in" } })).toBe(20250.8);
    expect(value("5 mm + 2 * 3")).toBe(11);
  });
  it("reads a bare result in the unit of the field", () => {
    expect(value("20 + 40 + 60", { expected: "length" })).toBe(120);
    expect(value("20 + 40 + 60", { expected: "length", settings: { lengthUnit: "cm" } })).toBe(1200);
    expect(value("2", { expected: "length", settings: { lengthUnit: "in" } })).toBe(50.8);
    expect(value("30 + 15", { expected: "angle" })).toBe(45);
    expect(value("30 + 15 deg")).toBe(45);
    expect(ok("30 + 15")).toEqual({ value: 45, kind: "scalar" });
  });
  it("keeps a bare number a plain factor in a product", () => {
    expect(value("2 * 3 mm")).toBe(6);
    expect(value("10 mm / 4")).toBe(2.5);
  });
  it("never reads the value of a name as bare", () => {
    expect(value("d0 + 5", scope({ d0: len(30) }))).toBe(35);
    expect(code("n + 5 mm", scope({ n: num(2) }))).toBe("dimensionMismatch");
    expect(code("n + 5", { ...scope({ n: num(2) }), expected: "length" })).toBe("resultKind");
  });
});

describe("dimensional analysis", () => {
  it("scales a length by a number and divides lengths into a number", () => {
    expect(ok("10 mm * 2")).toEqual({ value: 20, kind: "length" });
    expect(ok("2 * 10 mm")).toEqual({ value: 20, kind: "length" });
    expect(ok("10 mm / 2 mm")).toEqual({ value: 5, kind: "scalar" });
    expect(ok("1 in / 1 mm")).toEqual({ value: 25.4, kind: "scalar" });
    expect(ok("90° / 30°")).toEqual({ value: 3, kind: "scalar" });
    expect(ok("90° / 3")).toEqual({ value: 30, kind: "angle" });
  });
  it("carries areas through and takes the square root back to a length", () => {
    expect(ok("sqrt(10 mm * 10 mm)")).toEqual({ value: 10, kind: "length" });
    expect(ok("sqrt((3 mm)^2 + (4 mm)^2)")).toEqual({ value: 5, kind: "length" });
    expect(ok("(2 mm)^2 / 1 mm")).toEqual({ value: 4, kind: "length" });
    expect(error("10 mm * 10 mm")).toMatchObject({ code: "resultKind", args: { found: "area" } });
    expect(error("1 mm / 1 mm / 1 mm")).toMatchObject({ code: "resultKind", args: { found: "other" } });
  });
  it("names both dimensions of an addition that does not work", () => {
    const e = error("  10 mm + 30°");
    expect(e).toMatchObject({ code: "dimensionMismatch", position: 8, length: 1, args: { left: "length", right: "angle", op: "+" } });
    expect(error("30° - 1 mm").args).toEqual({ left: "angle", right: "length", op: "-" });
    expect(error("1 mm + 1 mm * 1 mm").args).toEqual({ left: "length", right: "area", op: "+" });
    expect(code("1 mm + n", scope({ n: num(3) }))).toBe("dimensionMismatch");
  });
  it("checks the kind the field holds", () => {
    expect(error("30°", { expected: "length" })).toMatchObject({ code: "resultKind", args: { expected: "length", found: "angle" } });
    expect(code("2 mm", { expected: "scalar" })).toBe("resultKind");
    expect(code("2 mm", { expected: "angle" })).toBe("resultKind");
    expect(value("10 mm / 5 mm", { expected: "scalar" })).toBe(2);
  });
  it("limits the powers of length and angle", () => {
    expect(code("(1 mm)^5")).toBe("dimensionTooHigh");
    expect(code("(1 mm * 1 mm * 1 mm) * (1 mm * 1 mm)")).toBe("dimensionTooHigh");
    expect(value("(2 mm)^2 / (1 mm)^2")).toBe(4);
  });
  it("demands a plain whole-number exponent for quantities", () => {
    expect(code("2 ^ (3 mm)")).toBe("exponentNotScalar");
    expect(code("(2 mm) ^ 0.5")).toBe("exponentNotInteger");
    expect(value("2 ^ (6 mm / 3 mm)")).toBe(4);
    expect(value("4 ^ 0.5")).toBe(2);
  });
  it("keeps the quantity limits of quantity.ts", () => {
    expect(error("600 m", { expected: "length" })).toMatchObject({ code: "tooLarge", args: { maxLength: "500000 mm", maxAngle: "3600°" } });
    expect(code("3601 deg", { expected: "angle" })).toBe("tooLarge");
    expect(value("500 m", { expected: "length" })).toBe(500000);
    expect(error("600 m", { expected: "length", settings: { lengthUnit: "in" }, decimalComma: true }).args.maxLength).toBe("19685,039 in");
    expect(code("0 mm", { sign: "positive" })).toBe("notPositive");
    expect(code("0 mm", { sign: "nonZero" })).toBe("zero");
    expect(value("-1 mm", { sign: "nonZero" })).toBe(-1);
  });
});

describe("functions", () => {
  it("takes the trigonometric functions of angles and of radians", () => {
    expect(value("sin(30°)")).toBe(0.5);
    expect(value("sin(30 deg)")).toBe(0.5);
    expect(value("cos(60°)")).toBe(0.5);
    expect(value("tan(45°)")).toBe(1);
    expect(value("sin(pi/6)")).toBe(0.5);
    expect(value("cos(pi)")).toBe(-1);
    // A plain number is radians: sin(30) is not sin(30 degrees).
    expect(value("sin(30)")).toBe(-0.988031624093);
    expect(value("sin(180°)")).toBe(0);
    expect(Object.is(value("sin(0)"), 0)).toBe(true);
    expect(value("cos(90 deg)")).toBe(0);
    expect(value("sin(1 rad)")).toBe(0.841470984808);
  });
  it("returns angles in degrees from the inverse functions", () => {
    expect(ok("asin(0.5)")).toEqual({ value: 30, kind: "angle" });
    expect(value("acos(0)")).toBe(90);
    expect(value("atan(1)")).toBe(45);
    expect(value("atan(10 mm / 10 mm)")).toBe(45);
    expect(value("asin(1.0000000000001)")).toBe(90);
    expect(code("asin(1.001)")).toBe("domain");
    expect(code("acos(-2)")).toBe("domain");
    expect(code("atan(1 mm)")).toBe("functionArgumentKind");
  });
  it("refuses an argument of the wrong dimension", () => {
    expect(error("sin(10 mm)")).toMatchObject({ code: "functionArgumentKind", position: 4, args: { name: "sin", expected: "angleOrScalar", found: "length" } });
    expect(code("cos(1 mm * 1 mm)")).toBe("functionArgumentKind");
    expect(code("round(1 mm * 1 mm)")).toBe("functionArgumentKind");
    expect(code("sqrt(10 mm)")).toBe("sqrtDimension");
  });
  it("knows where a function is not defined", () => {
    expect(code("tan(90°)")).toBe("domain");
    expect(code("tan(pi/2)")).toBe("domain");
    expect(value("tan(89°)")).toBe(57.2899616308);
    expect(error("sqrt(-1)")).toMatchObject({ code: "domain", args: { name: "sqrt" } });
    expect(code("(-8) ^ (1/3)")).toBe("domain");
  });
  it("calculates sqrt, abs, min, max and the rounding functions", () => {
    expect(value("sqrt(16)")).toBe(4);
    expect(value("sqrt(2)^2")).toBe(2);
    expect(value("abs(-3 mm)")).toBe(3);
    expect(value("min(1 mm; 2 mm)")).toBe(1);
    expect(value("max(3; 7; 5)")).toBe(7);
    expect(value("max(1 mm; 1 in)")).toBe(25.4);
    expect(value("min(4; 2 mm; 3)")).toBe(2);
    expect(ok("max(10 mm; 20 mm)")).toEqual({ value: 20, kind: "length" });
    expect(value("round(2.5)")).toBe(3);
    expect(value("round(-2.4)")).toBe(-2);
    expect(value("floor(-1.5)")).toBe(-2);
    expect(value("ceil(1.2)")).toBe(2);
    expect(value("floor(sin(30°) * 2)")).toBe(1);
    expect(value("ceil(0.1 * 3 / 0.3)")).toBe(1);
  });
  it("rounds a length in the document unit", () => {
    expect(value("round(12.7 mm)")).toBe(13);
    expect(value("round(1.7 in)", { settings: { lengthUnit: "in" } })).toBe(50.8);
    expect(value("floor(1.7 in)", { settings: { lengthUnit: "in" } })).toBe(25.4);
    expect(value("ceil(10.2 mm)")).toBe(11);
    expect(value("round(30.6°)")).toBe(31);
  });
  it("refuses min and max over different dimensions", () => {
    expect(error("min(1 mm; 30°)")).toMatchObject({ code: "argumentKinds", args: { name: "min", left: "length", right: "angle" } });
    expect(code("max(n; 1 mm)", scope({ n: num(1) }))).toBe("argumentKinds");
  });
  it("ignores the case of function names and constants", () => {
    expect(value("SIN(30°)")).toBe(0.5);
    expect(value("Max(1; 2)")).toBe(2);
    expect(value("PI")).toBe(3.14159265359);
  });
  it("checks the number of arguments", () => {
    expect(error("sin()")).toMatchObject({ code: "argumentCount", args: { name: "sin", found: 0 } });
    expect(error("sin(1; 2)")).toMatchObject({ code: "argumentCount", args: { found: 2 } });
    expect(code("max(1)")).toBe("argumentCountMin");
    expect(code("max()")).toBe("argumentCountMin");
    const many = `max(${Array.from({ length: MAX_FUNCTION_ARGUMENTS + 1 }, (_, k) => k).join("; ")})`;
    expect(code(many)).toBe("tooManyArguments");
    expect(value(`max(${Array.from({ length: MAX_FUNCTION_ARGUMENTS }, (_, k) => k).join("; ")})`)).toBe(MAX_FUNCTION_ARGUMENTS - 1);
  });
  it("reports names that are functions or not", () => {
    expect(code("sin + 2")).toBe("functionNeedsParen");
    expect(error("foo(2)")).toMatchObject({ code: "unknownFunction", position: 0, length: 3 });
    expect(code("pi(2)")).toBe("unknownFunction");
    expect(code("alert(1)")).toBe("unknownFunction");
    expect(code("1 / 0")).toBe("divisionByZero");
    expect(code("1 / (2 - 2)")).toBe("divisionByZero");
    expect(code("0 ^ -1")).toBe("divisionByZero");
    expect(code("10 ^ 400")).toBe("notFinite");
    expect(code("1e308 * 10")).toBe("notFinite");
  });
});

describe("separators and the decimal comma", () => {
  it("separates arguments by a semicolon always", () => {
    expect(value("max(1; 5)")).toBe(5);
    expect(value("max(1,5; 0,5)")).toBe(1.5);
    expect(value("max(1.5;2.5)")).toBe(2.5);
    expect(value("max(1;5)")).toBe(5);
  });
  it("separates arguments by a comma only where it cannot be a decimal comma", () => {
    expect(value("max(1, 5)")).toBe(5);
    expect(value("max(1 , 5)")).toBe(5);
    expect(value("max(a,5)", scope({ a: num(3) }))).toBe(5);
    expect(value("max(d0,5)", scope({ d0: num(3) }))).toBe(5);
    expect(value("max(1,x)", scope({ x: num(3) }))).toBe(3);
    expect(value("max((1),5)")).toBe(5);
    expect(value("max(1 mm,5 mm)")).toBe(5);
  });
  it("reads a comma between digits as the decimal comma and says so when an argument is missing", () => {
    expect(error("max(1,5)")).toMatchObject({ code: "argumentCountMin", args: { name: "max", found: 1 } });
    expect(value("sqrt(2,25)")).toBe(1.5);
    expect(code("max(1,2,3)")).toBe("badNumber");
    expect(code("max(1.5,2)")).toBe("badNumber");
    expect(code("max(1,2.5)")).toBe("badNumber");
  });
  it("does not start a number with a comma", () => {
    expect(code(",5")).toBe("unexpectedToken");
    expect(code("max(;5)")).toBe("unexpectedToken");
  });
});

describe("names and references", () => {
  const lengths = scope({ L: len(100), d0: len(15), d1: ang(90), width: len(40), n: num(3), "Länge": len(7) });
  it("looks parameters and dimension names up", () => {
    expect(value("L/2 - 10", lengths)).toBe(40);
    expect(value("2 * d0", lengths)).toBe(30);
    expect(ok("2 * d0", lengths).kind).toBe("length");
    expect(value("d1 / 3", lengths)).toBe(30);
    expect(value("sin(d1)", lengths)).toBe(1);
    expect(value("width * n", lengths)).toBe(120);
    expect(value("L / d0 * 3 mm", lengths)).toBe(20);
  });
  it("compares names ignoring case and Unicode composition", () => {
    expect(value("l / 2", lengths)).toBe(50);
    expect(value("D0 + WIDTH", lengths)).toBe(55);
    expect(value("LÄNGE", lengths)).toBe(7);
    expect(nameKey("Café")).toBe(nameKey("Café"));
  });
  it("names an unknown name at its place", () => {
    expect(error("1 + foo", lengths)).toMatchObject({ code: "unknownName", position: 4, length: 3, args: { name: "foo" } });
    expect(code("L + d9", lengths)).toBe("unknownName");
    expect(code("x")).toBe("unknownName");
  });
  it("reads names as keys, never as code", () => {
    for (const text of ["__proto__ + 1", "constructor", "toString", "hasOwnProperty * 2", "process", "globalThis"]) expect(code(text, lengths)).toBe("unknownName");
  });
  it("lists the references of an expression in order", () => {
    const parsed = parseExpression("a + B*a - d3 + sin(c)");
    expect(parsed.ok && parsed.references.map((r) => [r.name, r.key, r.position])).toEqual([
      ["a", "a", 0],
      ["B", "b", 4],
      ["a", "a", 6],
      ["d3", "d3", 10],
      ["c", "c", 19],
    ]);
  });
  it("applies the rules for parameter names", () => {
    for (const n of ["width", "Breite", "Länge_2", "_x", "a1", "d", "dd1", "d1x", "e3", "sine", "m2", "inch", "x".repeat(64)]) expect({ n, e: expressionNameError(n) }).toEqual({ n, e: null });
    const bad: [string, ReturnType<typeof expressionNameError>][] = [
      ["", "empty"],
      ["1a", "notIdentifier"],
      ["a b", "notIdentifier"],
      ["a-b", "notIdentifier"],
      ["a.b", "notIdentifier"],
      ["d0", "reservedDimension"],
      ["D12", "reservedDimension"],
      ["mm", "reservedUnit"],
      ["IN", "reservedUnit"],
      ["deg", "reservedUnit"],
      ["m", "reservedUnit"],
      ["sin", "reservedFunction"],
      ["Max", "reservedFunction"],
      ["sqrt", "reservedFunction"],
      ["pi", "reservedConstant"],
      ["PI", "reservedConstant"],
      ["x".repeat(65), "tooLong"],
    ];
    for (const [n, e] of bad) expect({ n, e: expressionNameError(n) }).toEqual({ n, e });
  });
  it("reserves every function name", () => {
    expect([...FUNCTION_NAMES].sort()).toEqual(["abs", "acos", "asin", "atan", "ceil", "cos", "floor", "max", "min", "round", "sin", "sqrt", "tan"]);
    for (const f of FUNCTION_NAMES) expect(expressionNameError(f)).toBe("reservedFunction");
  });
});

describe("syntax errors and their positions", () => {
  it("reports an empty text", () => {
    expect(error("")).toMatchObject({ code: "empty", position: 0, length: 0 });
    expect(code("   ")).toBe("empty");
  });
  it("points at the place that is wrong", () => {
    const cases: [string, ExpressionErrorCode, number, number][] = [
      ["2 +", "unexpectedEnd", 3, 0],
      ["2 + ", "unexpectedEnd", 4, 0],
      ["(2", "unclosedParen", 0, 1],
      ["2 * (3 + 4", "unclosedParen", 4, 1],
      ["sin(30", "unclosedParen", 3, 1],
      ["2)", "unexpectedToken", 1, 1],
      ["2 $ 3", "badCharacter", 2, 1],
      ["2 3", "unexpectedToken", 2, 1],
      ["* 2", "unexpectedToken", 0, 1],
      ["2 * * 3", "unexpectedToken", 4, 1],
      ["2 + )", "unexpectedToken", 4, 1],
      ["()", "unexpectedToken", 1, 1],
      ["40 yd", "unknownUnit", 3, 2],
      ["1 / 0", "divisionByZero", 4, 1],
      ["1 + foo", "unknownName", 4, 3],
      ["max(1 2)", "unexpectedToken", 6, 1],
      ["sin(", "unexpectedEnd", 4, 0],
    ];
    for (const [text, expectedCode, position, length] of cases) expect({ text, ...pick(error(text)) }).toEqual({ text, code: expectedCode, position, length });
  });
  it("counts positions in the text as given, white space included", () => {
    expect(error("   \t10 mm + 30°").position).toBe(10);
    expect(error("1 +\n  foo").position).toBe(6);
  });
  it("names the character that does not belong, also an emoji", () => {
    expect(error("2 # 3").args).toEqual({ char: "#" });
    expect(error("2 😀 3")).toMatchObject({ code: "badCharacter", position: 2, length: 2, args: { char: "😀" } });
    for (const text of ["2 = 3", "2 % 3", "2 & 3", "a.b", "2 ! ", "[1]", "{1}", "2 ~ 3", "a\\b", "a:b"]) expect(code(text, scope({ a: num(1), b: num(1) }))).toBe("badCharacter");
  });
  it("shows the source text of the messages in both languages", () => {
    const t = (language: "de" | "en") => (key: string, params?: Record<string, string | number>) => formatMessage(lookup(catalogues[language], key as MessageKey), params);
    expect(expressionErrorText(error("10 mm + 30°"), t("de"))).toBe("Länge + Winkel geht nicht.");
    expect(expressionErrorText(error("10 mm + 30°"), t("en"))).toBe("length + angle is not possible.");
    expect(expressionErrorText(error("sin(10 mm)"), t("de"))).toBe("„sin“ erwartet: Winkel oder Zahl. Gefunden: Länge.");
    expect(expressionErrorText(error("2 +"), t("de"))).toBe("Die Formel ist nicht zu Ende: Es fehlt ein Wert.");
    expect(expressionErrorText(error("max(1)"), t("en"))).toContain("“max” takes at least two values, found: 1.");
  });
});

describe("message catalogues", () => {
  const de = catalogues.de.expression;
  const en = catalogues.en.expression;
  it("has a text in both languages for every error code and dimension", () => {
    expect(Object.keys(de.error).sort()).toEqual([...EXPRESSION_ERROR_CODES].sort());
    expect(Object.keys(en.error).sort()).toEqual([...EXPRESSION_ERROR_CODES].sort());
    expect(Object.keys(de.dimension).sort()).toEqual(Object.keys(en.dimension).sort());
  });
  it("uses the placeholders the errors carry", () => {
    const samples: Record<string, string> = {
      tooLong: "1".repeat(MAX_EXPRESSION_LENGTH + 1),
      tooDeep: "(".repeat(MAX_EXPRESSION_DEPTH + 1),
      badCharacter: "#",
      badNumber: "1.2.3",
      unknownUnit: "1 yd",
      unexpectedUnit: "mm",
      unexpectedToken: ")",
      unknownName: "q",
      unknownFunction: "q(1)",
      functionNeedsParen: "sin",
      argumentCount: "sin(1;2)",
      argumentCountMin: "max(1)",
      tooManyArguments: `max(${Array.from({ length: MAX_FUNCTION_ARGUMENTS + 1 }, () => "1").join(";")})`,
      dimensionMismatch: "1 mm + 1°",
      argumentKinds: "min(1 mm; 1°)",
      functionArgumentKind: "sin(1 mm)",
      sqrtDimension: "sqrt(1 mm)",
      exponentNotScalar: "2^(1 mm)",
      dimensionTooHigh: "(1 mm)^5",
      domain: "sqrt(-1)",
      resultKind: "1 mm * 1 mm",
      tooLarge: "1000 m",
    };
    const placeholders = (text: string): string[] => [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? ""))].sort();
    for (const [codeName, text] of Object.entries(samples)) {
      const e = error(text, codeName === "tooLarge" ? { expected: "length" } : {});
      expect(e.code).toBe(codeName);
      for (const lang of [de, en]) expect(placeholders(lang.error[e.code])).toEqual(Object.keys(e.args).sort());
    }
  });
});

describe("limits against hostile input", () => {
  it("refuses a text beyond the length limit before reading it", () => {
    const e = error("1".repeat(MAX_EXPRESSION_LENGTH + 1));
    expect(e).toMatchObject({ code: "tooLong", position: 0, length: MAX_EXPRESSION_LENGTH + 1, args: { max: MAX_EXPRESSION_LENGTH } });
    expect(code(" ".repeat(MAX_EXPRESSION_LENGTH) + "1")).toBe("tooLong");
    expect(code("\u0000".repeat(5000))).toBe("tooLong");
  });
  it("accepts a text exactly at the limit", () => {
    const text = "1" + "+1".repeat((MAX_EXPRESSION_LENGTH - 2) / 2) + " ";
    expect(text.length).toBe(MAX_EXPRESSION_LENGTH);
    expect(value(text)).toBe(500);
  });
  it("accepts the nesting limit and refuses one level more", () => {
    const nested = (depth: number) => "(".repeat(depth) + "1" + ")".repeat(depth);
    expect(value(nested(MAX_EXPRESSION_DEPTH))).toBe(1);
    expect(error(nested(MAX_EXPRESSION_DEPTH + 1))).toMatchObject({ code: "tooDeep", args: { max: MAX_EXPRESSION_DEPTH } });
    expect(code("-".repeat(MAX_EXPRESSION_DEPTH + 1) + "1")).toBe("tooDeep");
    expect(value("-".repeat(MAX_EXPRESSION_DEPTH) + "1")).toBe(1);
    expect(code("2^".repeat(MAX_EXPRESSION_DEPTH + 1) + "2")).toBe("tooDeep");
    expect(code("sin(".repeat(MAX_EXPRESSION_DEPTH + 1) + "1" + ")".repeat(MAX_EXPRESSION_DEPTH + 1))).toBe("tooDeep");
    expect(code("(".repeat(MAX_EXPRESSION_LENGTH))).toBe("tooDeep");
  });
  it("evaluates the largest inputs quickly", () => {
    const started = performance.now();
    const texts = [
      "1" + "+1".repeat(499),
      "1" + "*1".repeat(499),
      "2" + "^1".repeat(499).slice(0, 30 * 2),
      "(".repeat(MAX_EXPRESSION_DEPTH) + "1" + "+1".repeat(400) + ")".repeat(MAX_EXPRESSION_DEPTH),
      "max(" + "1;".repeat(MAX_FUNCTION_ARGUMENTS - 1) + "1)",
      "a+".repeat(499) + "a",
      "(((((((((((((((((((((((((((((((((((((((((",
      "1 mm + ".repeat(140) + "1 mm",
    ];
    for (let k = 0; k < 200; k++) for (const text of texts) evaluateExpression(text, scope({ a: num(1) }));
    expect(performance.now() - started).toBeLessThan(3000);
  });
  it("does not blow up on repeated operators or an odd stream of characters", () => {
    expect(code("+".repeat(500))).toBe("tooDeep");
    expect(code("*".repeat(900))).toBe("unexpectedToken");
    expect(code("1".repeat(500) + "mm" + "m".repeat(300))).toBe("badNumber");
    expect(code("ä".repeat(900) + "(")).toBe("unknownFunction");
  });
});

describe("the text of an unknown unit", () => {
  const t = (language: "de" | "en") => (key: string, params?: Record<string, string | number>) => formatMessage(lookup(catalogues[language], key as MessageKey), params);

  it("lists exactly the units the parser reads, the foot included, in both languages", () => {
    const e = error("40 yd");
    expect(e.code).toBe("unknownUnit");
    expect(expressionErrorText(e, t("de"))).toBe(`Die Einheit „yd“ ist unbekannt. Längen: mm, cm, m, in ("), ft ('). Winkel: °, deg, rad.`);
    expect(expressionErrorText(e, t("en"))).toBe(`The unit “yd” is unknown. Lengths: mm, cm, m, in ("), ft ('). Angles: °, deg, rad.`);
    // The other place the parser refuses an unknown unit (a word right behind a number) says the same.
    expect(expressionErrorText(error("2em"), t("en"))).toBe(`The unit “em” is unknown. Lengths: mm, cm, m, in ("), ft ('). Angles: °, deg, rad.`);
  });

  it("every unit of the lists is read by the parser and every unit the parser reads is in the lists", () => {
    const text = expressionErrorText(error("40 yd"), t("en"));
    const listed = text.slice(text.indexOf("Lengths:"));
    // What the parser reads: the label and the typed short form of every length unit, and the three angle units.
    const lengths = ["1 mm", "1 cm", "1 m", "1 in", "1 ft", `1"`, "1'"];
    const angles = ["1°", "1 deg", "1 rad"];
    expect(lengths.map((read) => [read, evaluateExpression(read, { expected: "length" }).ok])).toEqual(lengths.map((read) => [read, true]));
    expect(angles.map((read) => [read, evaluateExpression(read, { expected: "angle" }).ok])).toEqual(angles.map((read) => [read, true]));
    const units = ["mm", "cm", "m", "in", "ft", `"`, `'`, "°", "deg", "rad"];
    expect(units.filter((unit) => !listed.includes(unit))).toEqual([]);
    // A unit that is not read is not listed either.
    expect(code("1 yd")).toBe("unknownUnit");
    expect(listed).not.toMatch(/yd|km|µm|gon/);
  });
});

/** The parts of an error the position tests compare. */
function pick(e: ExpressionError): { code: ExpressionErrorCode; position: number; length: number } {
  return { code: e.code, position: e.position, length: e.length };
}
