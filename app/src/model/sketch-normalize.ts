// The normaliser of a sketch: what the sketch editor does to a sketch after every change, before it is solved and committed, so that the
// document never holds a form that means the same as another one but writes differently.
//
//   - Empty lists are never written. The curve lists of a sketch (arcs, ellipses, splines, conics, texts, patterns) are optional, and a sketch
//     that never had one keeps its exact JSON and so its step key (the engine builds the key from the written form). Deleting the last arc
//     must not leave "arcs": [] behind, or the same sketch would get a new key and be rebuilt for nothing. The same goes for the fit points
//     of a spline (absent for a control point spline, never []).
//   - Every element belongs to at most one step: an element listed by several steps stays in the first of them (and once in it). The editor
//     never writes it twice; this rule makes sure the timeline never shows an element under two steps.
//   - The groups of connected shapes (forms, document/shape-names.ts) are brought up to date with the sketch.
//
// A kind of shape that needs a rule of its own adds a Normalizer (ShapeModule.normalize, collected by sketch-shape-registry.ts), e.g. the
// fit point spline: an end that is tied to another curve by tangency is "free" of its natural end condition, otherwise the mark is removed; an end
// where the curve was cut is "cut" and keeps its mark (the bend it had there is its shape; nothing holds it, so nothing may take it away).
// Extra normalisers run after the built-in clean-up and before the forms, in the order of their ids, and every one is idempotent: it
// returns the same object when it has nothing to change, so a sketch that is normal stays the very same object.
import { OPTIONAL_LISTS } from "../document/sketch-elements.ts";
import { reconcileForms } from "../document/shape-names.ts";
import type { SketchData } from "../document/types.ts";

export interface Normalizer {
  /** Names the rule (and orders it among the others). Unique. */
  readonly id: string;
  /** The sketch with the rule applied; the same object when nothing changes. */
  run(sketch: SketchData): SketchData;
}

/** The sketch without the empty optional lists (the same object when there is none to drop). */
export function withoutEmptyLists(sketch: SketchData): SketchData {
  const empty = OPTIONAL_LISTS.filter((list) => sketch[list]?.length === 0);
  let next: SketchData = sketch;
  if (empty.length > 0) {
    const copy = { ...sketch } as Record<string, unknown>;
    for (const list of empty) delete copy[list];
    next = copy as unknown as SketchData;
  }
  // A control point spline has no fit at all; an empty fit would read as a fit point spline without fit points.
  if (next.splines?.some((n) => n.fit?.length === 0)) {
    next = { ...next, splines: next.splines.map((n) => (n.fit?.length === 0 ? withoutKey(n, "fit") : n)) };
  }
  return next;
}

/** The sketch with every element in at most one step: the first step that lists it keeps it (the same object when no element is listed twice). */
export function uniqueStepMembers(sketch: SketchData): SketchData {
  const steps = sketch.steps;
  if (!steps) return sketch;
  const seen = new Set<string>();
  let changed = false;
  const next = steps.map((step) => {
    const members = step.members.filter((m) => {
      if (seen.has(m)) return false;
      seen.add(m);
      return true;
    });
    if (members.length === step.members.length) return step;
    changed = true;
    return { ...step, members };
  });
  // A step whose every member another step lists already is no step of its own.
  return changed ? { ...sketch, steps: next.filter((step) => step.members.length > 0) } : sketch;
}

function withoutKey<T extends object, K extends keyof T>(object: T, key: K): Omit<T, K> {
  const { [key]: _gone, ...rest } = object;
  return rest;
}

/** The rules every sketch follows, in order; the extra ones of the shape modules run after the first and before the last. */
const first: Normalizer = { id: "emptyLists", run: (s) => uniqueStepMembers(withoutEmptyLists(s)) };
const last: Normalizer = { id: "forms", run: reconcileForms };

/**
 * The sketch in its normal form: the built-in clean-up, then `extra` (the rules the shape modules bring, in the order of their ids), then
 * the forms. The same object when it was normal already.
 */
export function normalizeSketch(sketch: SketchData, extra: readonly Normalizer[] = []): SketchData {
  const ordered = [...extra].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const ids = new Set<string>([first.id, last.id]);
  for (const n of ordered) {
    if (ids.has(n.id)) throw new Error(`The sketch normaliser "${n.id}" is registered twice.`);
    ids.add(n.id);
  }
  return [first, ...ordered, last].reduce((s, n) => n.run(s), sketch);
}
