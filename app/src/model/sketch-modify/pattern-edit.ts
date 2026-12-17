// Editing a pattern after it was made (rectangular or circular): another count, spacing, direction or angle, and places switched off or on
// again. A modification without a step of its own (like move and scale): the pattern keeps its place in the timeline, and the editor commits
// once, as one undo step, only when something changed.
//
// What it does to the copies, by what the pattern is asked to be:
//   - a place that stays keeps its copies (the same ids; the key of a place is its `index`), and the copies are laid at the new image of their
//     source by layPatternCopies, so a changed spacing or angle moves them and no copy is made again;
//   - a place that is new (a larger count) gets copies made like the first time (copySources), with new ids, and joins the step of the pattern;
//   - a place that goes (a smaller count) loses its copies with everything that depends on them, by the rules of deleting them (draft.remove: the
//     dimensions and constraints on them go, a formula that uses such a dimension refuses the whole edit, see SketchEditor.modify);
//   - a place that is switched off is the same as deleting its copy (the instance stays, `suppressed`, without copies); switched on again it
//     gets new copies with new ids.
// A formula of a value stays the formula it is: a value that is not part of the input is not touched, and one that is comes with its text.
import { array, number, object, optional, quantity, string } from "../../commands/params.ts";
import type { Quantity, Scalar, SketchData, SketchPattern, SketchPatternInstance } from "../../document/types.ts";
import { MAX_PATTERN_COPIED_VALUES } from "../../engine/generated/protocol.ts";
import { copiedValues, copiedValuesPerPlace, patternRoom } from "../pattern-values.ts";
import { curveOf, circularInstances, copySources, rectangularInstances, layPatternCopies, type Transform } from "../sketch-relations.ts";
import { defineModifyCommand, MalformedInput, type ModifyDraft, type ModifyModule } from "../sketch-modify.ts";
import { Invalid } from "../sketch-shape.ts";
import { MAX_PATTERN_INSTANCES, quarterTurnAfter } from "../sketch-shapes/pattern.ts";

/** What can be changed of a pattern. A value that is left out stays as it is. */
export interface PatternEditInput {
  /** The id of the pattern. */
  pattern: string;
  /**
   * The places along direction 1 (rectangular) or round (circular), the sources included: a whole number, or one with the formula it comes from.
   * A number alone takes the formula away. With a formula the pattern may have the place of the sources only (no copy).
   */
  count1?: number | Scalar;
  /** Rectangular only: the places along direction 2, the sources included. */
  count2?: number | Scalar;
  /** Rectangular only. */
  direction1?: Quantity;
  /** Rectangular only. */
  spacing1?: Quantity;
  /**
   * Rectangular only. Left out, the second direction stays what it is, and when it was a quarter turn on from the first direction (as every
   * pattern made by the tool has it) it stays a quarter turn on from the changed one.
   */
  direction2?: Quantity;
  /** Rectangular only. */
  spacing2?: Quantity;
  /** Circular only: the total angle, greater than 0 and at most 360 degrees. */
  angle?: Quantity;
  /**
   * Every place that is switched off afterwards, by its index ([i, j] rectangular, [i] circular; [0, 0] is the sources and has no switch).
   * Left out, the places keep their state. A place that is listed and has copies loses them; one that is not listed and was off gets copies.
   */
  suppressed?: readonly (readonly number[])[];
}

declare module "../sketch-modify.ts" {
  interface ModifyInputs {
    "pattern-edit": PatternEditInput;
  }
}

/** The values a pattern has once the input is applied; the same maths for the module and for the tool that shows what the values make. */
export interface PatternValues {
  kind: SketchPattern["kind"];
  count1: number;
  /** Rectangular: 1 or more. Circular: 1. */
  count2: number;
  /** The formulas of the counts. */
  count1Expression?: string;
  count2Expression?: string;
  direction1?: Quantity;
  spacing1?: Quantity;
  /** Present only with count2 above 1 or given by a formula. */
  direction2?: Quantity;
  spacing2?: Quantity;
  /** Circular only. */
  angle?: Quantity;
}

const key = (index: readonly number[]): string => index.join(",");

const sameQuantity = (a: Quantity | undefined, b: Quantity | undefined): boolean => a === b || (a !== undefined && b !== undefined && a.value === b.value && a.unit === b.unit && a.expression === b.expression);

/** The old object when the new one says the same (nothing was touched), so a value that was not changed is the very object it was. */
const kept = (old: Quantity | undefined, next: Quantity | undefined): Quantity | undefined => (sameQuantity(old, next) ? old : next);

/** A count of the input, or the stored one with its formula. */
const countOf = (given: number | Scalar | undefined, value: number, expression: string | undefined): Scalar =>
  given === undefined ? { value, ...(expression !== undefined ? { expression } : {}) } : typeof given === "number" ? { value: given } : given;

/** The angle between two directions, degrees, folded to (-180, 180]. */
const turn = (from: number, to: number): number => {
  const d = (((to - from) % 360) + 360) % 360;
  return d > 180 ? d - 360 : d;
};

/** Whether the second direction is the quarter turn on from the first, in value and in the way a formula is written. */
function followsFirst(p: SketchPattern): boolean {
  const { direction1: d1, direction2: d2 } = p;
  if (!d1 || !d2) return false;
  if (Math.abs(turn(d1.value + 90, d2.value)) > 1e-9) return false;
  return d1.expression === undefined ? d2.expression === undefined : d2.expression === `(${d1.expression}) + 90`;
}

/** The numbers a pattern's copies are laid with, measured from where they lie (layoutValues); only for numbers the document does not store. */
export type LayoutValues = Partial<Pick<SketchPattern, "direction1" | "spacing1" | "direction2" | "spacing2" | "angle">>;

/**
 * The values of the pattern with the input put in. A value the input leaves out is the pattern's own; a pattern that does not store a value it
 * needs takes the one its copies are laid with (`layout`, layoutValues), never a made-up default, and without one the input is malformed (only a
 * damaged document has such a pattern). The second direction (rectangular, count above 1) is the stored one; one a pattern does not have yet (the
 * count grows from 1) is made like the shape makes it, a quarter turn on from the first direction with the first spacing.
 */
export function editedValues(p: SketchPattern, input: Omit<PatternEditInput, "pattern" | "suppressed">, layout: LayoutValues = {}): PatternValues {
  const need = (field: keyof LayoutValues, given: Quantity | undefined): Quantity => {
    const value = given ?? p[field] ?? layout[field];
    if (!value) throw new MalformedInput(`The pattern "${p.id}" has no ${field}, and its copies do not show it; give ${field}.`);
    return kept(p[field], value)!;
  };
  const c1 = countOf(input.count1, p.count1, p.count1Expression);
  const first = { count1: c1.value, ...(c1.expression !== undefined ? { count1Expression: c1.expression } : {}) };
  if (p.kind === "circular") return { kind: "circular", ...first, count2: 1, angle: need("angle", input.angle) };
  const c2 = countOf(input.count2, p.count2 ?? 1, p.count2Expression);
  const count2 = c2.value;
  const direction1 = need("direction1", input.direction1);
  const spacing1 = need("spacing1", input.spacing1);
  const out: PatternValues = { kind: "rectangular", ...first, count2, ...(c2.expression !== undefined ? { count2Expression: c2.expression } : {}), direction1, spacing1 };
  // A second count that follows a formula keeps its direction and spacing while it is 1: they are needed again when it grows.
  if (count2 > 1 || c2.expression !== undefined) {
    // A direction 1 that changes takes the second direction along when that was a quarter turn on from it (and was not given of its own).
    const follow = input.direction2 === undefined && input.direction1 !== undefined && followsFirst(p);
    const stored2 = p.direction2 ?? layout.direction2;
    out.direction2 = kept(p.direction2, input.direction2 ?? (follow || !stored2 ? quarterTurnAfter(direction1) : stored2));
    out.spacing2 = kept(p.spacing2, input.spacing2 ?? p.spacing2 ?? layout.spacing2 ?? { ...spacing1 });
  }
  return out;
}

/**
 * The numbers the copies of a pattern are laid with, measured from the places of the first copy of its first source: direction and spacing from
 * place [1, 0] (and [0, 1]) of a rectangular pattern, the angle from place [1] of a circular one (a full turn when count steps make 360 degrees).
 * Only the numbers whose place has copies are measured.
 */
export function layoutValues(s: Parameters<typeof curveOf>[0], p: SketchPattern): LayoutValues {
  const at = (id: string | undefined): [number, number] | null => {
    const q = id === undefined ? undefined : s.points.find((x) => x.id === id);
    return q ? [q.x, q.y] : null;
  };
  const firstPoint = (id: string | undefined): string | undefined => (id === undefined ? undefined : (curveOf(s, id)?.points[0] ?? id));
  const pair = (index: readonly number[]): [[number, number], [number, number]] | null => {
    const place = p.instances.find((i) => key(i.index) === key(index) && i.suppressed !== true && i.copies.length === p.sources.length);
    const a = at(firstPoint(p.sources[0]));
    const b = at(firstPoint(place?.copies[0]));
    return a && b ? [a, b] : null;
  };
  const out: LayoutValues = {};
  const round = (x: number): number => Math.round(x * 1e9) / 1e9;
  if (p.kind === "rectangular") {
    for (const [index, dir, spc] of [[[1, 0], "direction1", "spacing1"], [[0, 1], "direction2", "spacing2"]] as const) {
      const ab = pair(index);
      if (!ab) continue;
      const [dx, dy] = [ab[1][0] - ab[0][0], ab[1][1] - ab[0][1]];
      if (!(Math.hypot(dx, dy) > 0)) continue;
      out[dir] = { value: round((Math.atan2(dy, dx) * 180) / Math.PI), unit: "deg" };
      out[spc] = { value: round(Math.hypot(dx, dy)), unit: "mm" };
    }
    return out;
  }
  const c = at(p.center);
  const ab = pair([1]);
  if (!c || !ab) return out;
  const turn = Math.atan2(ab[1][1] - c[1], ab[1][0] - c[0]) - Math.atan2(ab[0][1] - c[1], ab[0][0] - c[0]);
  const step = ((((turn * 180) / Math.PI) % 360) + 360) % 360;
  if (!(step > 0)) return out;
  out.angle = { value: round(Math.abs(step * p.count1 - 360) < 1e-6 ? 360 : step * (p.count1 - 1)), unit: "deg" };
  return out;
}

/** The places of a pattern of these values (the place of the sources is none), each with what moves the sources there. */
export function patternPlaces(v: PatternValues, centre: readonly [number, number] | null): { index: number[]; transform: Transform }[] {
  if (v.kind === "rectangular") {
    return rectangularInstances({
      count1: v.count1,
      count2: v.count2,
      direction1: v.direction1?.value ?? 0,
      spacing1: v.spacing1?.value ?? 0,
      direction2: v.direction2?.value ?? 0,
      spacing2: v.spacing2?.value ?? 0,
    });
  }
  return centre ? circularInstances(v.count1, v.angle?.value ?? 360, centre) : [];
}

/**
 * The pattern an element belongs to: the pattern that has it as a source (or one of the points of a source), else the one that has it as a copy
 * (or a point of a copy). The first such pattern when several have it. null for an element in no pattern.
 */
export function patternOfElement<S extends Parameters<typeof curveOf>[0] & { patterns?: readonly SketchPattern[] }>(s: S, id: string): SketchPattern | null {
  const patterns = s.patterns ?? [];
  const pointsOf = (element: string): readonly string[] => curveOf(s, element)?.points ?? [element];
  const direct = patterns.find((p) => p.sources.includes(id) || p.instances.some((i) => i.copies.includes(id)));
  if (direct) return direct;
  return patterns.find((p) => p.sources.some((source) => pointsOf(source).includes(id)) || p.instances.some((i) => i.copies.some((copy) => pointsOf(copy).includes(id)))) ?? null;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const keys = Object.keys(x).filter((k) => x[k] !== undefined);
  return keys.length === Object.keys(y).filter((k) => y[k] !== undefined).length && keys.every((k) => deepEqual(x[k], y[k]));
}

/** A value that is not a length or an angle of the unit asked, or not finite, or not greater than 0 where a size is meant: only a command can send it. */
function quantityOf(name: string, q: Quantity, unit: "mm" | "deg", positive: boolean): void {
  if (q.unit !== unit || !Number.isFinite(q.value) || (positive && !(q.value > 0))) {
    throw new MalformedInput(`${name} must be ${unit === "mm" ? "a length in mm" : "an angle in degrees"}${positive ? " greater than 0" : ""}.`);
  }
}

function wholeNumber(name: string, n: number): void {
  if (!Number.isInteger(n) || n < 1) throw new MalformedInput(`${name} must be a whole number of at least 1, got ${n}.`);
}

const pattern: ModifyModule<"pattern-edit"> = {
  id: "pattern-edit",
  apply(draft: ModifyDraft, input: PatternEditInput): void {
    const sketch: SketchData = draft.sketch;
    const old = sketch.patterns?.find((p) => p.id === input.pattern);
    if (!old) throw new MalformedInput(`The sketch has no pattern "${input.pattern}".`);
    const rectangular = old.kind === "rectangular";
    const wrong = rectangular
      ? (["angle"] as const).filter((k) => input[k] !== undefined)
      : (["count2", "direction1", "spacing1", "direction2", "spacing2"] as const).filter((k) => input[k] !== undefined);
    if (wrong.length > 0) throw new MalformedInput(`A ${old.kind} pattern has no ${wrong.join(", ")}.`);

    // A value the input leaves out stays what it is: the stored one, or for a pattern stored without it the one its copies are laid with.
    const next = editedValues(old, input, layoutValues(sketch, old));
    wholeNumber("The count", next.count1);
    wholeNumber("The count in the second direction", next.count2);
    if (next.direction1) quantityOf("The direction", next.direction1, "deg", false);
    if (next.spacing1) quantityOf("The spacing", next.spacing1, "mm", true);
    if (next.direction2) quantityOf("The second direction", next.direction2, "deg", false);
    if (next.spacing2) quantityOf("The second spacing", next.spacing2, "mm", true);
    if (next.angle) quantityOf("The angle", next.angle, "deg", false);
    const places = next.count1 * next.count2;
    if (places < 2 && next.count1Expression === undefined && next.count2Expression === undefined) throw new Invalid("A pattern needs at least two places; the count is 1.", "patternTooFew");
    if (places > MAX_PATTERN_INSTANCES) throw new Invalid(`A pattern may have at most ${MAX_PATTERN_INSTANCES} places, got ${places}.`, "patternTooMany", { max: MAX_PATTERN_INSTANCES, got: places });
    if (!rectangular && !(next.angle!.value > 0 && next.angle!.value <= 360)) {
      throw new Invalid("The angle of a circular pattern must be greater than 0 and at most 360 degrees.", "patternAngleRange");
    }

    const centre = old.center === undefined ? null : draft.position(old.center);
    const layout = patternPlaces(next, centre ? [centre.x, centre.y] : null);
    const layoutKeys = new Set(layout.map((l) => key(l.index)));
    const off = input.suppressed ? new Set(input.suppressed.map(key)) : null;
    for (const k of off ?? []) {
      if (!layoutKeys.has(k)) throw new MalformedInput(`The pattern has no place [${k}] to switch off or on.`);
    }
    const oldBy = new Map(old.instances.map((i) => [key(i.index), i] as const));
    // Which places are off afterwards: the list when there is one, else what they were (a new place is on).
    const isOff = (k: string): boolean => (off ? off.has(k) : oldBy.get(k)?.suppressed === true);

    // The room first, before anything is made: the places that are on copy values into the solver, together with the other patterns of the sketch.
    const others: SketchData = { ...sketch, patterns: (sketch.patterns ?? []).filter((p) => p.id !== old.id) };
    const present = layout.filter((l) => !isOff(key(l.index))).length;
    if (copiedValues(others) + copiedValuesPerPlace(others, old.sources) * present > MAX_PATTERN_COPIED_VALUES) {
      const room = patternRoom(others, old.sources);
      throw room.maxPlaces < 2
        ? new Invalid(`No pattern of these sources fits in this sketch: the other patterns and one place of these sources already copy more than ${MAX_PATTERN_COPIED_VALUES} values.`, "patternNoRoom", { max: MAX_PATTERN_COPIED_VALUES })
        : new Invalid(`A pattern of these sources may have at most ${room.maxPlaces} places in this sketch (each place copies ${room.perPlace} values, at most ${MAX_PATTERN_COPIED_VALUES} per sketch), got ${places}.`, "patternValues", {
            places: room.maxPlaces,
            perPlace: room.perPlace,
            max: MAX_PATTERN_COPIED_VALUES,
          });
    }

    const instances: SketchPatternInstance[] = [];
    const gone: string[] = [];
    const fresh: string[] = [];
    for (const { index, transform } of layout) {
      const k = key(index);
      const was = oldBy.get(k);
      // The copies a place has now (none for a place that is new or off).
      const have = was !== undefined && was.suppressed !== true ? was : null;
      if (isOff(k)) {
        if (have) gone.push(...have.copies);
        instances.push(was !== undefined && !have ? was : { index, copies: [], suppressed: true });
      } else if (have) {
        instances.push(have);
      } else {
        const copies = copySources(draft, old.sources, transform, { mirror: false }) as string[];
        for (const copy of copies) fresh.push(copy, ...(curveOf(draft.sketch, copy)?.points ?? []));
        instances.push({ index, copies });
      }
    }
    for (const [k, was] of oldBy) if (!layoutKeys.has(k)) gone.push(...was.copies);

    // The pattern as it is afterwards, in the order of keys the shape writes it (id first, then the values).
    const rebuilt: SketchPattern =
      old.kind === "rectangular"
        ? {
            id: old.id,
            kind: "rectangular",
            sources: old.sources,
            count1: next.count1,
            ...(next.count1Expression !== undefined ? { count1Expression: next.count1Expression } : {}),
            ...(next.count2 > 1 || next.count2Expression !== undefined ? { count2: next.count2 } : {}),
            ...(next.count2Expression !== undefined ? { count2Expression: next.count2Expression } : {}),
            direction1: next.direction1!,
            spacing1: next.spacing1!,
            ...(next.direction2 ? { direction2: next.direction2 } : {}),
            ...(next.spacing2 ? { spacing2: next.spacing2 } : {}),
            instances,
          }
        : { id: old.id, kind: "circular", sources: old.sources, count1: next.count1, ...(next.count1Expression !== undefined ? { count1Expression: next.count1Expression } : {}), ...(old.center !== undefined ? { center: old.center } : {}), ...(next.angle ? { angle: next.angle } : {}), instances };
    if (deepEqual(rebuilt, old) && gone.length === 0 && fresh.length === 0) return;

    // The pattern first, without the copies that go, so that deleting those copies is no "delete a copy" (which would switch their place off).
    draft.replace(rebuilt);
    // The new copies belong to the step that made the pattern, so the timeline does not list them as loose elements of their own.
    const step = draft.sketch.steps?.find((s) => s.members.includes(old.id));
    if (step && fresh.length > 0) draft.joinStep(step.id, fresh);
    if (gone.length > 0) draft.remove(gone);
    // The copies that stay are put at the image of their source under the new numbers (as the engine input does too, so the solver starts at the goal).
    const laid = layPatternCopies(draft.sketch);
    if (laid !== draft.sketch) {
      const before = new Map(draft.sketch.points.map((p) => [p.id, p] as const));
      for (const p of laid.points) if (before.get(p.id) !== p) draft.replace(p);
    }
  },
  command: defineModifyCommand({
    params: object({
      pattern: string({ minLength: 1, description: "The id of the pattern (m1 ...) as the sketch lists it." }),
      count1: optional(number({ integer: true, min: 1, description: "Places along direction 1 (rectangular) or round (circular), the sources included." })),
      count2: optional(number({ integer: true, min: 1, description: "Rectangular only: places along direction 2, the sources included. 1 takes the second direction away." })),
      direction1: optional(quantity("angle", { description: "Rectangular only: the angle of direction 1; a formula keeps its text." })),
      spacing1: optional(quantity("length", { sign: "positive", description: "Rectangular only: the distance of neighbours along direction 1; a formula keeps its text." })),
      direction2: optional(quantity("angle", { description: "Rectangular only: the angle of direction 2. Left out, it stays a quarter turn on from direction 1 when it was." })),
      spacing2: optional(quantity("length", { sign: "positive", description: "Rectangular only: the distance of neighbours along direction 2." })),
      angle: optional(quantity("angle", { sign: "positive", description: "Circular only: the total angle, greater than 0 and at most 360 degrees." })),
      suppressed: optional(
        array(array(number({ integer: true, min: 0 }), { minItems: 1, maxItems: 2 }), {
          description: "Every place that is switched off afterwards, by its index ([i, j] rectangular, [i] circular; [0, 0] is the sources). Left out, the places keep their state.",
        }),
      ),
    }),
    input: (p) => ({
      pattern: p.pattern,
      ...(p.count1 !== undefined ? { count1: p.count1 } : {}),
      ...(p.count2 !== undefined ? { count2: p.count2 } : {}),
      ...(p.direction1 !== undefined ? { direction1: p.direction1 } : {}),
      ...(p.spacing1 !== undefined ? { spacing1: p.spacing1 } : {}),
      ...(p.direction2 !== undefined ? { direction2: p.direction2 } : {}),
      ...(p.spacing2 !== undefined ? { spacing2: p.spacing2 } : {}),
      ...(p.angle !== undefined ? { angle: p.angle } : {}),
      ...(p.suppressed !== undefined ? { suppressed: p.suppressed } : {}),
    }),
  }),
};

export default pattern;
