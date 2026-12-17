// The rules of the step kind "pattern": copies of bodies or of the tool bodies of earlier steps, laid out in rows, around an axis or along a
// path; rows and the circular layout also with a progression (sizes, the last distance, the radii). newBody makes one body per copy of each object: `body` names the first, the others are the
// bodies the components list as made by the step, in the order of the places (index1 fastest, then index2) and within a place of the objects.
//
// `problems` is the twin of the engine's own checks of the step (engine/src/features/pattern.cpp, PatternKind::check): which references each
// layout takes, whole counts of at least 2 (1 when a formula gives it, see countAllowed), distances other than 0 in the unit of the layout, at most one turn around an axis, the fields of
// the progression only where the layout has them (sizes of at least 1 %, a last distance with the sign of the first, radii of at least 0),
// the places left out, and as many new bodies as copies. The limit (PATTERN_MAX_COPIES) is no document rule: the engine counts the solids a step that
// copies would make (places times the solids of each source; a source step with several tool bodies counts each, engine/src/features/replicate.cpp)
// and fails the step by name (pattern_too_many, for a mirror too). The dialog refuses before what it can count itself (solidsAtLeast): a lower
// bound of the engine's count, so what it refuses the engine would refuse as well.
import { bodiesOfStep } from "../components.ts";
import type { HalfCubeDocument, PatternFeature, Scalar } from "../types.ts";
import { reconcileCopyBodies } from "./reconcile.ts";
import { geomRef, geomRefs, objectsRef } from "./refs.ts";
import type { StepCheck, StepRef } from "./types.ts";
import { defineKind } from "./types.ts";

/** The most solids a step that copies (a pattern, a mirror) makes, of every object together (engine/src/features/pattern_ops.hpp, kMaxPatternCopies). */
export const PATTERN_MAX_COPIES = 1000;

type Layout = PatternFeature["layout"];

/** The places of the pattern (count1 x count2; one row without a second direction), the source's place and skipped places included. */
export function patternPlaces(feature: Pick<PatternFeature, "count1" | "count2" | "direction2">): number {
  return feature.count1.value * (feature.direction2 && feature.count2 ? feature.count2.value : 1);
}

/** The copies the step makes, of every object together: (places - 1 - skipped) x objects. */
export function patternCopies(feature: Pick<PatternFeature, "count1" | "count2" | "direction2" | "skipped" | "objects">): number {
  return (patternPlaces(feature) - 1 - (feature.skipped?.length ?? 0)) * feature.objects.length;
}

/**
 * The solids the objects of a step that copies hold at least, all together, as the engine counts them (replicate.cpp gatherReplicaSources and
 * solidsOf): a body at least one; an earlier step its published tool bodies, which for a pattern are all of its copies (its copied places times
 * what its own objects hold) and for a mirror one image of each object; any other step at least one. A lower bound: a body or a tool body may
 * hold more solids than one, which only the engine knows. Counts that are no whole numbers (the document check names them) count one place.
 */
export function solidsAtLeast(doc: Pick<HalfCubeDocument, "timeline">, source: PatternFeature["source"], objects: readonly string[]): number {
  const seen = new Set<string>();
  const ofStep = (id: string): number => {
    const step = doc.timeline.find((f) => f.id === id);
    if (!step || seen.has(id)) return 1;
    seen.add(id);
    try {
      if (step.type === "pattern") {
        const places = patternPlaces(step) - 1 - (step.skipped?.length ?? 0);
        const inner = step.objects.reduce((n, o) => n + (step.source === "steps" ? ofStep(o) : 1), 0);
        return Number.isInteger(places) && places >= 1 ? Math.max(1, places * inner) : 1;
      }
      if (step.type === "mirror") return Math.max(1, step.objects.reduce((n, o) => n + (step.source === "steps" ? ofStep(o) : 1), 0));
      return 1;
    } finally {
      seen.delete(id);
    }
  };
  return objects.reduce((n, o) => n + (source === "steps" ? ofStep(o) : 1), 0);
}

/** A place of the layout, as the step stores the places it leaves out (the second index only when it is not 0). */
type Place = NonNullable<PatternFeature["skipped"]>[number];

type Grid = Pick<PatternFeature, "count1" | "count2" | "direction2">;

/** The places along the second direction: count2 with a second direction, 1 without one. */
const rowsOf = (f: Grid): number => (f.direction2 && f.count2 ? f.count2.value : 1);

/**
 * The places left out that the layout has, each once and never the source's own, in the order the step lists them: what the document keeps of
 * the places left out when a count gets smaller or the second direction goes (the pattern dialog drops the others the same way, and so does a
 * parameter that changes a count, reconcileBodies below). Every place when the counts are no whole numbers (the document check names those).
 */
export function livePatternSkips(feature: Grid & Pick<PatternFeature, "skipped">): Place[] {
  const list = feature.skipped ?? [];
  const count1 = feature.count1.value;
  const rows = rowsOf(feature);
  if (!Number.isInteger(count1) || !Number.isInteger(rows)) return [...list];
  const seen = new Set<string>();
  return list.filter((p) => {
    const i2 = p.index2 ?? 0;
    const key = `${p.index1}.${i2}`;
    const keep = p.index1 >= 0 && p.index1 < count1 && i2 >= 0 && i2 < rows && !(p.index1 === 0 && i2 === 0) && !seen.has(key);
    seen.add(key);
    return keep;
  });
}

/**
 * The key of each copy the step makes: its place and the object it copies, "<index1>.<index2>:<object>", in the order in which the engine makes
 * the copies and gives them their bodies (engine/src/features/replicate.hpp: place by place, index1 fastest, then index2; within a place object by
 * object), the places left out excluded. A newBody pattern lists one body record per copy in this order; the key, not the position, is what a
 * record belongs to (kinds/reconcile.ts reconcileCopyBodies, steps/pattern/pattern-editor.ts), so a record stays with its copy when places are
 * left out or counts change. The document stores no key: it is always derived from the step's values. Null for counts that are no whole numbers
 * of at least 1, or for more copies than a pattern makes.
 */
export function patternCopyKeys(feature: Grid & Pick<PatternFeature, "skipped" | "objects">): string[] | null {
  const count1 = feature.count1.value;
  const rows = rowsOf(feature);
  if (!Number.isInteger(count1) || !Number.isInteger(rows) || count1 < 1 || rows < 1) return null;
  if (patternCopies(feature) > PATTERN_MAX_COPIES) return null;
  const left = new Set((feature.skipped ?? []).map((p) => `${p.index1}.${p.index2 ?? 0}`));
  const out: string[] = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < count1; i++) {
      if ((i === 0 && j === 0) || left.has(`${i}.${j}`)) continue;
      for (const object of feature.objects) out.push(`${i}.${j}:${object}`);
    }
  }
  return out;
}

/** The smallest size of a copy in percent of the source (engine: kMinPatternSize; below it is an error of the field, never clamped). */
export const PATTERN_MIN_SIZE = 1;

/** The layouts that take each reference field. */
const TAKES: Readonly<Record<"direction1" | "direction2" | "axis" | "path", readonly Layout[]>> = {
  direction1: ["rectangular"],
  direction2: ["rectangular"],
  axis: ["circular"],
  path: ["path"],
};

const ONLY_WITH: Readonly<Record<keyof typeof TAKES, string>> = {
  direction1: "a rectangular",
  direction2: "a rectangular",
  axis: "a circular",
  path: "a path",
};

/**
 * Whether the step may have this count: a whole number of at least 2, or 1 when a formula gives it. A count typed as 1 is a pattern nobody
 * needs and stays refused; a count that follows a parameter has to be able to reach 1 (a shelf with one column) without the step breaking.
 * The engine takes no count of 1: the application sends it the same places in a form it takes (model/engine-input.ts).
 */
export const countAllowed = ({ value, expression }: Scalar): boolean => Number.isInteger(value) && value >= (expression !== undefined ? 1 : 2);

/** Whether the pattern has the place of the source only, because its formulas give counts of 1: it copies nothing and is no error. */
export const copiesNothing = (feature: Grid): boolean => patternPlaces(feature) === 1 && countAllowed(feature.count1) && (!feature.count2 || countAllowed(feature.count2));

/** The step with these places left out (the field is absent when there are none, as the dialog stores it). */
function withSkipped(feature: PatternFeature, skipped: readonly Place[]): PatternFeature {
  const { skipped: _old, ...rest } = feature;
  return skipped.length > 0 ? { ...rest, skipped: [...skipped] } : rest;
}

const replaceStep = (doc: HalfCubeDocument, feature: PatternFeature): HalfCubeDocument => ({ ...doc, timeline: doc.timeline.map((f) => (f.id === feature.id ? feature : f)) });

function patternProblems(f: PatternFeature, check: StepCheck): string[] {
  const out: string[] = [];
  const at = (field: string) => `${check.path}.${field} (${f.id})`;
  for (const field of ["direction1", "axis", "path"] as const) {
    const wanted = TAKES[field].includes(f.layout);
    if (wanted && f[field] === undefined) out.push(`${at(field)} is missing; a ${f.layout} pattern needs it.`);
    if (!wanted && f[field] !== undefined) out.push(`${at(field)} is only allowed with ${ONLY_WITH[field]} pattern, not with a ${f.layout} one.`);
  }
  if (f.direction2 !== undefined && f.layout !== "rectangular") out.push(`${at("direction2")} is only allowed with a rectangular pattern, not with a ${f.layout} one.`);
  if (f.orientation !== undefined && f.layout !== "path") out.push(`${at("orientation")} is only allowed with a path pattern, not with a ${f.layout} one.`);
  // The progression: sizes in rows and around an axis, the last distance in rows, the radii around an axis.
  for (const field of ["sizeStart", "sizeEnd"] as const) {
    const size = f[field];
    if (!size) continue;
    if (f.layout === "path") out.push(`${at(field)} is only allowed with a rectangular or circular pattern, not with a path one.`);
    if (!(Number.isFinite(size.value) && size.value >= PATTERN_MIN_SIZE)) out.push(`${at(field)} is ${size.value}; a size is at least ${PATTERN_MIN_SIZE} percent of the source.`);
  }
  if (f.spacingEnd) {
    const end = f.spacingEnd;
    if (f.layout !== "rectangular") out.push(`${at("spacingEnd")} is only allowed with a rectangular pattern, not with a ${f.layout} one.`);
    if (f.distribution !== "spacing") out.push(`${at("spacingEnd")} is only allowed with the distribution spacing; an extent spreads the places evenly.`);
    if (end.unit !== "mm") out.push(`${at("spacingEnd")} needs the unit mm, got ${end.unit}.`);
    if (!Number.isFinite(end.value) || end.value === 0 || end.value > 0 !== f.spacing1.value > 0) {
      out.push(`${at("spacingEnd")}.value is ${end.value}; the last distance is a finite number other than 0 with the sign of spacing1 (the places never turn back).`);
    }
  }
  for (const field of ["radiusStart", "radiusEnd"] as const) {
    const radius = f[field];
    if (!radius) continue;
    if (f.layout !== "circular") out.push(`${at(field)} is only allowed with a circular pattern, not with a ${f.layout} one.`);
    if (radius.unit !== "mm") out.push(`${at(field)} needs the unit mm, got ${radius.unit}.`);
    if (!(Number.isFinite(radius.value) && radius.value >= 0)) out.push(`${at(field)}.value is ${radius.value}; a distance from the axis is at least 0.`);
  }

  if (!countAllowed(f.count1)) out.push(`${at("count1")} is ${f.count1.value}; a pattern has a whole number of at least 2 places in each direction (the source's place included).`);
  if (f.direction2 && !f.count2) out.push(`${at("count2")} is missing; a second direction needs its number of places.`);
  if (!f.direction2 && f.count2) out.push(`${at("count2")} is only allowed with a second direction (direction2).`);
  if (f.count2 && !countAllowed(f.count2)) out.push(`${at("count2")} is ${f.count2.value}; a pattern has a whole number of at least 2 places in each direction (the source's place included).`);

  const unit = f.layout === "circular" ? "deg" : "mm";
  for (const field of ["spacing1", "spacing2"] as const) {
    const q = f[field];
    if (!q) continue;
    if (q.unit !== unit) out.push(`${at(field)} needs the unit ${unit} in a ${f.layout} pattern, got ${q.unit}.`);
    if (!Number.isFinite(q.value) || q.value === 0) out.push(`${at(field)}.value is ${q.value}; the distance between places is a finite number other than 0.`);
  }
  if (f.direction2 && !f.spacing2) out.push(`${at("spacing2")} is missing; a second direction needs its distance.`);
  if (!f.direction2 && f.spacing2) out.push(`${at("spacing2")} is only allowed with a second direction (direction2).`);
  if (f.layout === "circular") {
    const spacing = f.distribution === "spacing";
    const turn = spacing ? Math.abs(f.spacing1.value) * (f.count1.value - 1) : Math.abs(f.spacing1.value);
    if (spacing ? turn >= 360 : turn > 360) {
      out.push(`${at("spacing1")}: the places reach ${turn} degrees around the axis; a circular pattern covers less than a full turn from the first place to the last.`);
    }
  }

  const count1 = f.count1.value;
  const count2 = f.direction2 && f.count2 ? f.count2.value : 1;
  const seen = new Set<string>();
  (f.skipped ?? []).forEach((p, i) => {
    const place = at(`skipped[${i}]`);
    const i2 = p.index2 ?? 0;
    if (p.index1 >= count1 || i2 >= count2) out.push(`${place} is the place (${p.index1}, ${i2}), which the pattern does not have (${count1} x ${count2} places).`);
    if (p.index1 === 0 && i2 === 0) out.push(`${place} is the place of the source (0, 0), which is never left out.`);
    const key = `${p.index1},${i2}`;
    if (seen.has(key)) out.push(`${place} leaves out the place (${p.index1}, ${i2}) twice.`);
    seen.add(key);
  });
  const copies = patternCopies(f);
  if (copies < 1 && !copiesNothing(f)) out.push(`${at("skipped")} leaves out every place but the source's; the pattern would copy nothing.`);
  if (f.operation === "newBody" && (copies >= 1 || copiesNothing(f)) && copies <= PATTERN_MAX_COPIES) {
    const listed = bodiesOfStep(check.doc.components, f.id);
    if (listed.length !== copies) {
      out.push(`${check.path} (${f.id}): the pattern makes ${copies} new bodies, but the components list ${listed.length} bodies made by it (${listed.map((b) => b.id).join(", ")}).`);
    }
  }
  return out;
}

export const patternRules = defineKind<PatternFeature>({
  type: "pattern",
  refs: (feature): StepRef[] => [
    objectsRef("objects", feature.source, feature.objects),
    ...(feature.direction1 ? [geomRef("direction1", feature.direction1, "axis")] : []),
    ...(feature.direction2 ? [geomRef("direction2", feature.direction2, "axis")] : []),
    ...(feature.axis ? [geomRef("axis", feature.axis, "axis")] : []),
    ...(feature.path ? geomRefs("path", feature.path, "curve") : []),
  ],
  operation: (feature) => feature,
  bodiesPerCopy: true,
  // A parameter that changes a count: the places left out that the layout no longer has are dropped (as the dialog drops them), and the bodies
  // of a newBody pattern follow their copies (each record stays with its place, kinds/reconcile.ts). Counts the document check refuses anyway
  // (no whole number, no copy left, above the limit) are left alone, so the check names them.
  reconcileBodies: (doc, feature, newId, previous) => {
    const whole = countAllowed(feature.count1) && (!feature.count2 || countAllowed(feature.count2));
    const live = whole ? livePatternSkips(feature) : (feature.skipped ?? []);
    const trimmed: PatternFeature = live.length === (feature.skipped?.length ?? 0) ? feature : withSkipped(feature, live);
    let next = trimmed === feature ? doc : replaceStep(doc, trimmed);
    if (trimmed.operation !== "newBody") return next;
    const copies = patternCopies(trimmed);
    const keys = whole && (copies >= 1 || copiesNothing(trimmed)) && copies <= PATTERN_MAX_COPIES ? patternCopyKeys(trimmed) : null;
    if (!keys) return next;
    const before = previous?.type === "pattern" && previous.operation === "newBody" ? patternCopyKeys(previous) : null;
    next = reconcileCopyBodies(next, trimmed, keys, before, newId);
    // `body` names the first body the step makes: the record of the first copy, which is another one when the first place changed.
    const first = bodiesOfStep(next.components, trimmed.id)[0];
    return first && first.id !== trimmed.body ? replaceStep(next, { ...trimmed, body: first.id }) : next;
  },
  // The radii have no sign rule of a formula (0 is a distance they may have); the problems above refuse a negative one.
  counts: { count1: { min: 1, max: PATTERN_MAX_COPIES }, count2: { min: 1, max: PATTERN_MAX_COPIES } },
  makesNoBody: copiesNothing,
  fieldSigns: { count1: "positive", count2: "positive", spacing1: "nonZero", spacing2: "nonZero", spacingEnd: "nonZero", sizeStart: "positive", sizeEnd: "positive" },
  problems: patternProblems,
});
