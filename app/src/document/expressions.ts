// Expressions for value fields and parameters: "2 * d0", "L/2 - 10", "10 mm + 1 in", "if(Width >= 200 mm; 2; 1)". A tokenizer, a
// recursive-descent parser to an AST and an evaluator with dimensional analysis. Pure functions, no document access, no
// eval: the text is only ever read by the code in this file. The engine never sees an expression, only the number the
// evaluator returns.
//
// Internal units are the document's: lengths in mm, angles in DEGREES (what quantity.ts stores), plain numbers as they are.
//
// Grammar (lowest to highest precedence):
//   value   := and ("or" and)*
//   and     := not ("and" not)*
//   not     := "not" not | compare
//   compare := sum [("=" | "<>" | "<" | "<=" | ">" | ">=") sum]      also == != ≤ ≥ ≠; no chains: "1 < x < 3" is an error
//   sum     := product (("+" | "-") product)*
//   product := unary (("*" | "/") unary)*              also the unicode signs of multiplication, middle dot and division
//   unary   := ("-" | "+") unary | power
//   power   := primary ("^" unary)?                    right-associative: 2^3^2 = 2^9; -2^2 = -4; 2^-2 = 0.25
//   primary := number [unit] | name | function "(" args ")" | "if" "(" value ";" value ";" value ")" | "(" value ")"
// There is no implicit multiplication ("2 d0" is an error): a name or a bracket right after a number would be ambiguous with
// a unit. A unit belongs to a number literal only ("(1+2) mm" is not read; write "(1+2) * 1 mm").
//
// Dimensions: every value carries integer exponents of length and angle. Plain numbers have (0,0), a length (1,0), an
// angle (0,1); length*length is an area (2,0) and sqrt turns it back into a length. Adding or subtracting needs equal
// dimensions, except for "bare" numbers (below). "length / length" is a plain number. Anything a field cannot hold (an area
// as the final result) is an error that names the dimensions: "Länge + Winkel geht nicht".
//
// Conditions: if(condition; then; else), nestable. The condition is a comparison, or several joined by "and", "or" and "not". These
// words stand between the comparisons and are no functions ("Width >= 200 mm and Height > 300 mm"), because that is how one says it
// and how most programming languages write it; "and(a; b)" gets an error that shows the right form. The language is the same in every
// UI language, so a file reads the same everywhere; a German word in its place ("wenn", "und") is answered with the right one.
//   - Both values of an "if" must have the same dimension, and so must the two sides of a comparison; a bare number adapts as in a sum.
//   - A comparison gives a TRUTH VALUE, which only a condition can use: it is no number, cannot be calculated with and is no result.
//   - Equal means equal within COMPARE_ABSOLUTE / COMPARE_RELATIVE, so 20 cm = 200 mm and 0.1 + 0.2 = 0.3 hold; "<" and ">" exclude
//     what is equal in this sense, "<=" and ">=" include it.
//   - The value that is not chosen must still make sense: its text must parse, its names must exist and its dimension must fit. Only
//     its calculation errors (division by zero, sqrt(-1), overflow) do not count, so "if(n = 0; 0; 10 / n)" works. The same holds for
//     the right side of "and" and "or" when the left side has decided. An exponent of a length must be known even there, because it
//     decides the dimension. The names in BOTH values count as used: for the dependency graph, the cycle check and renaming. So which
//     values depend on which never changes with a value, and a loop is found before it can happen.
// Stored text has one spelling of these signs and words (canonicalExpression): <=, >=, <>, = and lower case.
//
// Bare numbers (owner, 2026-11-25): a number typed without a unit, or arithmetic of such numbers only, takes the
// dimension of what it is added to or compared with. "20 cm + 20 m + 2" is 2 DOCUMENT UNITS long (options.settings), "30 + 15 deg"
// has 30 degrees, and a bare final result is read in the unit of the field (expected "length": document unit, "angle":
// degrees). In a product it stays a plain factor ("2 * 3 mm" = 6 mm). A reference (parameter, dimension) is never bare:
// "d0 + 5" with a length d0 adds 5 document units (5 is bare), "n + 5 mm" with a plain-number parameter n is an error.
//
// Trigonometry: sin, cos and tan take an angle (degrees, "30 deg", "30°", "pi/6 * 1 rad") or a PLAIN NUMBER, which is
// RADIANS (the mathematical convention, and what makes sin(pi/6) = 0.5 work). So sin(30) is sin of 30 radians; write
// sin(30°). Deliberately not "degrees for a bare number": pi, pi/6 and ratios would silently be read as tiny angles.
// asin, acos and atan take a plain number and return an angle (degrees). round, floor and ceil round the number as it is
// SHOWN: a length in the document unit, an angle in degrees ("round(1.7 in)" in an inch document is 2 in).
//
// Separators and the decimal comma: the number syntax is that of quantity.ts ("12,5" and "12.5" are both 12.5). Function
// arguments are separated by ";" always. A "," separates arguments only when it cannot belong to a number: a comma directly
// between two digits is a decimal comma ("max(1,5)" is max of ONE value, 1.5, and says so), so write "max(1; 5)" or
// "max(1, 5)" (a space after the comma). Contiguous digit runs mixing separators ("1,2.5", "1.2,3", "1,2,3") are refused as
// malformed numbers instead of guessed, like quantity.ts does for "1,2.5".
//
// Names: letters (also umlauts), digits and "_", not starting with a digit, at most 64 characters, compared ignoring case
// and Unicode composition (as in parameters.ts). Reserved: unit words, function names, "pi", and d + digits (the automatic
// dimension names; they are looked up like any name, the document supplies them). "if", "and", "or" and "not" are reserved for new
// names too, but a document may already have a parameter called that. They are therefore read by their place: "if" is the condition
// only right before "(", "and" and "or" only where an operator belongs, "not" only when an operand follows. All of these were syntax
// errors before the words existed, so every older formula keeps its meaning and nothing has to be migrated.
//
// Limits against hostile files: MAX_EXPRESSION_LENGTH characters and MAX_EXPRESSION_DEPTH nested brackets, calls and
// unary/power chains. Both are checked before the work they guard, so the cost of any input stays linear in its length.
//
// Errors carry a code, the position (index into the text as given, UTF-16 units) and length of the offending part and the
// message key "expression.error.<code>" with its arguments; expressionErrorText() fills the text from any translate function.
import { MAX_MODEL_EXTENT_MM } from "./model-limits.ts";
import { ANGLE_UNITS, formatLengthLimit, MAX_ANGLE_DEG, typedUnitLists } from "./quantity.ts";
import type { DocumentSettings, LengthUnit } from "./types.ts";
import { lengthUnitInfo, lengthUnitOf, lengthUnitOfSuffix, LENGTH_UNITS, mmToUnit, unitToMm } from "./units.ts";

export const MAX_EXPRESSION_LENGTH = 1000;
export const MAX_EXPRESSION_DEPTH = 32;
export const MAX_FUNCTION_ARGUMENTS = 32;
/** Longest name (the same limit as parameters.ts). */
export const MAX_EXPRESSION_NAME_LENGTH = 64;
/** Largest exponent of length or angle in an intermediate result (length^4 and beyond is no real quantity). */
const MAX_DIMENSION_EXPONENT = 4;

/** What a field holds. Lengths are mm, angles degrees, scalars plain numbers. */
export type ValueKind = "scalar" | "length" | "angle";

/** The dimensions error messages name. */
export type DimensionId = "scalar" | "length" | "angle" | "area" | "volume" | "other" | "angleOrScalar" | "lengthAngleOrScalar";

export const EXPRESSION_ERROR_CODES = [
  "empty", // nothing typed
  "tooLong", // longer than MAX_EXPRESSION_LENGTH
  "tooDeep", // nested deeper than MAX_EXPRESSION_DEPTH
  "badCharacter", // a character that belongs to no token
  "badNumber", // a malformed number ("1.2.3", "1,2.5") or one that overflows
  "unknownUnit", // a word right after a number that is no unit ("40 yd")
  "unexpectedUnit", // a unit where no number precedes it ("mm + 2", "(1+2) mm")
  "unexpectedToken", // an operator or bracket where an operand or operator belongs
  "unexpectedEnd", // the text ends inside an expression ("2 +")
  "unclosedParen", // "(" without ")"
  "unknownName", // a name that is no parameter or dimension
  "unknownFunction", // "name(" with a name that is no function
  "functionNeedsParen", // "sin" without brackets
  "argumentCount", // wrong number of arguments of a function that takes exactly one
  "argumentCountMin", // min and max take at least two
  "tooManyArguments", // more than MAX_FUNCTION_ARGUMENTS
  "dimensionMismatch", // "length + angle"
  "argumentKinds", // min/max over values of different dimensions
  "ifParts", // "if" without exactly three parts
  "ifNeedsParen", // "if" without brackets
  "wordNeedsValues", // "and", "or" or "not" where a value belongs, or written like a function
  "foreignWord", // "wenn", "und" ...: the word of the formula language is another one
  "elseWord", // "else", "sonst", "then", "dann": the parts of "if" are separated by semicolons
  "chainedComparison", // "1 < x < 3"
  "branchKinds", // the two values of an "if" have different dimensions
  "conditionNeeded", // a number where a condition belongs
  "truthNotNumber", // a comparison where a number belongs
  "truthResult", // the whole formula is a condition
  "functionArgumentKind", // "sin(10 mm)"
  "sqrtDimension", // sqrt of a length
  "exponentNotScalar", // "2 ^ 3 mm"
  "exponentNotInteger", // "(1 mm) ^ 0.5"
  "dimensionTooHigh", // length^5
  "domain", // sqrt(-1), asin(2), tan(90°)
  "divisionByZero",
  "notFinite", // overflow
  "resultKind", // the result is not of the kind the field holds
  "tooLarge", // beyond the model limits
  "notPositive",
  "zero",
  "countNotWhole", // a count (EvaluateOptions.count) that is no whole number
  "countTooSmall",
  "countTooLarge",
  "countLimit", // a count the sketch has no room for (a limit of the sketch other than the range of the count)
  "countInUse", // fewer copies or sides would take away something another value or element needs
  "outOfRange", // graph: the result lies outside the range the value may have (an angle between two lines: 0 to 180 degrees)
  "cycle", // graph: the value depends on itself
  "dependencyFailed", // graph: a value it uses has an error
] as const;
export type ExpressionErrorCode = (typeof EXPRESSION_ERROR_CODES)[number];

export type ExpressionMessageKey = `expression.error.${ExpressionErrorCode}` | `expression.dimension.${DimensionId}` | "expression.decimalSign";
export type ExpressionArgs = Readonly<Record<string, string | number>>;

export interface ExpressionError {
  readonly code: ExpressionErrorCode;
  /** Index of the offending part in the text as given (0-based, UTF-16 code units). */
  readonly position: number;
  /** Length of the offending part (0 at the end of the text). */
  readonly length: number;
  readonly messageKey: ExpressionMessageKey;
  /** Placeholders of the message. left, right, found and expected hold DimensionIds (translated by expressionErrorText). */
  readonly args: ExpressionArgs;
}

/** Arguments that hold a DimensionId and are translated through "expression.dimension.*". */
const DIMENSION_ARGS: ReadonlySet<string> = new Set(["left", "right", "found", "expected"]);
/** Arguments that hold a number: a check of the document knows no language, so the sign of the text's language is set here. */
const NUMBER_ARGS: ReadonlySet<string> = new Set(["value", "max", "maxLength"]);

/** The message of an error. translate is the i18n function (or any function with this shape). */
export function expressionErrorText(error: ExpressionError, translate: (key: ExpressionMessageKey, params?: ExpressionArgs) => string): string {
  const params: Record<string, string | number> = {};
  for (const [name, value] of Object.entries(error.args)) {
    params[name] = DIMENSION_ARGS.has(name) && typeof value === "string" ? translate(`expression.dimension.${value as DimensionId}`) : value;
    if (NUMBER_ARGS.has(name) && /\d\.\d/.test(String(value)) && translate("expression.decimalSign") === ",") params[name] = String(value).replace(".", ",");
  }
  return translate(error.messageKey, params);
}

export function makeExpressionError(code: ExpressionErrorCode, position: number, length: number, args: ExpressionArgs = {}): ExpressionError {
  return { code, position, length, messageKey: `expression.error.${code}`, args };
}

/** Thrown inside the parser and evaluator; never leaves this module. */
class Failure extends Error {
  readonly error: ExpressionError;
  constructor(error: ExpressionError) {
    super(error.code);
    this.error = error;
  }
}
const fail = (code: ExpressionErrorCode, start: number, end: number, args?: ExpressionArgs): never => {
  throw new Failure(makeExpressionError(code, start, end - start, args));
};
/**
 * The arguments of the "unknown unit" error: the unit as typed and the lists of the units the parser reads. The lists come from the tables
 * the parser itself uses (units.ts, quantity.ts), not from the catalogue, so a unit that is added later is named without a change to the texts.
 */
const unknownUnitArgs = (unit: string): ExpressionArgs => {
  const lists = typedUnitLists();
  return { unit, lengthUnits: lists.lengths, angleUnits: lists.angles };
};

// ---------------------------------------------------------------------------------------------------------------------
// Names

/** Names are compared ignoring case and Unicode composition ("Länge" and "LÄNGE" are the same name). */
export const nameKey = (name: string): string => name.normalize("NFC").toLowerCase();

const IDENTIFIER = /^[\p{L}_][\p{L}\p{N}_]*$/u;
const DIMENSION_NAME = /^d\d+$/i;
/** Unit signs that are no letters: the degree sign and the inch and foot marks. */
const UNIT_SYMBOLS: ReadonlySet<string> = new Set(["°", ...LENGTH_UNITS.flatMap((u) => u.aliases)]);
const UNIT_WORDS: ReadonlySet<string> = new Set([...LENGTH_UNITS.map((u) => u.label), "deg", "rad"]);
export const CONSTANT_NAMES: readonly string[] = ["pi"];
/** The words of conditions. New names may not use them; a formula reads them by their place (see the header). */
export const CONDITION_WORDS: readonly string[] = ["if", "and", "or", "not"];
/** Words somebody may type instead, with the word of the formula language. They stay free as names. */
const FOREIGN_WORDS: ReadonlyMap<string, string> = new Map([
  ["wenn", "if"],
  ["und", "and"],
  ["oder", "or"],
  ["nicht", "not"],
]);
const ELSE_WORDS: ReadonlySet<string> = new Set(["then", "else", "dann", "sonst"]);

export type ExpressionNameError = "empty" | "tooLong" | "notIdentifier" | "reservedFunction" | "reservedWord" | "reservedConstant" | "reservedUnit" | "reservedDimension";

/** The automatic dimension names: d0, d1 ... (any case). */
export const isDimensionName = (name: string): boolean => DIMENSION_NAME.test(name);

/** What is wrong with a name a parameter may get, or null. Uniqueness is the caller's business (parameters.ts). */
export function expressionNameError(name: string): ExpressionNameError | null {
  if (name === "") return "empty";
  if (name.length > MAX_EXPRESSION_NAME_LENGTH) return "tooLong";
  if (!IDENTIFIER.test(name)) return "notIdentifier";
  const key = nameKey(name);
  if (DIMENSION_NAME.test(key)) return "reservedDimension";
  if (UNIT_WORDS.has(key)) return "reservedUnit";
  if (FUNCTIONS.has(key)) return "reservedFunction";
  if (CONDITION_WORDS.includes(key)) return "reservedWord";
  if (CONSTANT_NAMES.includes(key)) return "reservedConstant";
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Tokenizer

type TokenType = "num" | "unit" | "id" | "op" | "eof";
interface Token {
  readonly t: TokenType;
  readonly start: number;
  readonly end: number;
  /** num: the number as typed; unit and id: the word or symbol; op: the canonical operator. */
  readonly text: string;
  /** num only. */
  readonly value: number;
}

// Digits with an optional ".digits*" or ",digits" part and an optional exponent, or ".digits". A comma counts only when digits follow.
const NUMBER_AT = /(?:\d+(?:\.\d*|,\d+)?|\.\d+)(?:[eE][+-]?\d+)?/y;
const WORD_AT = /[\p{L}_][\p{L}\p{N}_]*/uy;
const MALFORMED_TAIL = /[\d.,]+/y;
const OPERATORS: ReadonlyMap<string, string> = new Map([
  ["+", "+"],
  ["-", "-"],
  ["−", "-"], // minus sign
  ["*", "*"],
  ["×", "*"], // multiplication sign
  ["·", "*"], // middle dot
  ["∙", "*"], // bullet operator
  ["/", "/"],
  ["÷", "/"], // division sign
  ["^", "^"],
  ["(", "("],
  [")", ")"],
  [";", ";"],
  [",", ","],
  ["=", "="],
  ["==", "="],
  ["<>", "<>"],
  ["!=", "<>"],
  ["≠", "<>"],
  ["<", "<"],
  ["<=", "<="],
  ["≤", "<="],
  [">", ">"],
  [">=", ">="],
  ["≥", ">="],
]);
const COMPARISONS: ReadonlySet<string> = new Set(["=", "<>", "<", "<=", ">", ">="]);
const isDigit = (c: string | undefined): boolean => c !== undefined && c >= "0" && c <= "9";

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const push = (t: TokenType, start: number, end: number, tokenText: string, value = 0): void => {
    tokens.push({ t, start, end, text: tokenText, value });
  };
  while (i < text.length) {
    const ch = text.charAt(i);
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (isDigit(ch) || (ch === "." && isDigit(text.charAt(i + 1)))) {
      NUMBER_AT.lastIndex = i;
      const m = NUMBER_AT.exec(text);
      const raw = m?.[0] ?? ch;
      const end = i + raw.length;
      const next = text.charAt(end);
      // A second separator right after the number ("1.2.3", "1,2.5", "1.2,3") is malformed, never guessed.
      if (next === "." || (next === "," && isDigit(text.charAt(end + 1)))) {
        MALFORMED_TAIL.lastIndex = end;
        const tail = MALFORMED_TAIL.exec(text)?.[0] ?? "";
        fail("badNumber", i, end + tail.length, { text: raw + tail });
      }
      const value = Number(raw.replace(",", "."));
      if (!Number.isFinite(value)) fail("badNumber", i, end, { text: raw });
      push("num", i, end, raw, value);
      i = end;
      continue;
    }
    if (UNIT_SYMBOLS.has(ch)) {
      push("unit", i, i + 1, ch);
      i++;
      continue;
    }
    const pair = text.slice(i, i + 2);
    const sign = OPERATORS.has(pair) ? pair : ch;
    const op = OPERATORS.get(sign);
    if (op !== undefined) {
      push("op", i, i + sign.length, op);
      i += sign.length;
      continue;
    }
    WORD_AT.lastIndex = i;
    const w = WORD_AT.exec(text);
    if (w) {
      const word = w[0];
      const end = i + word.length;
      // A unit word is a unit only right after a number; everywhere else it is a (reserved) name.
      const afterNumber = tokens[tokens.length - 1]?.t === "num";
      push(afterNumber && (UNIT_WORDS.has(nameKey(word)) || ANGLE_UNITS.has(nameKey(word))) ? "unit" : "id", i, end, word);
      i = end;
      continue;
    }
    const character = String.fromCodePoint(text.codePointAt(i) ?? 0);
    fail("badCharacter", i, i + character.length, { char: character });
  }
  push("eof", text.length, text.length, "");
  return tokens;
}

// ---------------------------------------------------------------------------------------------------------------------
// AST and parser

export interface ExpressionReference {
  /** The name as typed. */
  readonly name: string;
  /** nameKey(name): what lookups use. */
  readonly key: string;
  readonly position: number;
  readonly length: number;
}

interface Span {
  readonly start: number;
  readonly end: number;
}
interface NumberNode extends Span {
  readonly type: "number";
  /** In mm (length), degrees (angle) or as typed (scalar). */
  readonly n: number;
  readonly kind: ValueKind;
  /** A number without a unit (or the constant pi): takes the dimension of what it is combined with. */
  readonly bare: boolean;
}
interface RefNode extends Span {
  readonly type: "ref";
  readonly name: string;
  readonly key: string;
}
interface UnaryNode extends Span {
  readonly type: "unary";
  readonly op: "-" | "+";
  readonly arg: ExprNode;
}
interface BinaryNode extends Span {
  readonly type: "binary";
  readonly op: "+" | "-" | "*" | "/" | "^";
  readonly left: ExprNode;
  readonly right: ExprNode;
  /** Where the operator stands: dimension errors point there. */
  readonly opStart: number;
}
interface CallNode extends Span {
  readonly type: "call";
  readonly name: string;
  readonly key: string;
  readonly args: readonly ExprNode[];
}
export type ComparisonOperator = "=" | "<>" | "<" | "<=" | ">" | ">=";
interface CompareNode extends Span {
  readonly type: "compare";
  readonly op: ComparisonOperator;
  readonly left: ExprNode;
  readonly right: ExprNode;
  readonly opStart: number;
  readonly opEnd: number;
}
interface LogicNode extends Span {
  readonly type: "logic";
  readonly op: "and" | "or";
  readonly left: ExprNode;
  readonly right: ExprNode;
}
interface NotNode extends Span {
  readonly type: "not";
  readonly arg: ExprNode;
}
interface IfNode extends Span {
  readonly type: "if";
  readonly condition: ExprNode;
  readonly then: ExprNode;
  readonly otherwise: ExprNode;
}
export type ExprNode = NumberNode | RefNode | UnaryNode | BinaryNode | CallNode | CompareNode | LogicNode | NotNode | IfNode;

/** A sign or word that is stored in another spelling than it was typed (canonicalExpression). */
interface Respelling extends Span {
  readonly text: string;
}

export type ParseResult =
  | { ok: true; ast: ExprNode; references: readonly ExpressionReference[]; text: string; respellings: readonly Respelling[] }
  | { ok: false; error: ExpressionError };

interface FnSpec {
  readonly min: number;
  readonly max: number;
  readonly apply: (args: readonly Val[], argNodes: readonly ExprNode[], ctx: Ctx, call: CallNode) => Val;
}

/** Parses an expression. Fails with the first error, positions refer to text. */
export function parseExpression(text: string): ParseResult {
  try {
    if (text.trim() === "") fail("empty", 0, 0);
    if (text.length > MAX_EXPRESSION_LENGTH) fail("tooLong", 0, text.length, { max: MAX_EXPRESSION_LENGTH });
    const tokens = tokenize(text);
    return parseTokens(tokens, text);
  } catch (e) {
    if (e instanceof Failure) return { ok: false, error: e.error };
    throw e;
  }
}

function parseTokens(tokens: readonly Token[], text: string): ParseResult {
  let i = 0;
  let depth = 0;
  const references: ExpressionReference[] = [];
  const respellings: Respelling[] = [];
  const peek = (): Token => tokens[i] ?? (tokens[tokens.length - 1] as Token);
  const take = (): Token => {
    const t = peek();
    if (t.t !== "eof") i++;
    return t;
  };
  const isOp = (t: Token, op: string): boolean => t.t === "op" && t.text === op;
  const isWord = (t: Token, word: string): boolean => t.t === "id" && nameKey(t.text) === word;
  /** Remembers the stored spelling of a sign or word when it was typed differently. */
  const spell = (t: Token, stored: string): void => {
    if (text.slice(t.start, t.end) !== stored) respellings.push({ start: t.start, end: t.end, text: stored });
  };
  /** Fails for a word that stands where a word of the formula language belongs ("und" for "and"). */
  const refuseForeign = (t: Token): void => {
    if (t.t !== "id") return;
    const word = FOREIGN_WORDS.get(nameKey(t.text));
    if (word !== undefined) fail("foreignWord", t.start, t.end, { typed: t.text, word });
    if (ELSE_WORDS.has(nameKey(t.text))) fail("elseWord", t.start, t.end, { typed: t.text });
  };
  const enter = (at: Token): void => {
    depth++;
    if (depth > MAX_EXPRESSION_DEPTH) fail("tooDeep", at.start, at.end, { max: MAX_EXPRESSION_DEPTH });
  };

  /** The error for a token that does not fit where it stands. */
  const unexpected = (t: Token): never => {
    const before = tokens[i - 1];
    if (t.t === "eof") return fail("unexpectedEnd", t.start, t.end);
    if (t.t === "unit") return fail("unexpectedUnit", t.start, t.end, { unit: t.text });
    refuseForeign(t);
    // "else 2": the word was read as a name, and the value behind it is what does not fit.
    if (before?.t === "id" && ELSE_WORDS.has(nameKey(before.text))) return fail("elseWord", before.start, before.end, { typed: before.text });
    if (isWord(t, "not")) return fail("wordNeedsValues", t.start, t.end, { name: "not" });
    if (isWord(t, "if")) return fail("unexpectedToken", t.start, t.end, { token: t.text });
    // A word right behind a number is a unit the program does not know ("40 yd"), not a missing operator.
    if (t.t === "id" && before?.t === "num") return fail("unknownUnit", t.start, t.end, unknownUnitArgs(t.text));
    if (t.t === "id" && (UNIT_WORDS.has(nameKey(t.text)) || ANGLE_UNITS.has(nameKey(t.text)))) return fail("unexpectedUnit", t.start, t.end, { unit: t.text });
    return fail("unexpectedToken", t.start, t.end, { token: t.text });
  };

  /** A whole expression, condition or value: what stands in brackets, in an argument and in the field. */
  /**
   * The part of the text from a token to the last one taken. A part made of others takes its ends from here and not from them: brackets make no node of their own, so
   * the part "3 + 4" of "2 * (3 + 4)" ends before the bracket that belongs to the product.
   */
  const upToHere = (first: Token): Span => ({ start: first.start, end: (tokens[i - 1] ?? first).end });

  function parseValue(): ExprNode {
    const first = peek();
    let left = parseAnd();
    for (let t = peek(); isWord(t, "or"); t = peek()) {
      take();
      spell(t, "or");
      const right = parseAnd();
      left = { type: "logic", op: "or", left, right, ...upToHere(first) };
    }
    return left;
  }

  function parseAnd(): ExprNode {
    const first = peek();
    let left = parseNot();
    for (let t = peek(); isWord(t, "and"); t = peek()) {
      take();
      spell(t, "and");
      const right = parseNot();
      left = { type: "logic", op: "and", left, right, ...upToHere(first) };
    }
    return left;
  }

  function parseNot(): ExprNode {
    const t = peek();
    const next = tokens[i + 1];
    const operandFollows = next !== undefined && (next.t === "num" || next.t === "id" || isOp(next, "("));
    // A name followed by "and" or "or" is a name ("not and Width > 1" belongs to a parameter called "not", if there is one).
    if (!operandFollows || (next.t === "id" && (isWord(next, "and") || isWord(next, "or")))) return parseCompare();
    if (isWord(t, "nicht")) refuseForeign(t);
    if (!isWord(t, "not")) return parseCompare();
    take();
    spell(t, "not");
    enter(t);
    const arg = parseNot();
    depth--;
    return { type: "not", arg, ...upToHere(t) };
  }

  function parseCompare(): ExprNode {
    const first = peek();
    const left = parseSum();
    const t = peek();
    if (t.t !== "op" || !COMPARISONS.has(t.text)) return left;
    take();
    spell(t, t.text);
    const right = parseSum();
    const more = peek();
    if (more.t === "op" && COMPARISONS.has(more.text)) return fail("chainedComparison", more.start, more.end);
    return { type: "compare", op: t.text as ComparisonOperator, left, right, ...upToHere(first), opStart: t.start, opEnd: t.end };
  }

  function parseSum(): ExprNode {
    const first = peek();
    let left = parseProduct();
    for (let t = peek(); isOp(t, "+") || isOp(t, "-"); t = peek()) {
      take();
      const right = parseProduct();
      left = { type: "binary", op: t.text as "+" | "-", left, right, ...upToHere(first), opStart: t.start };
    }
    return left;
  }

  function parseProduct(): ExprNode {
    const first = peek();
    let left = parseUnary();
    for (let t = peek(); isOp(t, "*") || isOp(t, "/"); t = peek()) {
      take();
      const right = parseUnary();
      left = { type: "binary", op: t.text as "*" | "/", left, right, ...upToHere(first), opStart: t.start };
    }
    return left;
  }

  function parseUnary(): ExprNode {
    const t = peek();
    if (isOp(t, "-") || isOp(t, "+")) {
      take();
      enter(t);
      const arg = parseUnary();
      depth--;
      return { type: "unary", op: t.text as "-" | "+", arg, ...upToHere(t) };
    }
    return parsePower();
  }

  function parsePower(): ExprNode {
    const first = peek();
    const base = parsePrimary();
    const t = peek();
    if (!isOp(t, "^")) return base;
    take();
    enter(t);
    const exponent = parseUnary();
    depth--;
    return { type: "binary", op: "^", left: base, right: exponent, ...upToHere(first), opStart: t.start };
  }

  function parseBracketed(open: Token, inner: () => ExprNode): ExprNode {
    enter(open);
    const node = inner();
    depth--;
    return node;
  }

  function expectClose(open: Token): Token {
    const t = peek();
    if (isOp(t, ")")) return take();
    if (t.t === "eof") return fail("unclosedParen", open.start, open.end);
    return unexpected(t);
  }

  function parsePrimary(): ExprNode {
    const t = take();
    if (t.t === "num") {
      const u = peek();
      if (u.t !== "unit") return { type: "number", n: t.value, kind: "scalar", bare: true, start: t.start, end: t.end };
      take();
      const lengthUnit = lengthUnitOfSuffix(u.text);
      if (lengthUnit !== undefined) return { type: "number", n: unitToMm(t.value, lengthUnit), kind: "length", bare: false, start: t.start, end: u.end };
      const factor = ANGLE_UNITS.get(nameKey(u.text));
      if (factor === undefined) return fail("unknownUnit", u.start, u.end, unknownUnitArgs(u.text));
      // Not rounded here: "pi * 1 rad" must come out as 180; the result is rounded once, at the end.
      return { type: "number", n: t.value * factor, kind: "angle", bare: false, start: t.start, end: u.end };
    }
    if (isOp(t, "(")) {
      const inner = parseBracketed(t, parseValue);
      expectClose(t);
      return inner;
    }
    if (t.t === "id") {
      const key = nameKey(t.text);
      if (isOp(peek(), "(")) {
        const spec = FUNCTIONS.get(key);
        if (!spec && key !== "if") {
          refuseForeign(t);
          if (CONDITION_WORDS.includes(key)) return fail("wordNeedsValues", t.start, t.end, { name: key });
          return fail("unknownFunction", t.start, t.end, { name: t.text });
        }
        const open = take();
        const args: ExprNode[] = [];
        if (!isOp(peek(), ")")) {
          for (;;) {
            args.push(parseBracketed(open, parseValue));
            const s = peek();
            if (isOp(s, ";") || isOp(s, ",")) {
              take();
              if (args.length >= MAX_FUNCTION_ARGUMENTS) fail("tooManyArguments", s.start, s.end, { name: t.text, max: MAX_FUNCTION_ARGUMENTS });
              continue;
            }
            break;
          }
        }
        const close = expectClose(open);
        if (!spec) {
          const [condition, then, otherwise] = args;
          if (args.length !== 3 || !condition || !then || !otherwise) return fail("ifParts", t.start, close.end, { found: args.length });
          spell(t, "if");
          return { type: "if", condition, then, otherwise, start: t.start, end: close.end };
        }
        if (args.length < spec.min || args.length > spec.max) {
          if (spec.max === 1) fail("argumentCount", t.start, close.end, { name: t.text, found: args.length });
          fail("argumentCountMin", t.start, close.end, { name: t.text, found: args.length });
        }
        return { type: "call", name: t.text, key, args, start: t.start, end: close.end };
      }
      if (FUNCTIONS.has(key)) return fail("functionNeedsParen", t.start, t.end, { name: t.text });
      if (UNIT_WORDS.has(key) || ANGLE_UNITS.has(key)) return fail("unexpectedUnit", t.start, t.end, { unit: t.text });
      if (key === "pi") return { type: "number", n: Math.PI, kind: "scalar", bare: true, start: t.start, end: t.end };
      references.push({ name: t.text, key, position: t.start, length: t.end - t.start });
      return { type: "ref", name: t.text, key, start: t.start, end: t.end };
    }
    // Hand the token back so unexpected() sees the one before it correctly.
    if (t.t !== "eof") i--;
    return unexpected(t);
  }

  const ast = parseValue();
  const rest = peek();
  if (rest.t !== "eof") unexpected(rest);
  return { ok: true, ast, references, text, respellings };
}

// ---------------------------------------------------------------------------------------------------------------------
// Evaluator

/** A value with dimension exponents of length (l) and angle (a). n is in mm and degrees. */
interface Val {
  readonly n: number;
  readonly l: number;
  readonly a: number;
  readonly bare: boolean;
  /**
   * Bare values only: the parts of the text that produced it, so a coerced one can be pinned to a unit (EvaluateResult.pins). One part,
   * except for an "if", whose two values are pinned each on its own.
   */
  readonly spans?: readonly Span[];
  /** The result of a comparison (n is 1 or 0): only a condition can use it. */
  readonly truth?: true;
}

/** What a reference stands for: mm, degrees or a plain number. */
export interface ScopeValue {
  readonly value: number;
  readonly kind: ValueKind;
}

export interface EvaluateOptions {
  /** The kind the field holds. Absent: whichever kind comes out (length, angle or plain number). */
  expected?: ValueKind;
  /** Document settings: lengthUnit is what a bare number added to a length means. Absent: mm. */
  settings?: Pick<DocumentSettings, "lengthUnit">;
  /** Looks a name up; the argument is nameKey(name). Absent: every name is unknown. */
  resolve?: (key: string) => ScopeValue | undefined;
  /** As in quantity.ts: "positive": > 0, "nonZero": any sign but not 0. Default any. */
  sign?: "positive" | "nonZero" | "any";
  /** The field holds a count (expected "scalar"): the result must be a whole number in this range. It is never rounded, only freed of float noise. */
  count?: CountRange;
  /** Messages name limits with a decimal comma. */
  decimalComma?: boolean;
}

/** The smallest and the largest count a field takes. */
export interface CountRange {
  readonly min: number;
  readonly max: number;
}

/** A part of the text as UTF-16 indexes: start inclusive, end exclusive. */
export interface TextSpan {
  readonly start: number;
  readonly end: number;
}

/** One call that rounded a length; `loose`: its argument is a sum or a difference, so it needs brackets when something is put behind it. */
export interface LengthRounding {
  readonly call: TextSpan;
  readonly argument: TextSpan;
  readonly loose: boolean;
}

export type EvaluateResult =
  | {
      ok: true;
      value: number;
      kind: ValueKind;
      references: readonly ExpressionReference[];
      /**
       * The parts of the text that meant "this many document units" because a number without a unit met a length ("d0 + 5", or a
       * bare result in a length field). The value of such a text changes with the document unit; pinBareLengths writes the unit in, so a
       * stored formula keeps its meaning.
       */
      pins: readonly TextSpan[];
      /** The calls of round, floor and ceil that rounded a length, which they do in the document unit, the inner ones first (withoutDocumentUnit). */
      roundings: readonly LengthRounding[];
    }
  | { ok: false; error: ExpressionError };

interface Ctx {
  readonly unit: LengthUnit;
  readonly resolve: (key: string) => ScopeValue | undefined;
  /** The parts of the text that were read as lengths in the document unit (a number without a unit met a length). */
  readonly pins: Span[];
  readonly roundings: LengthRounding[];
  /** The text, for messages that quote a part of it. */
  readonly text: string;
  /** Above 0 inside a value that is not chosen: calculation errors give NaN there instead of failing (valueFail). */
  quiet: number;
}

/** At most this many characters of the formula are quoted in a message. */
const MAX_QUOTED = 40;
const quoted = (at: Span, ctx: Ctx): string => {
  const part = ctx.text.slice(at.start, at.end);
  return part.length > MAX_QUOTED ? `${Array.from(part).slice(0, MAX_QUOTED).join("")}…` : part;
};

/** A calculation error: fails, or gives NaN inside a value that is not chosen (its result is never used). */
const valueFail = (ctx: Ctx, code: ExpressionErrorCode, start: number, end: number, args?: ExpressionArgs): number => (ctx.quiet > 0 ? Number.NaN : fail(code, start, end, args));

const isScalar = (v: Pick<Val, "l" | "a">): boolean => v.l === 0 && v.a === 0;
const isLength = (v: Pick<Val, "l" | "a">): boolean => v.l === 1 && v.a === 0;
const isAngle = (v: Pick<Val, "l" | "a">): boolean => v.l === 0 && v.a === 1;

export function dimensionOf(v: Pick<Val, "l" | "a">): DimensionId {
  if (isScalar(v)) return "scalar";
  if (isLength(v)) return "length";
  if (isAngle(v)) return "angle";
  if (v.a === 0 && v.l === 2) return "area";
  if (v.a === 0 && v.l === 3) return "volume";
  return "other";
}

const VALUE_KIND_DIMS: Readonly<Record<ValueKind, Pick<Val, "l" | "a">>> = { scalar: { l: 0, a: 0 }, length: { l: 1, a: 0 }, angle: { l: 0, a: 1 } };

/** 12 significant digits like quantity.ts, so float noise (0.1 + 0.2, sin(180°)) does not show. -0 becomes 0. */
const tidy = (n: number): number => {
  const r = Number(n.toPrecision(12));
  return r === 0 ? 0 : r;
};

/** A bare number made into a length (document unit) or an angle (degrees), by the dimension it meets. */
function coerceBare(v: Val, target: Pick<Val, "l" | "a">, ctx: Ctx): Val {
  if (!isLength(target)) return { n: v.n, l: 0, a: 1, bare: false };
  // Only lengths depend on the document unit (an angle is always degrees): remember where the unit was assumed.
  if (v.spans) ctx.pins.push(...v.spans);
  return { n: unitToMm(v.n, ctx.unit), l: 1, a: 0, bare: false };
}

/** Brings two values to the same dimension (bare numbers adapt), or null when they cannot be. */
function align(x: Val, y: Val, ctx: Ctx): readonly [Val, Val] | null {
  if (x.l === y.l && x.a === y.a) return [x, y];
  if (x.bare && (isLength(y) || isAngle(y))) return [coerceBare(x, y, ctx), y];
  if (y.bare && (isLength(x) || isAngle(x))) return [x, coerceBare(y, x, ctx)];
  return null;
}

const finite = (v: Val, at: Span, ctx: Ctx): Val => (Number.isFinite(v.n) ? v : { ...v, n: valueFail(ctx, "notFinite", at.start, at.end) });

function checkDims(l: number, a: number, at: Span): void {
  if (Math.abs(l) > MAX_DIMENSION_EXPONENT || Math.abs(a) > MAX_DIMENSION_EXPONENT) fail("dimensionTooHigh", at.start, at.end, { max: MAX_DIMENSION_EXPONENT });
}

const kindError = (name: string, expected: DimensionId, v: Val, at: Span): never => fail("functionArgumentKind", at.start, at.end, { name, expected, found: dimensionOf(v) });

const scalarVal = (n: number, bare: boolean): Val => ({ n, l: 0, a: 0, bare });
const angleVal = (rad: number): Val => ({ n: tidy((rad * 180) / Math.PI), l: 0, a: 1, bare: false });

/** The number of an argument in radians: an angle or a plain number (radians). */
function radians(name: string, v: Val, at: Span): number {
  if (isScalar(v)) return v.n;
  if (isAngle(v)) return (v.n * Math.PI) / 180;
  return kindError(name, "angleOrScalar", v, at);
}

function trig(name: string, fn: (x: number) => number): FnSpec {
  return {
    min: 1,
    max: 1,
    apply: (args, nodes, ctx, call) => {
      const v = args[0] as Val;
      const x = radians(name, v, nodes[0] as Span);
      // tan(90°) and its kin are not numbers: the float result is huge instead of infinite.
      if (name === "tan" && Math.abs(Math.cos(x)) < 1e-12) return scalarVal(valueFail(ctx, "domain", call.start, call.end, { name }), v.bare);
      const r = fn(x);
      // sin(180°) and cos(90°) are 1e-16 in floating point, not 0.
      return scalarVal(Math.abs(r) < 1e-14 ? 0 : tidy(r), v.bare);
    },
  };
}

function inverseTrig(name: string, fn: (x: number) => number, inDomain: (x: number) => boolean): FnSpec {
  return {
    min: 1,
    max: 1,
    apply: (args, nodes, ctx, call) => {
      const v = args[0] as Val;
      if (!isScalar(v)) return kindError(name, "scalar", v, nodes[0] as Span);
      // A hair over 1 (1.0000000000001 from a division) is rounding noise, not a domain error.
      const x = Math.abs(v.n) - 1 < 1e-12 && Math.abs(v.n) > 1 ? Math.sign(v.n) : v.n;
      return angleVal(inDomain(x) ? fn(x) : valueFail(ctx, "domain", call.start, call.end, { name }));
    },
  };
}

function rounding(name: string, fn: (x: number) => number): FnSpec {
  return {
    min: 1,
    max: 1,
    apply: (args, nodes, ctx, call) => {
      const v = args[0] as Val;
      if (isScalar(v)) return { ...v, n: fn(tidy(v.n)) };
      if (isAngle(v)) return { ...v, n: fn(tidy(v.n)) };
      if (!isLength(v)) return kindError(name, "lengthAngleOrScalar", v, nodes[0] as Span);
      const arg = nodes[0] as ExprNode;
      ctx.roundings.push({ call: { start: call.start, end: call.end }, argument: { start: arg.start, end: arg.end }, loose: arg.type === "binary" && (arg.op === "+" || arg.op === "-") });
      return { ...v, n: unitToMm(fn(mmToUnit(v.n, ctx.unit)), ctx.unit) };
    },
  };
}

function extremum(name: string, pick: (a: number, b: number) => number): FnSpec {
  return {
    min: 2,
    max: MAX_FUNCTION_ARGUMENTS,
    apply: (args, nodes, ctx) => {
      let acc = args[0] as Val;
      for (let k = 1; k < args.length; k++) {
        const next = args[k] as Val;
        const pair = align(acc, next, ctx);
        if (!pair) {
          const at = nodes[k] as Span;
          return fail("argumentKinds", at.start, at.end, { name, left: dimensionOf(acc), right: dimensionOf(next) });
        }
        acc = { ...pair[0], n: pick(pair[0].n, pair[1].n), bare: pair[0].bare && pair[1].bare };
      }
      return acc;
    },
  };
}

const FUNCTIONS: ReadonlyMap<string, FnSpec> = new Map<string, FnSpec>([
  ["sin", trig("sin", Math.sin)],
  ["cos", trig("cos", Math.cos)],
  ["tan", trig("tan", Math.tan)],
  ["asin", inverseTrig("asin", Math.asin, (x) => x >= -1 && x <= 1)],
  ["acos", inverseTrig("acos", Math.acos, (x) => x >= -1 && x <= 1)],
  ["atan", inverseTrig("atan", Math.atan, () => true)],
  [
    "sqrt",
    {
      min: 1,
      max: 1,
      apply: (args, nodes, ctx, call) => {
        const v = args[0] as Val;
        if (v.l % 2 !== 0 || v.a % 2 !== 0) return fail("sqrtDimension", (nodes[0] as Span).start, (nodes[0] as Span).end, { found: dimensionOf(v) });
        return { n: v.n < 0 ? valueFail(ctx, "domain", call.start, call.end, { name: call.name }) : Math.sqrt(v.n), l: v.l / 2, a: v.a / 2, bare: v.bare };
      },
    },
  ],
  ["abs", { min: 1, max: 1, apply: (args) => ({ ...(args[0] as Val), n: Math.abs((args[0] as Val).n) }) }],
  ["min", extremum("min", Math.min)],
  ["max", extremum("max", Math.max)],
  ["round", rounding("round", Math.round)],
  ["floor", rounding("floor", Math.floor)],
  ["ceil", rounding("ceil", Math.ceil)],
]);

export const FUNCTION_NAMES: readonly string[] = [...FUNCTIONS.keys()];

/** Two values are equal when they differ by no more than this (mm, degrees or a plain number) ... */
const COMPARE_ABSOLUTE = 1e-9;
/** ... or by this share of the larger one. Stored values are kept to 12 digits (tidy), so sums of them may differ in the 12th. */
const COMPARE_RELATIVE = 1e-11;

function compareNumbers(op: ComparisonOperator, x: number, y: number): boolean {
  const equal = Math.abs(x - y) <= Math.max(COMPARE_ABSOLUTE, COMPARE_RELATIVE * Math.max(Math.abs(x), Math.abs(y)));
  switch (op) {
    case "=":
      return equal;
    case "<>":
      return !equal;
    case "<":
      return !equal && x < y;
    case "<=":
      return equal || x < y;
    case ">":
      return !equal && x > y;
    case ">=":
      return equal || x > y;
  }
}

/** A number, length or angle; a truth value is refused. */
function evalNode(node: ExprNode, ctx: Ctx): Val {
  const v = evalAny(node, ctx);
  return v.truth ? fail("truthNotNumber", node.start, node.end, { part: quoted(node, ctx) }) : v;
}

/** A condition; a number is refused. */
function evalTruth(node: ExprNode, ctx: Ctx): boolean {
  const v = evalAny(node, ctx);
  return v.truth ? v.n === 1 : fail("conditionNeeded", node.start, node.end, { part: quoted(node, ctx) });
}

/** Calculates a part whose value may be one that is not used: then its calculation errors do not count. */
function evalWhen<T>(used: boolean, ctx: Ctx, calculate: () => T): T {
  if (used) return calculate();
  ctx.quiet++;
  const result = calculate();
  ctx.quiet--;
  return result;
}

const truthVal = (value: boolean): Val => ({ n: value ? 1 : 0, l: 0, a: 0, bare: false, truth: true });

function evalAny(node: ExprNode, ctx: Ctx): Val {
  const v = evalNodeValue(node, ctx);
  // An "if" keeps the parts of its two values.
  return v.bare && node.type !== "if" ? { ...v, spans: [node] } : v;
}

function evalIf(node: IfNode, ctx: Ctx): Val {
  const chosen = evalTruth(node.condition, ctx);
  const x = evalWhen(chosen, ctx, () => evalNode(node.then, ctx));
  const y = evalWhen(!chosen, ctx, () => evalNode(node.otherwise, ctx));
  const pair = align(x, y, ctx);
  if (!pair) return fail("branchKinds", node.otherwise.start, node.otherwise.end, { left: dimensionOf(x), right: dimensionOf(y) });
  const [p, q] = pair;
  const bare = p.bare && q.bare;
  return { n: chosen ? p.n : q.n, l: p.l, a: p.a, bare, ...(bare ? { spans: [...(p.spans ?? []), ...(q.spans ?? [])] } : {}) };
}

/** A name nothing has. A word of the formula language, or one typed for it, is answered with how it is used. */
function unknownName(node: RefNode): never {
  const word = FOREIGN_WORDS.get(node.key);
  if (word !== undefined) return fail("foreignWord", node.start, node.end, { typed: node.name, word });
  if (ELSE_WORDS.has(node.key)) return fail("elseWord", node.start, node.end, { typed: node.name });
  if (node.key === "if") return fail("ifNeedsParen", node.start, node.end);
  if (CONDITION_WORDS.includes(node.key)) return fail("wordNeedsValues", node.start, node.end, { name: node.key });
  return fail("unknownName", node.start, node.end, { name: node.name });
}

function evalNodeValue(node: ExprNode, ctx: Ctx): Val {
  switch (node.type) {
    case "number":
      return { n: node.n, ...VALUE_KIND_DIMS[node.kind], bare: node.bare };
    case "ref": {
      const found = ctx.resolve(node.key);
      if (found === undefined || !Number.isFinite(found.value)) return unknownName(node);
      return { n: found.value, ...VALUE_KIND_DIMS[found.kind], bare: false };
    }
    case "unary": {
      const v = evalNode(node.arg, ctx);
      return node.op === "-" ? { ...v, n: -v.n } : v;
    }
    case "call": {
      const spec = FUNCTIONS.get(node.key) as FnSpec;
      const args = node.args.map((arg) => evalNode(arg, ctx));
      return finite(spec.apply(args, node.args, ctx, node), node, ctx);
    }
    case "binary":
      return finite(evalBinary(node, ctx), node, ctx);
    case "if":
      return evalIf(node, ctx);
    case "not":
      return truthVal(!evalTruth(node.arg, ctx));
    case "logic": {
      const x = evalTruth(node.left, ctx);
      const open = node.op === "and" ? x : !x;
      const y = evalWhen(open, ctx, () => evalTruth(node.right, ctx));
      return truthVal(open ? y : x);
    }
    case "compare": {
      const x = evalNode(node.left, ctx);
      const y = evalNode(node.right, ctx);
      const pair = align(x, y, ctx);
      if (!pair) return fail("dimensionMismatch", node.opStart, node.opEnd, { left: dimensionOf(x), right: dimensionOf(y), op: node.op });
      return truthVal(compareNumbers(node.op, pair[0].n, pair[1].n));
    }
  }
}

function evalBinary(node: BinaryNode, ctx: Ctx): Val {
  const x = evalNode(node.left, ctx);
  const y = evalNode(node.right, ctx);
  const opAt: Span = { start: node.opStart, end: node.opStart + 1 };
  switch (node.op) {
    case "+":
    case "-": {
      const pair = align(x, y, ctx);
      if (!pair) return fail("dimensionMismatch", opAt.start, opAt.end, { left: dimensionOf(x), right: dimensionOf(y), op: node.op });
      const [p, q] = pair;
      return { n: node.op === "+" ? p.n + q.n : p.n - q.n, l: p.l, a: p.a, bare: p.bare && q.bare };
    }
    case "*": {
      checkDims(x.l + y.l, x.a + y.a, node);
      return { n: x.n * y.n, l: x.l + y.l, a: x.a + y.a, bare: x.bare && y.bare };
    }
    case "/": {
      checkDims(x.l - y.l, x.a - y.a, node);
      return { n: y.n === 0 ? valueFail(ctx, "divisionByZero", node.right.start, node.right.end) : x.n / y.n, l: x.l - y.l, a: x.a - y.a, bare: x.bare && y.bare };
    }
    case "^": {
      if (!isScalar(y)) return fail("exponentNotScalar", node.right.start, node.right.end, { found: dimensionOf(y) });
      const bare = x.bare && y.bare;
      if (isScalar(x)) {
        const n = x.n ** y.n;
        if (Number.isNaN(n)) return scalarVal(valueFail(ctx, "domain", node.start, node.end, { name: "^" }), bare);
        if (n === Infinity || n === -Infinity) return scalarVal(valueFail(ctx, x.n === 0 ? "divisionByZero" : "notFinite", node.start, node.end), bare);
        return scalarVal(n, bare);
      }
      if (!Number.isInteger(y.n)) return fail("exponentNotInteger", node.right.start, node.right.end);
      checkDims(x.l * y.n, x.a * y.n, node);
      return { n: x.n ** y.n, l: x.l * y.n, a: x.a * y.n, bare };
    }
  }
}

/** Evaluates an expression that parseExpression accepted. */
export function evaluateParsed(parsed: Extract<ParseResult, { ok: true }>, options: EvaluateOptions = {}): EvaluateResult {
  const ctx: Ctx = { unit: lengthUnitOf(options.settings), resolve: options.resolve ?? (() => undefined), pins: [], roundings: [], text: parsed.text, quiet: 0 };
  try {
    const root = parsed.ast;
    const expected = options.expected;
    let v = evalAny(root, ctx);
    if (v.truth) return fail("truthResult", root.start, root.end, { expected: expected ?? "lengthAngleOrScalar" });
    // A bare result is read in the unit of the field.
    if (v.bare && expected !== undefined && expected !== "scalar") v = coerceBare(v, VALUE_KIND_DIMS[expected], ctx);
    const kind: ValueKind | null = isScalar(v) ? "scalar" : isLength(v) ? "length" : isAngle(v) ? "angle" : null;
    if (kind === null || (expected !== undefined && kind !== expected)) {
      return fail("resultKind", root.start, root.end, { expected: expected ?? "lengthAngleOrScalar", found: dimensionOf(v) });
    }
    const value = options.count ? countOf(v.n, options.count, root, options) : tidy(v.n);
    if (kind === "length" && Math.abs(value) > MAX_MODEL_EXTENT_MM) return tooLarge(root, ctx.unit, options);
    if (kind === "angle" && Math.abs(value) > MAX_ANGLE_DEG) return tooLarge(root, ctx.unit, options);
    const sign = options.sign ?? "any";
    if (sign === "positive" && !(value > 0)) return fail("notPositive", root.start, root.end);
    if (sign === "nonZero" && value === 0) return fail("zero", root.start, root.end);
    return { ok: true, value, kind, references: parsed.references, pins: ctx.pins.map(({ start, end }) => ({ start, end })), roundings: ctx.roundings };
  } catch (e) {
    if (e instanceof Failure) return { ok: false, error: e.error };
    throw e;
  }
}

/** The whole number a count field gets. Float noise is dropped (6 * 0.5 + 1e-13 is 3), anything else that is not whole is refused. */
function countOf(n: number, range: CountRange, root: Span, options: EvaluateOptions): number {
  const value = tidy(n);
  const whole = Math.round(value);
  const shown = options.decimalComma ? String(value).replace(".", ",") : String(value);
  if (Math.abs(value - whole) > Math.max(COMPARE_ABSOLUTE, COMPARE_RELATIVE * Math.abs(value))) return fail("countNotWhole", root.start, root.end, { value: shown });
  if (whole < range.min) return fail("countTooSmall", root.start, root.end, { value: whole, min: range.min });
  if (whole > range.max) return fail("countTooLarge", root.start, root.end, { value: shown, max: range.max });
  return whole === 0 ? 0 : whole;
}

function tooLarge(root: Span, unit: LengthUnit, options: EvaluateOptions): never {
  return fail("tooLarge", root.start, root.end, { maxLength: formatLengthLimit(MAX_MODEL_EXTENT_MM, unit, options.decimalComma ?? false), maxAngle: `${MAX_ANGLE_DEG}°` });
}

const PLAIN_NUMBER = /^[+\-−]?(\d+([.,]\d*)?|[.,]\d+)([eE][+-]?\d+)?$/;

/**
 * The text with the unit written behind every part that was read in the document unit (EvaluateResult.pins): "d0 + 5" becomes "d0 + 5 mm"
 * in a millimetre document, "(2 * 3) * 1 mm" for a part that is no plain number. The result means the same in this document and keeps
 * it when the document unit is changed later. Text without pins comes back as it is.
 */
export function pinBareLengths(text: string, pins: readonly TextSpan[], unit: LengthUnit): string {
  return withInserts(text, pinInserts(text, pins, lengthUnitInfo(unit).label));
}

/** A part of the text and what goes around it. A part inside another one comes before it in a list. */
type Insert = TextSpan & { readonly before: string; readonly after: string };

function pinInserts(text: string, pins: readonly TextSpan[], label: string): Insert[] {
  const unique = [...new Map(pins.map((p) => [`${p.start}:${p.end}`, p] as const)).values()];
  return unique.map(({ start, end }) => (PLAIN_NUMBER.test(text.slice(start, end)) ? { start, end, before: "", after: ` ${label}` } : { start, end, before: "(", after: `) * 1 ${label}` }));
}

function withInserts(text: string, inserts: readonly Insert[]): string {
  if (inserts.length === 0) return text;
  const at = new Map<number, string>();
  for (const { start, end, before, after } of inserts) {
    // Where two parts begin at the same place the outer one opens first, where they end at the same place the inner one closes first.
    if (before !== "") at.set(start, before + (at.get(start) ?? ""));
    if (after !== "") at.set(end, (at.get(end) ?? "") + after);
  }
  let out = "";
  let done = 0;
  for (const place of [...at.keys()].sort((a, b) => a - b)) {
    out += text.slice(done, place) + at.get(place)!;
    done = place;
  }
  return out + text.slice(done);
}

/**
 * The text written so that the document unit plays no part in it: the unit behind every number that has none (pinBareLengths), and every rounding of a length as one
 * of a plain number, "round(d0)" as "round(d0 / 1 mm) * 1 mm". For a formula that goes into a document with another unit, or one whose unit may change without it.
 * A text the user types is not rewritten: there a rounding is meant in the unit that is shown. The text can get too long or too deep to be read by this.
 */
export function withoutDocumentUnit(text: string, { pins, roundings }: Pick<Extract<EvaluateResult, { ok: true }>, "pins" | "roundings">, unit: LengthUnit): string {
  const { label } = lengthUnitInfo(unit);
  const whole = { start: text.length - text.trimStart().length, end: text.trimEnd().length };
  // A number without a unit holds no rounding of a length, so all of those are the inner ones.
  const inserts = pinInserts(text, pins, label);
  for (const { call, argument, loose } of roundings) {
    inserts.push({ ...argument, before: loose ? "(" : "", after: `${loose ? ")" : ""} / 1 ${label}` });
    const alone = call.start === whole.start && call.end === whole.end;
    inserts.push({ ...call, before: alone ? "" : "(", after: ` * 1 ${label}${alone ? "" : ")"}` });
  }
  return withInserts(text, inserts);
}

/** The text with the signs and words of conditions in their stored spelling ("≥" and "AND" become ">=" and "and"); other text as it is. */
export function canonicalExpression(text: string): string {
  const parsed = parseExpression(text);
  if (!parsed.ok) return text;
  let out = text;
  for (const { start, end, text: stored } of [...parsed.respellings].sort((a, b) => b.start - a.start)) out = out.slice(0, start) + stored + out.slice(end);
  // "≥" grows by one character: at the limit the typed text is kept, so what was accepted stays readable.
  return out.length > MAX_EXPRESSION_LENGTH ? text : out;
}

/** Parses and evaluates in one go; the usual entry point for a value field. */
export function evaluateExpression(text: string, options: EvaluateOptions = {}): EvaluateResult {
  const parsed = parseExpression(text);
  if (parsed.ok) return evaluateParsed(parsed, options);
  const { error } = parsed;
  // "und" where an operator belongs is the hint of refuseForeign, unless the document has a name like that: then a sign is missing.
  if ((error.code === "foreignWord" || error.code === "elseWord") && options.resolve?.(nameKey(String(error.args.typed))) !== undefined) {
    return { ok: false, error: makeExpressionError("unexpectedToken", error.position, error.length, { token: String(error.args.typed) }) };
  }
  return parsed;
}
