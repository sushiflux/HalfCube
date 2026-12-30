// What a dimension of a hole or bolt can say beyond its diameter: how deep it is, its counterbore or countersink and its thread, "M8 – 16 deep" or "⌀9 through,
// counterbore ⌀15 × 9 deep". Sizes are those the body has now, from the facts of the engine; the step only tells what no form tells: that a slope is a countersink, and
// the thread. What the two do not agree on is left out and said, never written. Pure functions.
import type { DrawingAnchor, Feature, HoleFeature } from "../document/types.ts";
import type { DrawingFactsResult, DrawingOpening, DrawingRound } from "../engine/generated/protocol.ts";
import { sizeByText, THREAD_STANDARDS } from "../steps/thread/standards.ts";
import { threadDesignation } from "../steps/common/metric-pitches.ts";
import { NEAR, openingsOf, otherAxes, type DepthWords } from "./features.ts";
import { DIAMETER, dimensionText, roundNoise } from "./text.ts";
import { holesIn, type SheetThread } from "./threads.ts";

/**
 * What a callout leaves open. changed: the step of the hole or its thread does not fit the body any more, so what only the step says is left out. unchecked: the hole does
 * not lie along an axis, so its depths are those of its step and nobody compared them with the body; or it cannot be told where its thread begins. unclear: the hole has more parts than the text can say. differ: the
 * holes of the dimension are not all alike.
 */
export type HoleHint = "changed" | "unchecked" | "unclear" | "differ";

export interface Hole {
  /** Of the hole itself, not of its counterbore. */
  readonly diameter: number;
  /** false: a bolt or a pin. */
  readonly inside: boolean;
  /** How far it goes in from its face, without the tip of a drill. Absent: through, or it cannot be said. */
  readonly depth?: number;
  readonly through: boolean;
  readonly sink?: { readonly kind: "bore"; readonly diameter: number; readonly depth: number } | { readonly kind: "cone"; readonly diameter: number; readonly angle: number };
  /** `atMouth`: its length counts from the face the hole goes into. */
  readonly thread?: { readonly size: string; readonly pitch: number; readonly length: number; readonly whole: boolean; readonly atMouth: boolean };
  readonly hints: readonly HoleHint[];
}

export interface HoleAsk {
  /** What the dimension is attached to. */
  readonly anchor: DrawingAnchor;
  /** The diameter that is measured there. */
  readonly value: number;
  /** Of the body of the anchor. Absent: only the step is known. */
  readonly facts?: DrawingFactsResult;
  readonly timeline: readonly Feature[];
  /** Those of this body, in the coordinates the facts are in. */
  readonly threads: readonly SheetThread[];
}

const same = (a: number, b: number): boolean => Math.abs(a - b) < NEAR;

/** `mouths`: where along its axis the wall itself opens in a flat face, so that a depth from there is one from the face. */
type Found = Omit<Hole, "thread" | "hints" | "inside"> & { readonly hints: readonly HoleHint[]; readonly wall?: DrawingRound; readonly mouths?: readonly number[] };

const lowOf = (r: DrawingRound): number => r.center[r.axis];
const highOf = (r: DrawingRound): number => r.center[r.axis] + r.length;
const inLine = (r: DrawingRound, centre: (axis: DrawingRound["axis"]) => number): boolean => otherAxes(r.axis).every((a) => same(r.center[a], centre(a)));
const openingInLine = (r: DrawingRound, o: DrawingOpening): boolean => o.form === "circle" && o.axis === r.axis && inLine(r, (a) => (o.min[a] + o.max[a]) / 2);

/**
 * The hole a round wall belongs to, from the form of the body; null when it opens in no flat face, so that it has no one depth. `cones`: the step says that a slope at its
 * mouth is a countersink.
 */
function measured(facts: DrawingFactsResult, start: DrawingRound, cones: boolean): Found | null {
  const stack = [start];
  for (let grown = true; grown; ) {
    const next = facts.rounds.find((r) => r.inside && r.axis === start.axis && !stack.includes(r) && inLine(r, (a) => start.center[a]) && stack.some((s) => same(lowOf(r), highOf(s)) || same(highOf(r), lowOf(s))));
    if (next) stack.push(next);
    grown = next !== undefined;
  }
  const [wall, bore] = [...stack].sort((p, q) => p.radius - q.radius) as [DrawingRound, DrawingRound?];
  if (stack.length > 2 || (bore && same(wall.radius, bore.radius))) return { diameter: 2 * start.radius, through: false, hints: ["unclear"] };

  const axis = wall.axis, base = { diameter: 2 * wall.radius, wall };
  const openings = openingsOf(facts).filter((o) => o.radius !== undefined && same(o.radius, wall.radius) && openingInLine(wall, o.source));
  const own = openings.find((o) => same(o.at, lowOf(wall)) || same(o.at, highOf(wall))) ?? openings.find((o) => o.through);
  const through = own?.through === true;
  const faces = facts.openings.filter((o) => openingInLine(wall, o));

  if (bore) {
    const outer = same(lowOf(bore), highOf(wall)) ? highOf(bore) : lowOf(bore);
    if (!faces.some((o) => o.radius !== undefined && same(o.radius, bore.radius) && same(o.min[axis], outer))) return null;
    return { ...base, through, ...(own?.depth !== undefined ? { depth: own.depth + bore.length } : {}), sink: { kind: "bore", diameter: 2 * bore.radius, depth: bore.length }, hints: [] };
  }
  // A larger circle before the wall: a countersink, or an edge that is broken or rounded.
  const top = faces.find((o) => (o.radius ?? 0) > wall.radius + NEAR && (o.looks === "high" ? o.min[axis] > highOf(wall) + NEAR : o.min[axis] < lowOf(wall) - NEAR));
  if (!top) {
    const mouths = [lowOf(wall), highOf(wall)].filter((end) => faces.some((o) => o.radius !== undefined && same(o.radius, wall.radius) && same(o.min[axis], end)));
    return own ? { ...base, through, ...(own.depth !== undefined ? { depth: own.depth } : {}), hints: [], mouths } : null;
  }
  const at = top.min[axis], high = top.looks === "high";
  const slope = high ? at - highOf(wall) : lowOf(wall) - at, end = high ? at - lowOf(wall) : highOf(wall) - at;
  // Behind the end of the wall there is at most the tip of a drill.
  const floor = !through && top.depth !== undefined && top.depth > end - NEAR && top.depth - end <= 1.2 * wall.radius + NEAR;
  const angle = (360 / Math.PI) * Math.atan((top.radius! - wall.radius) / slope);
  return { ...base, through, ...(floor ? { depth: end } : {}), ...(cones ? { sink: { kind: "cone" as const, diameter: 2 * top.radius!, angle } } : {}), hints: [] };
}

/** The hole as its step has it, where the form of the body does not tell; undefined when the measured diameter is none of the step's. */
function fromStep(step: HoleFeature, value: number): Found | undefined {
  const { diameter, depth, throughAll, counterboreDiameter: bore, counterboreDepth, countersinkDiameter: cone, countersinkAngle } = step;
  if (![diameter, bore, cone].some((d) => d && same(d.value, value))) return undefined;
  const sink = bore && counterboreDepth ? { kind: "bore" as const, diameter: bore.value, depth: counterboreDepth.value } : cone && countersinkAngle ? { kind: "cone" as const, diameter: cone.value, angle: countersinkAngle.value } : undefined;
  return { diameter: diameter.value, through: throughAll === true, ...(depth ? { depth: depth.value } : {}), ...(sink ? { sink } : {}), hints: ["unchecked"] };
}

/** How much of a thread the wall still has, and whether that begins at a mouth of the hole; null when nothing is left of it. */
function threadOn(thread: SheetThread, { wall, mouths = [], sink }: Found): { readonly length: number; readonly atMouth: boolean } | null {
  const { source, axis } = thread;
  // Only the step is known: that of a hole cuts its thread from the mouth on.
  if (!wall) return { length: source.length, atMouth: !sink && source.fromStart && source.face.startsWith(`${source.step}:hole:`) };
  if (source.whole) return { length: wall.length, atMouth: mouths.length > 0 };
  if (!axis) return { length: Math.min(source.length, wall.length), atMouth: false };
  const from = axis.at[wall.axis], to = from + axis.along[wall.axis] * source.length;
  const low = Math.max(Math.min(from, to), lowOf(wall)), high = Math.min(Math.max(from, to), highOf(wall));
  return high - low > NEAR ? { length: high - low, atMouth: mouths.some((m) => same(m, low) || same(m, high)) } : null;
}

/** Everything that is known for sure about the hole or bolt a diameter is attached to. */
export function readHole({ anchor, value, facts, timeline, threads }: HoleAsk): Hole {
  const name = anchor.kind === "edge" ? anchor.edge : anchor.kind === "face" ? anchor.face : "";
  const has = (r: DrawingRound): boolean => r.faces.includes(name) || r.edges.some((e) => e.edge === name);
  let round = facts?.rounds.find(has);
  // The rim of a countersink belongs to no round wall; the hole goes on behind it.
  const rim = round ? undefined : facts?.openings.find((o) => o.form === "circle" && o.edges.some((e) => e.edge === name));
  if (rim) round = facts!.rounds.find((r) => r.inside && openingInLine(r, rim) && r.radius < (rim.radius ?? 0) - NEAR && (rim.looks === "high" ? highOf(r) < rim.min[r.axis] - NEAR : lowOf(r) > rim.min[r.axis] + NEAR));

  const holes = new Set(holesIn([name, ...(round?.faces ?? [])].join("|")));
  const [hole, another] = holes;
  const feature = hole && !another ? timeline.find((f) => f.id === hole.split(":")[0]) : undefined;
  const step = feature?.type === "hole" ? feature : undefined;

  const inside = round?.inside ?? !threads.some((t) => !t.source.internal && t.faces.includes(name));
  const unknown: Found = { diameter: value, through: false, hints: [], ...(round ? { wall: round } : {}) };
  let found = unknown;
  if (inside) {
    const sinks = step?.holeType === "countersink", cones = sinks && (facts?.unexplained.some((u) => u.surface === "cone" && u.faces.some((f) => holesIn(f).includes(hole!))) ?? false);
    const form = round && measured(facts!, round, cones);
    const told = !form && step ? fromStep(step, value) : undefined;
    // Nothing of a step that does not fit is taken over, its thread neither.
    if (!form && step && !told) return { diameter: value, inside, through: false, hints: ["changed"] };
    found = form ?? (told ? { ...told, ...(round ? { wall: round } : {}) } : unknown);
    if (form && sinks && !form.sink && form.hints.length === 0) found = { ...form, hints: ["changed"] };
  }

  const { wall, mouths: _, hints, ...size } = found;
  const plain = { ...size, inside };
  if (hints.includes("unclear")) return { ...plain, hints };
  const on = threads.filter((t) => (wall ? t.faces.some((f) => wall.faces.includes(f)) : t.faces.includes(name) || (hole !== undefined && !another && t.faces.some((f) => holesIn(f).includes(hole)))));
  const more = (hint: HoleHint): Hole => ({ ...plain, hints: [...new Set([...hints, hint])] });
  // The same thread can be there once for each copy of the hole; two different ones cannot both be written.
  const [thread] = on;
  if (new Set(on.map((t) => `${t.source.step} ${t.source.face}`)).size > 1) return more("unclear");
  if (!thread) return step?.thread ? more("changed") : { ...plain, hints };
  const left = thread.problem === "changed" ? null : threadOn(thread, found);
  if (!left) return more("changed");
  const { size: named, pitch, whole } = thread.source, { length, atMouth } = left;
  return { ...plain, thread: { size: named, pitch, length, whole: whole || (wall !== undefined && same(length, wall.length)), atMouth }, hints: thread.problem === "unplaced" ? more("unchecked").hints : hints };
}

/** Whether one text can stand for both: threads and countersinks count as well. */
export function alike(a: Hole, b: Hole): boolean {
  const near = (p: number | undefined, q: number | undefined): boolean => (p === undefined || q === undefined ? p === q : same(p, q));
  const s = a.sink, t = b.sink, u = a.thread, v = b.thread;
  return (
    a.inside === b.inside && a.through === b.through && near(a.diameter, b.diameter) && near(a.depth, b.depth) &&
    s?.kind === t?.kind && near(s?.diameter, t?.diameter) && (s?.kind !== "bore" || t?.kind !== "bore" || near(s.depth, t.depth)) && (s?.kind !== "cone" || t?.kind !== "cone" || near(s.angle, t.angle)) &&
    u?.size === v?.size && near(u?.pitch, v?.pitch) && near(u?.length, v?.length)
  );
}

export type HoleWords = Required<DepthWords> & {
  /** Of a length that does not count from the face the hole goes into, and of the thread of a bolt: "25 long". */
  readonly long: (value: string) => string;
  /** The hole a thread is cut into, where it is deeper than the thread: "tap hole 20 deep". */
  readonly core: (depth: string) => string;
  /** "counterbore ⌀15 × 9 deep" */
  readonly bore: (size: string) => string;
  /** "cone 90° to ⌀10" */
  readonly cone: (angle: string, diameter: string) => string;
};

/** M8, with its pitch where that is not the usual one of the size: "M8 × 1". Pitches are in mm whatever the unit of the document. */
export function threadName({ size, pitch }: { readonly size: string; readonly pitch: number }, decimalComma: boolean): string {
  return threadDesignation(size, pitch, sizeByText(THREAD_STANDARDS.isoMetric, size)?.pitch, decimalComma);
}

export interface HoleCallout {
  /** The diameter to write: that of the hole itself, also where the dimension hangs on its counterbore. Absent: the measured one. */
  readonly diameter?: number;
  /** Stands in the place of the diameter: the name of the thread. Absent: the diameter itself. */
  readonly head?: string;
  /** Stands behind it (`suffix` of dimensionWords). */
  readonly suffix: string;
  readonly hints: readonly HoleHint[];
}

/** The whole text of the holes of one dimension, without how many they are. `number`: a length as the sheet writes it. */
export function holeCallout(holes: readonly [Hole, ...Hole[]], words: HoleWords, number: (mm: number) => string): HoleCallout {
  const [hole, ...others] = holes;
  const hints = [...new Set(holes.flatMap((h) => h.hints))];
  if (others.some((o) => !alike(hole, o))) return { suffix: "", hints: [...hints, "differ"] };
  const n = (mm: number): string => number(roundNoise(mm));
  const { diameter, depth, through, sink, thread, inside } = hole;
  const deep = through ? words.through : depth !== undefined ? words.deep(n(depth)) : words.depthOpen;
  const sunk = !sink
    ? ""
    : `, ${sink.kind === "bore" ? words.bore(`${DIAMETER}${n(sink.diameter)} × ${words.deep(n(sink.depth))}`) : words.cone(dimensionText({ kind: "angle" }, sink.angle, number), `${DIAMETER}${n(sink.diameter)}`)}`;
  if (!thread) return { diameter, suffix: !inside || hints.includes("unclear") ? "" : `${through ? ` ${deep}` : depth !== undefined ? ` × ${deep}` : `, ${deep}`}${sunk}`, hints };
  const head = threadName(thread, number(0.5).includes(","));
  if (!inside) return { diameter, head, suffix: ` – ${words.long(n(thread.length))}`, hints };
  if (through && thread.whole) return { diameter, head, suffix: ` ${deep}${sunk}`, hints };
  // The depth of the hole is said too, unless the thread goes down to it.
  const core = !through && thread.atMouth && depth !== undefined && same(thread.length, depth) ? "" : `, ${words.core(deep)}`;
  return { diameter, head, suffix: ` – ${(thread.atMouth ? words.deep : words.long)(n(thread.length))}${core}${sunk}`, hints };
}
