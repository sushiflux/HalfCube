// The values of the model that formulas can use or that have a formula, listed and set from outside the step that owns them: the driving
// dimensions of the sketches (d0, d1 ...), the formula fields of the steps ("Abstand" of an extrusion) and the formula quantities of the
// patterns. The parameter dialog shows them as "model parameters". Which values exist is decided by expression-bindings.ts (the graph of
// the document); this file only finds each one in the timeline, reads it and writes it back. A sketch that is open is not handled here:
// the sketch editor owns its values while it is open, so the caller leaves those rows alone.
import {
  documentGraph,
  documentScope,
  dimensionSlotId,
  fieldSlotId,
  patternSlotId,
  PATTERN_FIELDS,
  patternFieldName,
  settleExpressions,
  sketchCountFieldName,
  sketchCountSlotId,
  type BindingWhere,
} from "./expression-bindings.ts";
import { parseScalarInput, parseValueInput } from "./expression-input.ts";
import { fieldSign } from "./kinds/derive.ts";
import { kindRules } from "./kinds/index.ts";
import { POLYGON_SIDES, SKETCH_PATTERN_COUNT, sketchCounts, withCountExpression, type SketchCountField } from "./sketch-counts.ts";
import { makeExpressionError, type CountRange } from "./expressions.ts";
import type { ParameterResult } from "./parameters.ts";
import { parameterName } from "./parameter-names.ts";
import { documentRefusal } from "./value-refusal.ts";
import type { DocumentStore } from "./store.ts";
import { isDimension, isPositiveDimension, type HalfCubeDocument, type Quantity, type Scalar, type SketchFeature } from "./types.ts";
import { lengthUnitInfo, lengthUnitOf } from "./units.ts";

/** What a value holds: a length (mm), an angle (deg) or a plain number (a field without a unit). */
export type ModelValueKind = "length" | "angle" | "scalar";

/** Where a value sits in the timeline, enough to write it back. */
export type ModelValueTarget =
  | { readonly t: "dimension"; readonly feature: string; readonly id: string }
  /** path: the keys from the step down to the quantity (["distance"], ["sketch", "patterns", "0", "spacing1"]). */
  | { readonly t: "path"; readonly feature: string; readonly path: readonly string[] }
  /** A count of a sketch (sketch-counts.ts): of a pattern or of a polygon (owner: its id, or that of the polygon's constraint). */
  | { readonly t: "count"; readonly feature: string; readonly owner: string; readonly field: SketchCountField };

export interface ModelValue {
  /** The id of the value in the graph of expression-bindings.ts; also the id of the row. */
  readonly slot: string;
  readonly target: ModelValueTarget;
  readonly where: BindingWhere;
  /** The id and the name of the step it belongs to. */
  readonly feature: string;
  readonly featureName: string;
  readonly kind: ModelValueKind;
  /** Stored value: mm, degrees or a plain number. */
  readonly value: number;
  /** The formula text (or the plain text a formula field keeps); absent for a dimension with a fixed value. */
  readonly expression?: string;
  /** What a typed value must be besides a number: the same rules the graph uses for formula results. */
  readonly sign?: "positive" | "nonZero";
  readonly range?: { readonly min: number; readonly max: number };
  /** The value is a count: a whole number in this range. */
  readonly count?: CountRange;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The node at a path of keys and indexes, or undefined. */
function nodeAt(node: unknown, path: readonly string[]): unknown {
  let at: unknown = node;
  for (const key of path) {
    if (Array.isArray(at)) at = at[Number(key)];
    else if (isRecord(at)) at = at[key];
    else return undefined;
  }
  return at;
}

/** The same node with the value at the path replaced by what change makes of it; nothing else is touched. */
function replaceAt(node: unknown, path: readonly string[], change: (old: unknown) => unknown): unknown {
  const [head, ...rest] = path;
  if (head === undefined) return change(node);
  if (Array.isArray(node)) return node.map((child, i) => (String(i) === head ? replaceAt(child, rest, change) : child));
  const record = node as Record<string, unknown>;
  return { ...record, [head]: replaceAt(record[head], rest, change) };
}

const kindOfQuantity = (q: { unit?: string }): ModelValueKind => (q.unit === "mm" ? "length" : q.unit === "deg" ? "angle" : "scalar");

const PATTERN_SIGN: Record<(typeof PATTERN_FIELDS)[number], Pick<ModelValue, "sign" | "range">> = {
  spacing1: { sign: "positive" },
  spacing2: { sign: "positive" },
  direction1: {},
  direction2: {},
  angle: { sign: "positive", range: { min: 0, max: 360 } },
};

/**
 * Every model value of the document in timeline order: for each sketch its driving dimensions, then the formula quantities of its
 * patterns; for every other step its formula fields. Values that formulas do not use and that have no formula of their own (a fixed
 * extrusion distance, a pattern without formulas) are not in the graph and so not listed.
 */
export function modelValues(doc: HalfCubeDocument): ModelValue[] {
  const ids = new Set(documentGraph(doc).nodes.keys());
  const out: ModelValue[] = [];
  for (const f of doc.timeline) {
    if (f.type === "sketch") {
      const sketch: SketchFeature = f;
      for (const c of sketch.sketch.constraints) {
        if (!isDimension(c) || !c.driving) continue;
        const slot = dimensionSlotId(sketch.id, c.id);
        if (!ids.has(slot)) continue;
        const named = c.number !== undefined;
        const positive = isPositiveDimension(c.kind);
        out.push({
          slot,
          target: { t: "dimension", feature: sketch.id, id: c.id },
          where: { kind: "dimension", name: named ? parameterName(c.number as number) : c.id, sketch: sketch.name },
          feature: sketch.id,
          featureName: sketch.name,
          kind: c.kind === "angle" ? "angle" : "length",
          value: c.value.value,
          ...(c.value.expression !== undefined ? { expression: c.value.expression } : {}),
          ...(positive ? { sign: "positive" as const } : {}),
          ...(c.kind === "angle" && c.reverse !== undefined ? { range: { min: 0, max: 180 } } : {}),
        });
      }
      (sketch.sketch.patterns ?? []).forEach((pattern, index) => {
        for (const field of PATTERN_FIELDS) {
          const slot = patternSlotId(sketch.id, pattern.id, field);
          const q = pattern[field];
          if (!ids.has(slot) || !q) continue;
          out.push({
            slot,
            target: { t: "path", feature: sketch.id, path: ["sketch", "patterns", String(index), field] },
            where: { kind: "field", feature: sketch.name, field: patternFieldName(field) },
            feature: sketch.id,
            featureName: sketch.name,
            kind: kindOfQuantity(q),
            value: q.value,
            ...(q.expression !== undefined ? { expression: q.expression } : {}),
            ...PATTERN_SIGN[field],
          });
        }
      });
      for (const { owner, field, value, expression } of sketchCounts(sketch.sketch)) {
        if (expression === undefined) continue;
        out.push({
          slot: sketchCountSlotId(sketch.id, owner, field),
          target: { t: "count", feature: sketch.id, owner, field },
          where: { kind: "field", feature: sketch.name, field: sketchCountFieldName(field) },
          feature: sketch.id,
          featureName: sketch.name,
          kind: "scalar",
          value,
          expression,
          count: field === "sides" ? POLYGON_SIDES : SKETCH_PATTERN_COUNT,
        });
      }
      continue;
    }
    const prefix = fieldSlotId(f.id, []);
    for (const slot of ids) {
      if (!slot.startsWith(prefix)) continue;
      const path = slot.slice(prefix.length).split("/");
      const q = nodeAt(f, path) as Partial<Quantity & Scalar> | undefined;
      if (!isRecord(q) || typeof q["value"] !== "number") continue;
      const sign = fieldSign(f.type, path);
      const count = kindRules(f.type)?.counts?.[path.join(".")];
      out.push({
        slot,
        target: { t: "path", feature: f.id, path },
        where: { kind: "field", feature: f.name ?? f.id, field: path[path.length - 1] ?? "" },
        feature: f.id,
        featureName: f.name ?? f.id,
        kind: kindOfQuantity(q),
        value: q["value"],
        ...(typeof q["expression"] === "string" ? { expression: q["expression"] } : {}),
        ...(count ? { count } : sign ? { sign } : {}),
      });
    }
  }
  return out;
}

export type ModelValueResult =
  | { ok: true; value: ModelValue }
  | Extract<ParameterResult, { field: "value" }>
  | { ok: false; field: "id"; error: "notFound"; id: string };

/** A bare number as typed (the same shape parameters.ts reads). */
const BARE_NUMBER = /^[+-]?(\d+([.,]\d*)?|[.,]\d+)([eE][+-]?\d+)?$/;

/**
 * The text a formula field keeps for a plain number: a length typed without a unit meant the document unit at that moment, so the unit is
 * written into the text and the text keeps its meaning when the document unit changes later (as for a parameter).
 */
function plainExpression(text: string, kind: ModelValueKind, doc: HalfCubeDocument): string {
  const trimmed = text.trim();
  return kind === "length" && BARE_NUMBER.test(trimmed) ? `${trimmed} ${lengthUnitInfo(lengthUnitOf(doc.settings)).label}` : trimmed;
}

/**
 * Sets a model value from typed text (a number or a formula over the parameters and dimensions). Everything that follows it is calculated
 * again in the same commit, so the change is one undo step. Nothing changes when the text cannot be read, when a formula that uses the
 * value would break, or when the value is no longer there. A dimension keeps no formula text for a plain number; a formula field keeps its
 * text, so it stays a value the parameter dialog lists.
 */
export function setModelValue(store: DocumentStore, slot: string, text: string): ModelValueResult {
  const doc = store.getSnapshot();
  const current = modelValues(doc).find((v) => v.slot === slot);
  if (!current) return { ok: false, field: "id", error: "notFound", id: slot };
  const options = {
    settings: doc.settings,
    scope: documentScope(doc, slot),
    sign: current.sign ?? ("any" as const),
  };
  let stored: Quantity | Scalar;
  if (current.kind === "scalar") {
    const r = parseScalarInput(text, { ...options, ...(current.count ? { count: current.count } : {}) });
    if (!r.ok) return { ok: false, field: "value", error: r.error, text, ...(r.unit !== undefined ? { unit: r.unit } : {}), ...(r.expression !== undefined ? { expression: r.expression } : {}) };
    stored = r.value;
  } else {
    const r = parseValueInput(text, { ...options, kind: current.kind });
    if (!r.ok) return { ok: false, field: "value", error: r.error, text, ...(r.unit !== undefined ? { unit: r.unit } : {}), ...(r.expression !== undefined ? { expression: r.expression } : {}) };
    stored = r.value;
  }
  if (current.range && (stored.value < current.range.min || stored.value > current.range.max)) {
    return { ok: false, field: "value", error: "expression", text, expression: makeExpressionError("outOfRange", 0, text.length, { min: current.range.min, max: current.range.max }) };
  }
  const expression = stored.expression ?? (current.target.t !== "dimension" ? plainExpression(text, current.kind, doc) : undefined);
  // The same value and the same text is no change: nothing is committed and no undo step is made.
  if (stored.value === current.value && expression === current.expression) return { ok: true, value: current };
  const change = (old: unknown): unknown => {
    const { expression: _gone, ...rest } = old as Quantity;
    return { ...rest, value: stored.value, ...(expression !== undefined ? { expression } : {}) };
  };
  const target = current.target;
  const next: HalfCubeDocument = {
    ...doc,
    timeline: doc.timeline.map((f) => {
      if (f.id !== target.feature) return f;
      if (target.t === "dimension" && f.type === "sketch") {
        return { ...f, sketch: { ...f.sketch, constraints: f.sketch.constraints.map((c) => (c.id === target.id && isDimension(c) ? { ...c, value: change(c.value) as Quantity } : c)) } };
      }
      // The text only: calculating it finds the new count and rebuilds the sketch.
      if (target.t === "count" && f.type === "sketch") return { ...f, sketch: withCountExpression(f.sketch, target.owner, target.field, expression ?? text.trim()) };
      return target.t === "path" ? (replaceAt(f, target.path, change) as typeof f) : f;
    }),
  };
  // The step whose value was written is compared with the document before (doc): its bodies follow the new value, as for a parameter.
  const settled = settleExpressions(next, (kind) => store.newId(kind), doc);
  if (!settled.ok) return { ok: false, field: "value", error: "refused", text, refusal: { kind: "invalid", problems: settled.problems } };
  // The value must also leave a valid document (a pattern count of 1, a count that leaves no copy): refused here with a reason.
  const refusal = documentRefusal(doc, settled.doc);
  if (refusal) return { ok: false, field: "value", error: "refused", text, refusal };
  store.commit(settled.doc);
  return { ok: true, value: modelValues(settled.doc).find((v) => v.slot === slot) ?? current };
}
