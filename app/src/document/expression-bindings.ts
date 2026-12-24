// Formulas in the document: which values have one, what they use, and keeping the values they give up to date. A value is a
// Quantity (a sketch dimension, the length of a step) or a parameter; it has a formula when its text is more than a plain number
// ("10 mm" is no formula: such a value has no `expression` and is never calculated). The values a formula may name are the
// parameters ("Breite") and the driving dimensions (d0, d1 ...).
//
// settleExpressions is the one rule everything else rests on: given a document it calculates every formula in the order of their
// dependencies and writes the results into `value`, in the same document, so a change of a parameter or a named dimension and the
// values that follow it are one document and therefore one undo step. It refuses (ok: false) when a formula cannot be calculated or
// a result is not allowed for what it is (a length of 0 for an extrusion, a negative diameter, an angle between two lines above 180
// degrees): the caller then makes no change and says why. The store runs it on every commit; the editors run it first so they can
// refuse before they solve or ask the engine.
//
// What is NOT done here: a sketch that is not open is not solved again when its dimensions follow a parameter. Its stored point
// positions are only the start of the engine's own solve at the next rebuild, and the sketch is solved when it is opened again.
//
// Formula text is stored with the document unit written in (expression-input.ts), so calculating never depends on the unit now.
import {
  buildExpressionGraph,
  dependentsOf,
  evaluateGraph,
  type ExpressionGraph,
  type GraphNodeInput,
} from "./expression-graph.ts";
import { isPlainValueText, type NameScope } from "./expression-input.ts";
import { evaluateExpression, nameKey, parseExpression, withoutDocumentUnit, type CountRange, type ExpressionError, type ValueKind } from "./expressions.ts";
import { fieldSign } from "./kinds/derive.ts";
import { kindRules } from "./kinds/index.ts";
import { documentIdSource } from "./kinds/reconcile.ts";
import { POLYGON_SIDES, rebuildSketchCounts, SKETCH_PATTERN_COUNT, sketchCounts, withCountExpression, type SketchCount, type SketchCountField, type SketchIdSource } from "./sketch-counts.ts";
import { parameterKind, parameterName } from "./parameter-names.ts";
import { withCarriedRegions } from "./region-carry.ts";
import { lengthUnitInfo, lengthUnitOf } from "./units.ts";
import type { DocumentValueProblem } from "./value-refusal.ts";
import { isDimension, isPositiveDimension, type HalfCubeDocument, type Parameter, type Quantity } from "./types.ts";

// ---------------------------------------------------------------------------------------------------------------------
// The values of the document

/** Where a value sits, in the words of what the user sees (the names, not the ids). */
export type BindingWhere =
  | { readonly kind: "parameter"; readonly name: string }
  /** name: the automatic name (d3); sketch: the name of the sketch step. */
  | { readonly kind: "dimension"; readonly name: string; readonly sketch: string }
  /** feature: the name of the step; field: the name of the field in the step ("distance"). */
  | { readonly kind: "field"; readonly feature: string; readonly field: string };

type Target =
  | { readonly t: "parameter"; readonly id: string }
  | { readonly t: "dimension"; readonly feature: string; readonly id: string }
  | { readonly t: "field"; readonly feature: string; readonly path: readonly string[] }
  /** A count of a sketch (sketch-counts.ts): a new value rebuilds the sketch. owner: the id of the pattern or of the polygon constraint. */
  | { readonly t: "count"; readonly feature: string; readonly owner: string; readonly field: SketchCountField };

interface Slot {
  readonly id: string;
  readonly target: Target;
  readonly where: BindingWhere;
  /** What formulas call it: the name of a parameter, d3 for a driving dimension; none for a field of a step. */
  readonly name?: string;
  readonly kind: ValueKind;
  readonly value: number;
  /** Present only for a real formula. */
  readonly expression?: string;
  readonly sign?: "positive" | "nonZero";
  readonly range?: { readonly min: number; readonly max: number };
  /** The value is a count: a whole number in this range. */
  readonly count?: CountRange;
  /** Where the formula text sits in the document, for messages about a file ("document.timeline[1].distance.expression"). */
  readonly path: string;
}

/** The id of a parameter's value in the graph. */
export const parameterSlotId = (id: string): string => `parameter:${id}`;
/** The id of a sketch dimension's value. */
export const dimensionSlotId = (feature: string, id: string): string => `dimension:${feature}/${id}`;
/** The id of a quantity field of a step (path: the keys from the step down to the quantity, e.g. ["distance"]). */
export const fieldSlotId = (feature: string, path: readonly string[]): string => `field:${feature}/${path.join("/")}`;
/** The id of a quantity of a pattern of a sketch (field: spacing1, spacing2, direction1, direction2 or angle); named by the pattern's id, which stays when patterns before it go. */
export const patternSlotId = (feature: string, pattern: string, field: PatternField): string => `pattern:${feature}/${pattern}/${field}`;

/** The id of a count of a sketch: of a pattern (its id) or of a polygon (the id of its constraint). */
export const sketchCountSlotId = (feature: string, owner: string, field: SketchCountField): string => `count:${feature}/${owner}/${field}`;
/** The name of a count of a sketch in BindingWhere (field). */
export const sketchCountFieldName = (field: SketchCountField): SketchCountFieldName => (field === "count1" ? "patternCount1" : field === "count2" ? "patternCount2" : "polygonSides");
export type SketchCountFieldName = "patternCount1" | "patternCount2" | "polygonSides";
export const SKETCH_COUNT_FIELD_NAMES: readonly SketchCountFieldName[] = ["patternCount1", "patternCount2", "polygonSides"];

/**
 * The quantities of a sketch pattern that can be formulas, with what each must be besides a number: the spacings are lengths above 0,
 * the angle of a circular pattern is above 0 and at most 360 degrees (the same rules as the shape's own checks, model/sketch-shapes/pattern.ts),
 * a direction is any angle. The counts are separate (sketch-counts.ts), because a new count rebuilds the pattern. Patterns have no name, so no formula can use them: only the
 * ones that have a formula are values of the graph.
 */
export const PATTERN_FIELDS = ["spacing1", "spacing2", "direction1", "direction2", "angle"] as const;
export type PatternField = (typeof PATTERN_FIELDS)[number];
/** The name of a pattern quantity in BindingWhere (field), prefixed so no field of another kind of step can be taken for it. */
export const patternFieldName = (field: PatternField): PatternFieldName => `pattern${field[0]!.toUpperCase()}${field.slice(1)}` as PatternFieldName;
export type PatternFieldName = "patternSpacing1" | "patternSpacing2" | "patternDirection1" | "patternDirection2" | "patternAngle";
const PATTERN_RULES: Readonly<Record<PatternField, Pick<Slot, "sign" | "range">>> = {
  spacing1: { sign: "positive" },
  spacing2: { sign: "positive" },
  direction1: {},
  direction2: {},
  angle: { sign: "positive", range: { min: 0, max: 360 } },
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const MAX_WALK_DEPTH = 6;

function walkFields(feature: Record<string, unknown>, index: number, out: Slot[]): void {
  const id = String(feature["id"]);
  const type = String(feature["type"]);
  const name = typeof feature["name"] === "string" ? feature["name"] : id;
  const visit = (node: unknown, path: string[], jsonPath: string): void => {
    if (path.length > MAX_WALK_DEPTH || (!isRecord(node) && !Array.isArray(node))) return;
    if (isRecord(node) && typeof node["expression"] === "string" && typeof node["value"] === "number") {
      const unit = node["unit"];
      const kind: ValueKind = unit === "mm" ? "length" : unit === "deg" ? "angle" : "scalar";
      const sign = fieldSign(type, path);
      const count = kindRules(type)?.counts?.[path.join(".")];
      out.push({
        id: fieldSlotId(id, path),
        target: { t: "field", feature: id, path },
        where: { kind: "field", feature: name, field: path[path.length - 1] ?? "" },
        kind,
        value: node["value"],
        expression: node["expression"],
        ...(count ? { count } : sign ? { sign } : {}),
        path: `${jsonPath}.expression`,
      });
      return;
    }
    for (const [key, child] of Array.isArray(node) ? node.entries() : Object.entries(node)) {
      visit(child, [...path, String(key)], Array.isArray(node) ? `${jsonPath}[${key}]` : `${jsonPath}.${key}`);
    }
  };
  for (const [key, child] of Object.entries(feature)) {
    if (key === "id" || key === "type" || key === "name") continue;
    visit(child, [key], `document.timeline[${index}].${key}`);
  }
}

/** Every value that can be used by a formula or has a formula: all parameters, all driving numbered dimensions, every formula field. */
function collectSlots(doc: HalfCubeDocument): Slot[] {
  const out: Slot[] = [];
  doc.parameters.forEach((p, i) => {
    const kind = parameterKind(p);
    // A parameter keeps the text it was typed with; a plain number there is a fixed value, the value is what counts.
    const expression = p.expression !== undefined && !isPlainValueText(p.expression) ? p.expression : undefined;
    out.push({
      id: parameterSlotId(p.id),
      target: { t: "parameter", id: p.id },
      where: { kind: "parameter", name: p.name },
      name: p.name,
      kind,
      value: p.value.value,
      ...(expression !== undefined ? { expression } : {}),
      path: `document.parameters[${i}].expression`,
    });
  });
  doc.timeline.forEach((f, index) => {
    if (f.type !== "sketch") {
      walkFields(f as unknown as Record<string, unknown>, index, out);
      return;
    }
    f.sketch.constraints.forEach((c, ci) => {
      if (!isDimension(c) || !c.driving) return;
      const named = c.number !== undefined;
      const sign = isPositiveDimension(c.kind) ? ("positive" as const) : undefined;
      out.push({
        id: dimensionSlotId(f.id, c.id),
        target: { t: "dimension", feature: f.id, id: c.id },
        where: { kind: "dimension", name: named ? parameterName(c.number as number) : c.id, sketch: f.name },
        ...(named ? { name: parameterName(c.number as number) } : {}),
        kind: c.kind === "angle" ? "angle" : "length",
        value: c.value.value,
        ...(c.value.expression !== undefined ? { expression: c.value.expression } : {}),
        ...(sign ? { sign } : {}),
        // Two lines and the angle between their rays: 0 to 180 degrees (an angle without reverse counts counter-clockwise, any value).
        ...(c.kind === "angle" && c.reverse !== undefined ? { range: { min: 0, max: 180 } } : {}),
        path: `document.timeline[${index}].sketch.constraints[${ci}].value.expression`,
      });
    });
    (f.sketch.patterns ?? []).forEach((pattern, pi) => {
      for (const field of PATTERN_FIELDS) {
        const q = pattern[field];
        if (q?.expression === undefined) continue;
        out.push({
          id: patternSlotId(f.id, pattern.id, field),
          // The path is by position: the writing (setAt) walks the arrays by index; the id above is what stays when patterns go.
          target: { t: "field", feature: f.id, path: ["sketch", "patterns", String(pi), field] },
          where: { kind: "field", feature: f.name, field: patternFieldName(field) },
          kind: q.unit === "deg" ? "angle" : "length",
          value: q.value,
          expression: q.expression,
          ...PATTERN_RULES[field],
          path: `document.timeline[${index}].sketch.patterns[${pi}].${field}.expression`,
        });
      }
    });
    for (const { owner, field, value, expression } of sketchCounts(f.sketch)) {
      if (expression === undefined) continue;
      out.push({
        id: sketchCountSlotId(f.id, owner, field),
        target: { t: "count", feature: f.id, owner, field },
        where: { kind: "field", feature: f.name, field: sketchCountFieldName(field) },
        kind: "scalar",
        value,
        expression,
        count: field === "sides" ? POLYGON_SIDES : SKETCH_PATTERN_COUNT,
        path: `document.timeline[${index}].sketch (${owner}) ${field}Expression`,
      });
    }
  });
  return out;
}

const inputOf = (s: Slot): GraphNodeInput => ({
  id: s.id,
  ...(s.name !== undefined ? { name: s.name } : {}),
  kind: s.kind,
  ...(s.expression !== undefined ? { expression: s.expression } : { value: s.value }),
  ...(s.sign ? { sign: s.sign } : {}),
  ...(s.range ? { range: s.range } : {}),
  ...(s.count ? { count: s.count } : {}),
});

// ---------------------------------------------------------------------------------------------------------------------
// Calculating

export interface BindingProblem {
  readonly id: string;
  readonly where: BindingWhere;
  /** The formula that failed, as stored. */
  readonly expression: string;
  readonly error: ExpressionError;
}

export interface BindingChange {
  readonly id: string;
  readonly where: BindingWhere;
  readonly before: number;
  readonly after: number;
}

export type Settled =
  | { readonly ok: true; readonly doc: HalfCubeDocument; readonly changes: readonly BindingChange[] }
  | { readonly ok: false; readonly problems: readonly BindingProblem[] };

/** Results this close to the stored value are the same value: the stored one stays, so a document is not rewritten for noise in the 12th digit. */
const same = (a: number, b: number): boolean => a === b || Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b), 1e-3);

const hasFormula = (slots: readonly Slot[]): boolean => slots.some((s) => s.expression !== undefined);

/**
 * Calculates every formula of the document and writes what changed into `value`. Returns the same document object when nothing
 * changes (also for a document without formulas, which is not even read through). ok: false names every formula that cannot be
 * calculated or whose result is not allowed; nothing is written then.
 *
 * A step whose number of bodies follows its values (a pattern with one body per copy) then has its bodies brought in line with the new values
 * (KindRules.reconcileBodies), in the same document. `newId` gives the ids of the new body records: pass the store's `newId` where there is a
 * store, so an id the store handed out to an open dialog is not used again; without it the ids come from the document's own counter, which
 * is raised in the result. The same source gives the ids of the copies and sides that a changed count of a sketch makes (sketch-counts.ts); a
 * count that is not possible there (a limit of the sketch, a dimension another formula uses would go) is a problem of its formula.
 *
 * `before`: the document the caller changed values of to make `doc` (values only, the records of bodies untouched), when the caller wrote a
 * value of a step itself (setModelValue): the steps whose values differ from `before` have their bodies reconciled too, also when no formula
 * changes anything. Without it only the steps whose values the formulas change are reconciled.
 */
export function settleExpressions(doc: HalfCubeDocument, newId?: SketchIdSource, before?: HalfCubeDocument): Settled {
  const slots = collectSlots(doc);
  if (!hasFormula(slots)) return { ok: true, doc: before ? reconcileChangedSteps(before, doc, newId) : doc, changes: [] };
  const graph = buildExpressionGraph(slots.map(inputOf));
  const results = evaluateGraph(graph, { settings: doc.settings });
  const problems: BindingProblem[] = [];
  const changes: BindingChange[] = [];
  const patches: PatchEntry[] = [];
  const counts = new Map<string, { slot: Slot; count: SketchCount }[]>();
  for (const slot of slots) {
    if (slot.expression === undefined) continue;
    const r = results.get(slot.id);
    if (!r) continue;
    if (!r.ok) {
      // A value that cannot be calculated because something it uses failed is the consequence, not the cause: only the causes are named.
      if (r.error.code !== "dependencyFailed") problems.push({ id: slot.id, where: slot.where, expression: slot.expression, error: r.error });
    } else if (!same(r.value, slot.value)) {
      changes.push({ id: slot.id, where: slot.where, before: slot.value, after: r.value });
      const { target } = slot;
      if (target.t === "count") counts.set(target.feature, [...(counts.get(target.feature) ?? []), { slot, count: { owner: target.owner, field: target.field, value: r.value, expression: slot.expression } }]);
      else patches.push({ target: slot.target, patch: { value: r.value } });
    }
  }
  if (problems.length > 0) return { ok: false, problems };
  let patched = patches.length === 0 ? doc : applyPatches(doc, patches);
  const own = newId ? null : documentIdSource(doc);
  const source: SketchIdSource = newId ?? own!.newId;
  for (const [feature, list] of counts) {
    const rebuilt = rebuildSketchCounts(patched, feature, list.map((c) => c.count), source);
    if (!rebuilt.ok) {
      const { slot } = list.find((c) => c.count.owner === rebuilt.owner && c.count.field === rebuilt.field) ?? list[0]!;
      return { ok: false, problems: [{ id: slot.id, where: slot.where, expression: slot.expression!, error: rebuilt.error }] };
    }
    const old = patched.timeline.find((f) => f.id === feature);
    patched = { ...patched, timeline: patched.timeline.map((f) => (f.id === feature && f.type === "sketch" ? { ...f, sketch: rebuilt.sketch } : f)) };
    // The steps that take a region of the sketch find it under its new name (a frame with one more compartment in it).
    if (old?.type === "sketch") patched = withCarriedRegions(patched, feature, old.sketch, rebuilt.sketch);
  }
  const settled = reconcileChangedSteps(before ?? doc, patched, source);
  return { ok: true, doc: own && own.next() > settled.nextId ? { ...settled, nextId: own.next() } : settled, changes };
}

/**
 * The steps whose values changed from `before` to `after` get their bodies reconciled by their kind (KindRules.reconcileBodies), each told the
 * step as it was in `before` (the records of its bodies belong to that step); the same object when none needs it.
 */
function reconcileChangedSteps(before: HalfCubeDocument, after: HalfCubeDocument, newId?: SketchIdSource): HalfCubeDocument {
  const old = new Map(before.timeline.map((f) => [f.id, f] as const));
  const changed = after.timeline.filter((f) => old.get(f.id) !== f && kindRules(f.type)?.reconcileBodies !== undefined);
  if (changed.length === 0) return after;
  const own = newId ? null : documentIdSource(after);
  const source = newId ?? own!.newId;
  let next = after;
  for (const f of changed) next = kindRules(f.type)!.reconcileBodies!(next, f, source, old.get(f.id));
  return own && own.next() > next.nextId ? { ...next, nextId: own.next() } : next;
}

/**
 * The problems of the formulas of a document, as text for the file check (paths of the document, English): a formula that does not
 * read, names something that does not exist, loops, or gives a value that is not allowed. A stored value that differs from its formula is
 * no problem (the formula counts, see settleExpressions).
 */
export function expressionProblems(doc: HalfCubeDocument): string[] {
  const slots = collectSlots(doc);
  const out: string[] = [];
  doc.timeline.forEach((f, index) => {
    if (f.type !== "sketch") return;
    f.sketch.constraints.forEach((c, ci) => {
      if (isDimension(c) && !c.driving && c.value.expression !== undefined) {
        out.push(`document.timeline[${index}].sketch.constraints[${ci}].value.expression: a reference dimension only measures; it cannot have a formula.`);
      }
    });
  });
  if (!hasFormula(slots)) return out;
  const graph = buildExpressionGraph(slots.map(inputOf));
  for (const p of graph.problems) {
    if (p.code === "duplicateName") out.push(`document: the name "${p.name}" is used by two values.`);
    else if (p.code === "duplicateId") out.push(`document: the value "${p.id}" appears twice.`);
  }
  const results = evaluateGraph(graph, { settings: doc.settings });
  const byId = new Map(slots.map((s) => [s.id, s] as const));
  for (const [id, r] of results) {
    const slot = byId.get(id);
    if (!slot || slot.expression === undefined || r.ok || r.error.code === "dependencyFailed") continue;
    const e = r.error;
    out.push(`${slot.path}: the formula "${slot.expression}" cannot be used (${e.code} at ${e.position}${e.code === "cycle" ? `: ${String(e.args["cycle"])}` : ""}).`);
  }
  return out;
}

/**
 * The document as it should be after opening: every formula calculated, the values that differ from their formula replaced. count is
 * how many values changed. A document whose formulas cannot be calculated comes back as it is (the file check names those first).
 */
export function recalculateOpened(doc: HalfCubeDocument): { doc: HalfCubeDocument; count: number } {
  const settled = settleExpressions(doc);
  return settled.ok ? { doc: settled.doc, count: settled.changes.length } : { doc, count: 0 };
}

// ---------------------------------------------------------------------------------------------------------------------
// Names for fields

/**
 * The names a field of the document may use, with their values now. editing: the value the field edits (its slot id), so a name that
 * would make it depend on itself is refused while typing (NameScope.closesLoop). Names of parameters and dimensions the document
 * does not have are unknown.
 */
export function documentScope(doc: HalfCubeDocument, editing?: string): NameScope {
  const slots = collectSlots(doc);
  const graph = buildExpressionGraph(slots.map(inputOf));
  const results = evaluateGraph(graph, { settings: doc.settings });
  const loop = new Set<string>();
  const edited = editing !== undefined ? slots.find((s) => s.id === editing) : undefined;
  if (editing !== undefined && graph.nodes.has(editing)) {
    loop.add(editing);
    for (const id of dependentsOf(graph, [editing])) loop.add(id);
  }
  return {
    resolve: (key) => {
      const id = graph.byName.get(key);
      const r = id === undefined ? undefined : results.get(id);
      return r?.ok ? { value: r.value, kind: r.kind } : undefined;
    },
    closesLoop: (key) => {
      const id = graph.byName.get(key);
      return id !== undefined && loop.has(id);
    },
    ...(edited ? { editedLabel: edited.name ?? (edited.where.kind === "field" ? edited.where.field : edited.where.name) } : {}),
  };
}

/**
 * The names for the fields of one sketch: asked with the dimension being edited (or none, for a value that is not in the sketch yet).
 * The answer is kept while the document and the dimension stay the same, so a field that reads its text on every keystroke does not
 * build the graph every time.
 */
export function sketchScopeProvider(getDoc: () => HalfCubeDocument, sketchId: string): (editing?: string) => NameScope {
  let last: { doc: HalfCubeDocument; editing: string | undefined; scope: NameScope } | null = null;
  return (editing) => {
    const doc = getDoc();
    if (last && last.doc === doc && last.editing === editing) return last.scope;
    const scope = documentScope(doc, editing !== undefined ? dimensionSlotId(sketchId, editing) : undefined);
    last = { doc, editing, scope };
    return scope;
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Who uses what

/**
 * Where a value that uses another one sits, as the interface needs it to show the place and to go there: the formula of another parameter, a driving
 * dimension of a sketch (the sketch step and the constraint), or a formula field of a step (the step; a quantity of a sketch pattern is a field of its
 * sketch step).
 */
export type UsePlace =
  | { readonly kind: "parameter"; readonly id: string }
  | { readonly kind: "dimension"; readonly sketch: string; readonly constraint: string }
  | { readonly kind: "field"; readonly step: string };

/** A value of the graph as the panel "Wird benutzt von" sees it. */
export interface ValueUse {
  /** The id of the value in the graph (parameterSlotId, dimensionSlotId ...). */
  readonly slot: string;
  readonly where: BindingWhere;
  readonly place: UsePlace;
  /** What formulas call it (the name of a parameter, d3 for a numbered driving dimension); none for a field of a step. */
  readonly name?: string;
  readonly kind: ValueKind;
  readonly value: number;
  /** The formula text; absent for a value that is a plain number. */
  readonly expression?: string;
}

/** Values that use a value through another value's formula: the uses of `via`, which itself uses the value (directly or through an earlier group). */
export interface UsageGroup {
  readonly via: ValueUse;
  readonly uses: readonly ValueUse[];
}

export interface ValueUsage {
  /** The values whose own formulas name the value: the set that keeps it from being removed. Dimensions first, then fields, then parameters. */
  readonly direct: readonly ValueUse[];
  /** The values that use it only through a value of `direct` (or of an earlier group); each value stands in one group only and never also in `direct`. */
  readonly indirect: readonly UsageGroup[];
}

/** The order a list of uses is shown in: the dimensions, then the fields of steps, then the formulas of other parameters; the order of the document within each. */
const USE_RANK: Readonly<Record<UsePlace["kind"], number>> = { dimension: 0, field: 1, parameter: 2 };

function placeOf(target: Target): UsePlace {
  if (target.t === "parameter") return { kind: "parameter", id: target.id };
  if (target.t === "dimension") return { kind: "dimension", sketch: target.feature, constraint: target.id };
  return { kind: "field", step: target.feature };
}

export interface UsageIndex {
  /** The value with this id as the panel shows it, or undefined (a plain field of a step has no value in the graph). */
  valueOf(slot: string): ValueUse | undefined;
  /** The values whose own formulas name this value: what keeps it from being removed. */
  direct(slot: string): readonly ValueUse[];
  /** The values this value's own formula names (what it uses). */
  references(slot: string): readonly ValueUse[];
  /** Everything that uses this value: directly, and through other values. */
  usage(slot: string): ValueUsage;
}

/** The graph of the document read for "who uses what"; built once per document, asked for any number of values. */
export function buildUsageIndex(doc: HalfCubeDocument): UsageIndex {
  const slots = collectSlots(doc);
  const graph = hasFormula(slots) ? buildExpressionGraph(slots.map(inputOf)) : null;
  const byId = new Map<string, ValueUse>(
    slots.map((s) => [
      s.id,
      {
        slot: s.id,
        where: s.where,
        place: placeOf(s.target),
        ...(s.name !== undefined ? { name: s.name } : {}),
        kind: s.kind,
        value: s.value,
        ...(s.expression !== undefined ? { expression: s.expression } : {}),
      },
    ]),
  );
  const pick = (ids: readonly string[] | undefined): ValueUse[] => (ids ?? []).flatMap((id) => byId.get(id) ?? []);
  // Array.prototype.sort is stable: the order of the document stays within a kind.
  const direct = (slot: string): ValueUse[] => pick(graph?.nodes.get(slot)?.dependents).sort((a, b) => USE_RANK[a.place.kind] - USE_RANK[b.place.kind]);
  return {
    valueOf: (slot) => byId.get(slot),
    direct,
    references: (slot) => pick(graph?.nodes.get(slot)?.dependencies),
    usage: (slot) => {
      const first = direct(slot);
      const shown = new Set<string>([slot, ...first.map((u) => u.slot)]);
      const groups: UsageGroup[] = [];
      // Breadth first from the direct uses: each value that has users of its own opens a group, the users not shown yet are its list.
      const queue = [...first];
      const visited = new Set<string>();
      for (let via = queue.shift(); via !== undefined; via = queue.shift()) {
        if (visited.has(via.slot)) continue;
        visited.add(via.slot);
        const uses = direct(via.slot).filter((u) => !shown.has(u.slot));
        if (uses.length === 0) continue;
        for (const u of uses) shown.add(u.slot);
        groups.push({ via, uses });
        queue.push(...uses);
      }
      return { direct: first, indirect: groups };
    },
  };
}

/**
 * Whether the given values may go away (a parameter is removed, a dimension is deleted or stops driving): null, or the refusal naming the
 * first one that formulas of other values still use. Values that go away together may use each other. The users are the `direct` uses of
 * buildUsageIndex, so the refusal and the panel "Wird benutzt von" of the parameter dialog always name the same values in the same order.
 */
export function removalRefusal(doc: HalfCubeDocument, slotIds: readonly string[]): BindingRefusal | null {
  const index = buildUsageIndex(doc);
  const going = new Set(slotIds);
  for (const id of slotIds) {
    const users = index.direct(id).filter((user) => !going.has(user.slot));
    const what = index.valueOf(id)?.where;
    if (users.length > 0 && what) return { kind: "inUse", what, users: users.map((u) => u.where) };
  }
  return null;
}

/** The ids of the values (driving dimensions, formula fields) that belong to the given steps, for removalRefusal when whole steps are deleted. */
export function slotsOfSteps(doc: HalfCubeDocument, stepIds: ReadonlySet<string>): string[] {
  return collectSlots(doc).flatMap((s) => (s.target.t !== "parameter" && stepIds.has(s.target.feature) ? [s.id] : []));
}

/**
 * For every step whose formulas use values of other steps: those steps. A formula that uses a parameter whose formula uses a value of a
 * step counts as using that value, so the chain through parameters is followed; the chain through another step is not (that step has
 * its own entry, and callers that need the whole chain follow it in timeline order). Steps without such a use have no entry.
 */
export function stepFormulaUses(doc: HalfCubeDocument): Map<string, Set<string>> {
  const slots = collectSlots(doc);
  const out = new Map<string, Set<string>>();
  if (!hasFormula(slots)) return out;
  const graph = buildExpressionGraph(slots.map(inputOf));
  const owner = new Map<string, string | null>(slots.map((s) => [s.id, s.target.t === "parameter" ? null : s.target.feature]));
  for (const slot of slots) {
    const user = slot.target.t === "parameter" ? null : slot.target.feature;
    if (user === null || slot.expression === undefined) continue;
    const seen = new Set<string>([slot.id]);
    const queue = [...(graph.nodes.get(slot.id)?.dependencies ?? [])];
    for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
      if (seen.has(id)) continue;
      seen.add(id);
      const step = owner.get(id);
      if (step === undefined) continue;
      if (step === null) queue.push(...(graph.nodes.get(id)?.dependencies ?? []));
      else if (step !== user) out.set(user, (out.get(user) ?? new Set<string>()).add(step));
    }
  }
  return out;
}

/** The ids of the driving dimensions a sketch edit removes: those in `before` that `after` no longer has. */
export function removedDimensionSlots(feature: string, before: readonly { id: string }[], after: readonly { id: string }[]): string[] {
  const kept = new Set(after.map((c) => c.id));
  return before.filter((c) => !kept.has(c.id)).map((c) => dimensionSlotId(feature, c.id));
}

export type BindingRefusal =
  /** A change would make formulas fail or give values that are not allowed. */
  | { readonly kind: "invalid"; readonly problems: readonly BindingProblem[] }
  /** A value that formulas use cannot be removed (or stop being a driving dimension). */
  | { readonly kind: "inUse"; readonly what: BindingWhere; readonly users: readonly BindingWhere[] }
  /**
   * The formulas can be calculated, but the document check refuses what they give (value-refusal.ts): problems the interface words itself,
   * and the check's own sentences (English) as details.
   */
  | { readonly kind: "document"; readonly problems: readonly DocumentValueProblem[]; readonly details: readonly string[] };

const whereText = (w: BindingWhere): string =>
  w.kind === "parameter" ? `parameter "${w.name}"` : w.kind === "dimension" ? `dimension ${w.name} of ${w.sketch}` : `${w.field} of ${w.feature}`;

/** The refusal as one English sentence for command answers and logs (the interface has its own translated texts). */
export function refusalMessage(r: BindingRefusal): string {
  if (r.kind === "inUse") return `${whereText(r.what)} is used by ${r.users.map(whereText).join(", ")}; change or remove those formulas first.`;
  if (r.kind === "document") return `The change would make the document invalid: ${r.details.join(" ")}`;
  const first = r.problems[0];
  const more = r.problems.length > 1 ? ` (and ${r.problems.length - 1} more)` : "";
  return first ? `The change would break the formula "${first.expression}" of ${whereText(first.where)}: ${first.error.code}${more}.` : "The change would break a formula.";
}

// ---------------------------------------------------------------------------------------------------------------------
// Renaming

/**
 * A formula with the names it uses called otherwise, all at once (so two names can change places). `to` gives the new name for nameKey(name), undefined for a
 * name that stays. A text that cannot be read stays as it is.
 */
export function renameInText(expression: string, to: (key: string) => string | undefined): string {
  const parsed = parseExpression(expression);
  if (!parsed.ok) return expression;
  let text = expression;
  for (const r of [...parsed.references].sort((a, b) => b.position - a.position)) {
    const name = to(r.key);
    if (name !== undefined) text = `${text.slice(0, r.position)}${name}${text.slice(r.position + r.length)}`;
  }
  return text;
}

/**
 * The document with the length unit written into every formula and parameter text whose value depends on the unit of the document, so the texts mean the same in a
 * document with another one. A number without a unit is stored with it already (expression-input.ts), but one written by hand or by an earlier version may not be;
 * the rounding of a length is stored as it was typed and always depends on it. The same document when nothing does.
 */
export function withUnitsWritten(doc: HalfCubeDocument): HalfCubeDocument {
  const unit = lengthUnitOf(doc.settings);
  const scope = documentScope(doc);
  const patches: PatchEntry[] = [];
  for (const slot of collectSlots(doc)) {
    if (slot.expression === undefined) continue;
    const r = evaluateExpression(slot.expression, { expected: slot.kind, settings: doc.settings, resolve: (key) => scope.resolve(key) });
    const text = r.ok ? withoutDocumentUnit(slot.expression, r, unit) : slot.expression;
    if (text !== slot.expression) patches.push({ target: slot.target, patch: { expression: text } });
  }
  const next = patches.length === 0 ? doc : applyPatches(doc, patches);
  // The text of a plain value is no formula, so it is none of the values above.
  const bare = (p: Parameter): boolean => p.value.unit === "mm" && p.expression !== undefined && /^\s*[+\-−]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:[eE][+-]?\d+)?\s*$/.test(p.expression);
  if (!next.parameters.some(bare)) return next;
  return { ...next, parameters: next.parameters.map((p) => (bare(p) ? { ...p, expression: `${p.expression!.trim()} ${lengthUnitInfo(unit).label}` } : p)) };
}

/**
 * The document with every formula that uses the name oldName changed to newName (same positions, so nothing else in the text
 * moves). One document, so the rename and the formulas are one undo step. Values do not change.
 */
export function renameInFormulas(doc: HalfCubeDocument, oldName: string, newName: string): HalfCubeDocument {
  const oldKey = nameKey(oldName);
  const patches: PatchEntry[] = [];
  for (const slot of collectSlots(doc)) {
    if (slot.expression === undefined) continue;
    const text = renameInText(slot.expression, (key) => (key === oldKey ? newName : undefined));
    if (text !== slot.expression) patches.push({ target: slot.target, patch: { expression: text } });
  }
  return patches.length === 0 ? doc : applyPatches(doc, patches);
}

// ---------------------------------------------------------------------------------------------------------------------
// Writing

interface PatchEntry {
  readonly target: Target;
  readonly patch: { readonly value?: number; readonly expression?: string };
}

function patchQuantity(q: Quantity, patch: PatchEntry["patch"]): Quantity {
  return { ...q, ...(patch.value !== undefined ? { value: patch.value } : {}), ...(patch.expression !== undefined ? { expression: patch.expression } : {}) };
}

function setAt(node: unknown, path: readonly string[], patch: PatchEntry["patch"]): unknown {
  const [head, ...rest] = path;
  if (head === undefined) {
    return patchQuantity(node as Quantity, patch);
  }
  if (Array.isArray(node)) return node.map((child, i) => (String(i) === head ? setAt(child, rest, patch) : child));
  const record = node as Record<string, unknown>;
  return { ...record, [head]: setAt(record[head], rest, patch) };
}

function applyPatches(doc: HalfCubeDocument, entries: readonly PatchEntry[]): HalfCubeDocument {
  const parameters = new Map<string, PatchEntry["patch"]>();
  const dimensions = new Map<string, Map<string, PatchEntry["patch"]>>();
  const fields = new Map<string, { path: readonly string[]; patch: PatchEntry["patch"] }[]>();
  const countTexts = new Map<string, { owner: string; field: SketchCountField; expression: string }[]>();
  for (const { target, patch } of entries) {
    if (target.t === "count") {
      // Only the text: a new value rebuilds the sketch (settleExpressions).
      if (patch.expression !== undefined) countTexts.set(target.feature, [...(countTexts.get(target.feature) ?? []), { owner: target.owner, field: target.field, expression: patch.expression }]);
    } else if (target.t === "parameter") parameters.set(target.id, { ...parameters.get(target.id), ...patch });
    else if (target.t === "dimension") {
      const m = dimensions.get(target.feature) ?? new Map();
      m.set(target.id, { ...m.get(target.id), ...patch });
      dimensions.set(target.feature, m);
    } else fields.set(target.feature, [...(fields.get(target.feature) ?? []), { path: target.path, patch }]);
  }
  const next: HalfCubeDocument = { ...doc };
  if (parameters.size > 0) {
    next.parameters = doc.parameters.map((p): Parameter => {
      const patch = parameters.get(p.id);
      if (!patch) return p;
      return { ...p, ...(patch.value !== undefined ? { value: { ...p.value, value: patch.value } } : {}), ...(patch.expression !== undefined ? { expression: patch.expression } : {}) };
    });
  }
  if (dimensions.size > 0 || fields.size > 0 || countTexts.size > 0) {
    next.timeline = doc.timeline.map((step) => {
      const texts = countTexts.get(step.id);
      const f = texts && step.type === "sketch" ? { ...step, sketch: texts.reduce((s, c) => withCountExpression(s, c.owner, c.field, c.expression), step.sketch) } : step;
      const list = fields.get(f.id);
      if (f.type === "sketch") {
        const patches = dimensions.get(f.id);
        if (!patches && !list) return f;
        // The dimensions first, then the quantities of the patterns (fields of a sketch step are only those).
        const withDimensions: typeof f = patches
          ? {
              ...f,
              sketch: {
                ...f.sketch,
                constraints: f.sketch.constraints.map((c) => {
                  const patch = patches.get(c.id);
                  return patch && isDimension(c) ? { ...c, value: patchQuantity(c.value, patch) } : c;
                }),
              },
            }
          : f;
        return list ? list.reduce((acc, { path, patch }) => setAt(acc, path, patch) as typeof f, withDimensions) : withDimensions;
      }
      if (!list) return f;
      return list.reduce((acc, { path, patch }) => setAt(acc, path, patch) as typeof f, f);
    });
  }
  return next;
}

/** The graph of the document's values (for tests and tools that need the order or the problems). */
export function documentGraph(doc: HalfCubeDocument): ExpressionGraph {
  return buildExpressionGraph(collectSlots(doc).map(inputOf));
}
