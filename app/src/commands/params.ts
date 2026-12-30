// Parameter types of the command interface. Every command takes one JSON object; each field is described by a Param that
// knows its JSON Schema (for list(), the later S-key search and MCP) and how to read a value that came from outside (the UI,
// a test, an AI client). Nothing here trusts its input: a wrong type, an unknown field or an unreadable quantity becomes a
// list of issues with the path of the field, never an exception.
//
// Quantities are accepted in two shapes, both JSON:
//   - an object { value, unit } with an explicit unit (mm, cm, m, in, ft for lengths; deg, rad for angles), or
//   - text as the user types it ("40", "4 cm", "1,5 in", "30°"); a length without a unit means the document unit.
// Both are read by document/expression-input.ts, so a command accepts exactly what an input field accepts, with the same limits: a plain
// number as before, or a formula over the parameters and dimensions of the document ("2 * d1", "Breite / 2 + 3 mm").
// Sketch coordinates (points, label positions) are plain numbers in mm, like everywhere in the model layer.
import { isPlainValueText, parseScalarInput, parseValueInput, type NameScope } from "../document/expression-input.ts";
import type { ParseOptions, QuantityErrorCode, QuantityKind } from "../document/quantity.ts";
import { withoutHalves } from "../document/text.ts";
import type { DocumentSettings, LengthUnit, Quantity, Scalar, Vec2 } from "../document/types.ts";
import { MAX_MODEL_EXTENT_MM } from "../document/model-limits.ts";
import { LENGTH_UNITS } from "../document/units.ts";
import type { PointInput } from "../model/editors.ts";

export type JsonValue = null | boolean | number | string | readonly JsonValue[] | { readonly [key: string]: JsonValue };
export type JsonSchema = { readonly [key: string]: JsonValue };

/** One thing wrong with the parameters. code is set where the UI can translate it (the quantity and name error codes). */
export interface ParamIssue {
  /** Dotted path of the field ("corner1.x", "refs.0"); "" for the parameter object itself. */
  path: string;
  message: string;
  code?: string;
}

/** What reading a value needs from the document. */
export interface ParseEnv {
  settings: Pick<DocumentSettings, "lengthUnit">;
  /** The names of the document a formula may use; read only when a text is a formula. Absent: formulas may not use names. */
  scope?: () => NameScope;
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; issues: ParamIssue[] };

export interface Param<T, Optional extends boolean = false> {
  readonly schema: JsonSchema;
  readonly optional: Optional;
  parse(input: unknown, env: ParseEnv, path: string): Parsed<T>;
}

// A Param is covariant in its value type, so a Shape can hold params of different value types as Param<unknown>.
type AnyParam = Param<unknown, boolean>;
export type Infer<P> = P extends Param<infer T, boolean> ? T : never;
export type Shape = Record<string, AnyParam>;
type RequiredKeys<S extends Shape> = { [K in keyof S]: S[K]["optional"] extends true ? never : K }[keyof S];
type OptionalKeys<S extends Shape> = { [K in keyof S]: S[K]["optional"] extends true ? K : never }[keyof S];
type Flatten<T> = { [K in keyof T]: T[K] };
export type ObjectOf<S extends Shape> = Flatten<{ [K in RequiredKeys<S>]: Infer<S[K]> } & { [K in OptionalKeys<S>]?: Infer<S[K]> }>;

export interface ObjectParam<S extends Shape> extends Param<ObjectOf<S>> {
  readonly shape: S;
}

const ok = <T>(value: T): Parsed<T> => ({ ok: true, value });
const issue = (path: string, message: string, code?: string): Parsed<never> => ({ ok: false, issues: [{ path, message, ...(code !== undefined ? { code } : {}) }] });
const at = (path: string, key: string | number): string => (path === "" ? String(key) : `${path}.${key}`);
const label = (path: string): string => (path === "" ? "The parameters" : `"${path}"`);

function typeName(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "an array";
  return typeof value === "object" ? "an object" : `a ${typeof value}`;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;

function withDescription(schema: JsonSchema, description: string | undefined): JsonSchema {
  return description === undefined ? schema : { ...schema, description };
}

// ---------------------------------------------------------------------------------------------------- scalars

export function string(opts: { description?: string; minLength?: number; maxLength?: number } = {}): Param<string> {
  const min = opts.minLength ?? 0;
  return {
    schema: withDescription({ type: "string", ...(min > 0 ? { minLength: min } : {}), ...(opts.maxLength !== undefined ? { maxLength: opts.maxLength } : {}) }, opts.description),
    optional: false,
    parse(given, _env, path) {
      if (typeof given !== "string") return issue(path, `${label(path)} must be a string, not ${typeName(given)}.`);
      const input = withoutHalves(given);
      if (input.length < min) return issue(path, `${label(path)} must not be empty.`);
      if (opts.maxLength !== undefined && input.length > opts.maxLength) return issue(path, `${label(path)} must have at most ${opts.maxLength} characters.`);
      return ok(input);
    },
  };
}

export function number(opts: { description?: string; integer?: boolean; min?: number; max?: number } = {}): Param<number> {
  return {
    schema: withDescription(
      { type: opts.integer ? "integer" : "number", ...(opts.min !== undefined ? { minimum: opts.min } : {}), ...(opts.max !== undefined ? { maximum: opts.max } : {}) },
      opts.description,
    ),
    optional: false,
    parse(input, _env, path) {
      if (typeof input !== "number" || !Number.isFinite(input)) return issue(path, `${label(path)} must be a finite number, not ${typeName(input)}.`);
      if (opts.integer && !Number.isInteger(input)) return issue(path, `${label(path)} must be a whole number.`);
      if (opts.min !== undefined && input < opts.min) return issue(path, `${label(path)} must be at least ${opts.min}.`);
      if (opts.max !== undefined && input > opts.max) return issue(path, `${label(path)} must be at most ${opts.max}.`);
      return ok(input);
    },
  };
}

export function boolean(opts: { description?: string } = {}): Param<boolean> {
  return {
    schema: withDescription({ type: "boolean" }, opts.description),
    optional: false,
    parse: (input, _env, path) => (typeof input === "boolean" ? ok(input) : issue(path, `${label(path)} must be true or false, not ${typeName(input)}.`)),
  };
}

/** One of a fixed list of strings. */
export function oneOf<const V extends readonly string[]>(values: V, opts: { description?: string } = {}): Param<V[number]> {
  return {
    schema: withDescription({ type: "string", enum: [...values] }, opts.description),
    optional: false,
    parse(input, _env, path) {
      if (typeof input === "string" && values.includes(input)) return ok(input as V[number]);
      return issue(path, `${label(path)} must be one of ${values.map((v) => `"${v}"`).join(", ")}.`);
    },
  };
}

// ---------------------------------------------------------------------------------------------------- combinators

export function optional<T>(param: Param<T>): Param<T, true> {
  return { schema: param.schema, optional: true, parse: (input, env, path) => param.parse(input, env, path) };
}

export function nullable<T>(param: Param<T>, opts: { description?: string } = {}): Param<T | null> {
  return {
    schema: withDescription({ oneOf: [param.schema, { type: "null" }] }, opts.description),
    optional: false,
    parse: (input, env, path) => (input === null ? ok(null) : param.parse(input, env, path)),
  };
}

export function array<T>(item: Param<T>, opts: { description?: string; minItems?: number; maxItems?: number } = {}): Param<T[]> {
  const min = opts.minItems ?? 0;
  return {
    schema: withDescription(
      { type: "array", items: item.schema, ...(min > 0 ? { minItems: min } : {}), ...(opts.maxItems !== undefined ? { maxItems: opts.maxItems } : {}) },
      opts.description,
    ),
    optional: false,
    parse(input, env, path) {
      if (!Array.isArray(input)) return issue(path, `${label(path)} must be an array, not ${typeName(input)}.`);
      if (input.length < min) return issue(path, `${label(path)} needs at least ${min} entr${min === 1 ? "y" : "ies"}.`);
      if (opts.maxItems !== undefined && input.length > opts.maxItems) return issue(path, `${label(path)} takes at most ${opts.maxItems} entries.`);
      const out: T[] = [];
      const issues: ParamIssue[] = [];
      input.forEach((v: unknown, i) => {
        const r = item.parse(v, env, at(path, i));
        if (r.ok) out.push(r.value);
        else issues.push(...r.issues);
      });
      return issues.length ? { ok: false, issues } : ok(out);
    },
  };
}

/** An object with exactly these fields: unknown fields are refused (a typo must not be ignored silently). */
export function object<S extends Shape>(shape: S, opts: { description?: string } = {}): ObjectParam<S> {
  const keys = Object.keys(shape);
  const required = keys.filter((k) => !shape[k]!.optional);
  return {
    shape,
    schema: withDescription(
      {
        type: "object",
        properties: Object.fromEntries(keys.map((k) => [k, shape[k]!.schema])),
        required,
        additionalProperties: false,
      },
      opts.description,
    ),
    optional: false,
    parse(input, env, path) {
      if (!isPlainObject(input)) return issue(path, `${label(path)} must be an object, not ${typeName(input)}.`);
      const issues: ParamIssue[] = [];
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(input)) {
        if (!Object.hasOwn(shape, k)) issues.push({ path: at(path, k), message: `${label(path)} have no field "${k}". Known fields: ${keys.join(", ") || "none"}.` });
      }
      for (const k of keys) {
        const field = shape[k]!;
        const value = input[k];
        if (value === undefined) {
          if (!field.optional) issues.push({ path: at(path, k), message: `The field "${at(path, k)}" is missing.` });
          continue;
        }
        const r = field.parse(value, env, at(path, k));
        if (r.ok) out[k] = r.value;
        else issues.push(...r.issues);
      }
      return issues.length ? { ok: false, issues } : ok(out as ObjectOf<S>);
    },
  };
}

// ---------------------------------------------------------------------------------------------------- quantities

export type QuantityUnit = LengthUnit | "deg" | "rad";
const QUANTITY_UNITS: readonly QuantityUnit[] = [...LENGTH_UNITS.map((u) => u.id), "deg", "rad"];

/** A quantity as a command receives it: text read with the document unit, or a number with an explicit unit. */
export type QuantityInput = string | { value: number; unit: QuantityUnit };

const quantityInputSchema = (kind: QuantityKind | null): JsonSchema => {
  const units = kind === "length" ? LENGTH_UNITS.map((u) => u.id) : kind === "angle" ? ["deg", "rad"] : QUANTITY_UNITS;
  return {
    oneOf: [
      { type: "string", description: "As typed in an input field, e.g. \"40\", \"4 cm\", \"30°\". A length without a unit is in the document unit." },
      { type: "object", properties: { value: { type: "number" }, unit: { type: "string", enum: [...units] } }, required: ["value", "unit"], additionalProperties: false },
    ],
    ...(kind ? { "x-quantity": kind } : {}),
  };
};

function readQuantityInput(input: unknown, path: string): Parsed<QuantityInput> {
  if (typeof input === "string") return ok(input);
  if (isPlainObject(input)) {
    const extra = Object.keys(input).filter((k) => k !== "value" && k !== "unit");
    if (extra.length) return issue(at(path, extra[0]!), `A quantity has only the fields "value" and "unit", not "${extra[0]}".`);
    const { value, unit } = input;
    if (typeof value !== "number" || !Number.isFinite(value)) return issue(at(path, "value"), `${label(at(path, "value"))} must be a finite number.`);
    if (typeof unit !== "string" || !(QUANTITY_UNITS as readonly string[]).includes(unit)) {
      return issue(at(path, "unit"), `${label(at(path, "unit"))} must be one of ${QUANTITY_UNITS.join(", ")}.`, "unknownUnit");
    }
    return ok({ value, unit: unit as QuantityUnit });
  }
  return issue(path, `${label(path)} must be a quantity: text such as "40 mm" or an object { value, unit }, not ${typeName(input)}.`);
}

const QUANTITY_MESSAGES: Record<QuantityErrorCode, string> = {
  empty: "is empty",
  notANumber: "does not start with a readable number",
  unknownUnit: "has an unknown unit",
  wrongUnit: "has a unit of the wrong kind",
  notPositive: "must be greater than zero",
  zero: "must not be zero",
  angleTooLarge: "is above the largest angle this value may have",
  tooLarge: `is beyond the accepted range (${MAX_MODEL_EXTENT_MM / 1000} m, ten turns)`,
  expression: "is not a valid formula",
};

/** The text document/quantity.ts reads for an input: the text itself, or "<value> <unit>" for the object form. */
export function quantityText(input: QuantityInput): string {
  return typeof input === "string" ? input : `${input.value} ${input.unit}`;
}

/** Reads a quantity input as a stored quantity (mm or deg) of the given kind; a length without a unit is in the document unit. */
export function resolveQuantity(input: QuantityInput, kind: QuantityKind, env: ParseEnv, path: string, sign: ParseOptions["sign"] = "any"): Parsed<Quantity> {
  const text = quantityText(input);
  const scope = env.scope && !isPlainValueText(text) ? env.scope() : undefined;
  const r = parseValueInput(text, { kind, sign, settings: env.settings, ...(scope ? { scope } : {}) });
  if (r.ok) return ok(r.value);
  const unit = r.unit !== undefined ? ` ("${r.unit}")` : "";
  const why = r.expression ? ` (${r.expression.code} at ${r.expression.position})` : "";
  return issue(path, `${label(path)} ${QUANTITY_MESSAGES[r.error]}${unit}${why}: "${text}" is not a valid ${kind}.`, r.error);
}

/** A length or an angle, resolved to the stored form (mm or deg). */
export function quantity(kind: QuantityKind, opts: { description?: string; sign?: ParseOptions["sign"] } = {}): Param<Quantity> {
  return {
    schema: withDescription(quantityInputSchema(kind), opts.description),
    optional: false,
    parse(input, env, path) {
      const raw = readQuantityInput(input, path);
      return raw.ok ? resolveQuantity(raw.value, kind, env, path, opts.sign ?? "any") : raw;
    },
  };
}

/**
 * A count: a whole number, or a formula as text ("if(Width >= 200 mm; 2; 1)") whose result is one. The formula is kept, so the count follows the
 * names it uses. formulaMin: the smallest count a formula may give, where it is another than a fixed number's.
 */
export function count(opts: { description?: string; min: number; max: number; formulaMin?: number }): Param<Scalar> {
  const fixed = number({ integer: true, min: opts.min, max: opts.max });
  return {
    schema: withDescription({ oneOf: [fixed.schema, { type: "string", description: "A formula that gives a plain whole number." }] }, opts.description),
    optional: false,
    parse(input, env, path) {
      if (typeof input !== "string") {
        const n = fixed.parse(input, env, path);
        return n.ok ? ok({ value: n.value }) : n;
      }
      const r = parseScalarInput(input, { settings: env.settings, count: { min: opts.formulaMin ?? opts.min, max: opts.max }, ...(env.scope ? { scope: env.scope() } : {}) });
      if (!r.ok) return issue(path, `${label(path)} ${QUANTITY_MESSAGES[r.error]}${r.expression ? ` (${r.expression.code} at ${r.expression.position})` : ""}: "${input}" is not a valid count.`, r.expression?.code ?? r.error);
      return r.value.expression === undefined ? fixed.parse(r.value.value, env, path).ok ? ok(r.value) : issue(path, `${label(path)} must be at least ${opts.min}.`) : ok(r.value);
    },
  };
}

/** A quantity whose kind is decided by the command (a dimension: angle or length by its kind); resolve it with resolveQuantity. */
export function quantityInput(opts: { description?: string } = {}): Param<QuantityInput> {
  return { schema: withDescription(quantityInputSchema(null), opts.description), optional: false, parse: (input, _env, path) => readQuantityInput(input, path) };
}

// ---------------------------------------------------------------------------------------------------- sketch values

const coordinate = number({ description: "Sketch coordinate in mm." });

export function vec2(opts: { description?: string } = {}): Param<Vec2> {
  return object({ x: coordinate, y: coordinate }, opts);
}

/** A point of a sketch tool: a new free point, an existing point (or "@origin"), or a new point on a line or circle. */
export function point(opts: { description?: string } = {}): Param<PointInput> {
  const free = object({ x: coordinate, y: coordinate });
  const snap = object({ snap: string({ minLength: 1, description: "An existing point id, or \"@origin\"." }) });
  const onCurve = object({
    x: coordinate,
    y: coordinate,
    onCurve: string({ minLength: 1, description: "The line or circle the new point lies on." }),
    alsoOnCurve: optional(string({ minLength: 1, description: "A second line or circle the new point lies on (the crossing of the two, e.g. the sharp corner of a rounded corner)." })),
  });
  return {
    schema: withDescription({ oneOf: [free.schema, snap.schema, onCurve.schema] }, opts.description),
    optional: false,
    parse(input, env, path) {
      if (!isPlainObject(input)) return issue(path, `${label(path)} must be a point: { x, y }, { snap } or { x, y, onCurve }, not ${typeName(input)}.`);
      if ("snap" in input) return snap.parse(input, env, path);
      if ("onCurve" in input) return onCurve.parse(input, env, path);
      return free.parse(input, env, path);
    },
  };
}
