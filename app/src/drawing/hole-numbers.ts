// What the text of a diameter says about its hole beyond the measured number, as numbers: how deep it is, and with the whole text its counterbore or countersink and its
// thread. The user accepts them together with the measured value, and a hole that says another one now is shown as changed. Compared are always the numbers, never two
// texts. Pure functions.
import type { DrawingDimension, DrawingHoleNumbers } from "../document/types.ts";
import { anchorsOfDimension } from "../document/drawings.ts";
import { CHANGED_FROM_DEG } from "./angle.ts";
import { depthSuffix, openingsOf, type Opening } from "./features.ts";
import { fullHole, holeWordsOf, type FullHole, type HoleSource } from "./full-hole.ts";
import { holeCallout, type Hole } from "./hole-text.ts";
import { DIAMETER, dimensionText, roundNoise } from "./text.ts";
import { sameNumber } from "./tolerance.ts";
import { CHANGED_FROM_MM } from "./types.ts";

/** The round openings by their edges, and whether every opening of the part goes through. */
export interface Holes {
  readonly all: readonly Opening[];
  readonly byEdge: ReadonlyMap<string, Opening>;
  readonly allThrough: boolean;
}

/** A sheet is built again on every movement of the mouse, from the same openings. */
const holesByOpenings = new WeakMap<readonly Opening[], Holes>();

export function holesOf(openings: readonly Opening[]): Holes {
  const known = holesByOpenings.get(openings);
  if (known) return known;
  const byEdge = new Map<string, Opening>();
  for (const o of openings) if (o.form === "circle") for (const edge of o.edges) byEdge.set(edge, o);
  const made = { all: openings, byEdge, allThrough: openings.every((o) => o.through) };
  holesByOpenings.set(openings, made);
  return made;
}

/** The openings a diameter is attached to, one per anchor that is an edge of a round one. */
export function pointedAt(d: DrawingDimension, holes: Holes): Opening[] {
  if (d.kind !== "diameter") return [];
  return anchorsOfDimension(d).flatMap((a) => {
    const found = a.kind === "edge" ? holes.byEdge.get(a.edge) : undefined;
    return found ? [found] : [];
  });
}

/** How deep the holes are when the text says no more than that; null while nobody can tell. Holes that differ say nothing. */
function depthNow(d: DrawingDimension, { facts, words }: HoleSource): DrawingHoleNumbers | null {
  if (!facts) return null;
  const found = pointedAt(d, holesOf(openingsOf(facts))), [first] = found;
  const said = new Set(found.map((o) => (o.through ? "through" : o.depth === undefined ? "" : words.number(roundNoise(o.depth)))));
  if (!first || said.size !== 1) return {};
  return first.through ? { through: true } : first.depth === undefined ? {} : { depth: roundNoise(first.depth) };
}

function numbersOf({ diameter, through, depth, sink, thread }: Hole): DrawingHoleNumbers {
  // A thread all the way through has no length in the text.
  const all = through && thread?.whole;
  return {
    whole: true,
    ...(through ? { through: true } : depth === undefined ? {} : { depth: roundNoise(depth) }),
    diameter: roundNoise(diameter),
    ...(sink ? { sink: { diameter: roundNoise(sink.diameter), ...(sink.kind === "bore" ? { depth: roundNoise(sink.depth) } : { angle: roundNoise(sink.angle) }) } } : {}),
    ...(thread ? { thread: { size: thread.size, pitch: roundNoise(thread.pitch), ...(all ? {} : { length: roundNoise(thread.length), ...(thread.atMouth ? { fromFace: true as const } : {}) }) } } : {}),
  };
}

/** Whether the text says the same about the hole. `number`: a length as the sheet writes it. */
function sameHole(was: DrawingHoleNumbers, now: DrawingHoleNumbers, number: (mm: number) => string): boolean {
  const mm = (a: number | undefined, b: number | undefined): boolean => (a === undefined || b === undefined ? a === b : sameNumber(a, b, CHANGED_FROM_MM, number));
  const degrees = (n: number): string => dimensionText({ kind: "angle" }, n, number);
  const angle = (a: number | undefined, b: number | undefined): boolean => (a === undefined || b === undefined ? a === b : sameNumber(a, b, CHANGED_FROM_DEG, degrees));
  const s = was.sink, t = now.sink, u = was.thread, v = now.thread;
  return (
    was.through === now.through && mm(was.depth, now.depth) && mm(was.diameter, now.diameter) &&
    !s === !t && mm(s?.diameter, t?.diameter) && mm(s?.depth, t?.depth) && angle(s?.angle, t?.angle) &&
    // A pitch is written with all its decimals.
    u?.size === v?.size && (!u || !v || sameNumber(u.pitch, v.pitch, 0)) && mm(u?.length, v?.length) && u?.fromFace === v?.fromFace
  );
}

export interface HoleReading {
  /** The whole text, where the dimension says it or was accepted with it. */
  readonly full?: FullHole;
  /** What the text says now, as it is accepted (DrawingDimension.wasHole). Absent: nobody can tell, so it is not compared either. */
  readonly numbers?: DrawingHoleNumbers;
  /** The hole says something else than what was accepted. */
  readonly changed: boolean;
}

/**
 * The hole of a diameter that measures `value`. It is compared the way it was accepted: a dimension that says more or less since then has not changed because of that.
 */
export function readHoleOf(d: DrawingDimension, value: number, source: HoleSource): HoleReading {
  const { wasHole: was } = d;
  const known = holeWordsOf(source.words) !== null && (source.bodies.length !== 1 || source.facts !== undefined);
  const full = known && (d.full || was?.whole) ? fullHole(anchorsOfDimension(d), value, source) : undefined;
  const whole = !known ? null : full?.hole ? numbersOf(full.hole) : undefined;
  const numbers = d.full && whole !== undefined ? whole : depthNow(d, source);
  const now = was?.whole ? (whole === undefined ? {} : whole) : was && depthNow(d, source);
  return { ...(full ? { full } : {}), ...(numbers ? { numbers } : {}), changed: !!was && !!now && !sameHole(was, now, source.words.number) };
}

/** What stood behind the number, or in its place, when the hole was accepted: "⌀9 × 20 deep", "M8 – 16 deep, tap hole 20 deep". `value`: the number that was accepted with it. */
export function acceptedHoleText(was: DrawingHoleNumbers, value: string, words: HoleSource["words"]): string {
  const { through = false, depth, diameter, sink, thread } = was, all = holeWordsOf(words);
  if (!was.whole || diameter === undefined || !all) {
    const said = through || depth !== undefined ? depthSuffix({ through, depth }, words, words.number, false) : "";
    return `${DIAMETER}${value}${said ?? ""}`;
  }
  const { head, suffix } = holeCallout(
    [
      {
        diameter,
        inside: through || depth !== undefined,
        through,
        ...(depth === undefined ? {} : { depth }),
        ...(!sink ? {} : { sink: sink.depth === undefined ? { kind: "cone" as const, diameter: sink.diameter, angle: sink.angle ?? 0 } : { kind: "bore" as const, diameter: sink.diameter, depth: sink.depth } }),
        ...(thread ? { thread: { size: thread.size, pitch: thread.pitch, length: thread.length ?? 0, whole: thread.length === undefined, atMouth: thread.fromFace === true } } : {}),
        hints: [],
      },
    ],
    all,
    words.number,
  );
  return `${head ?? `${DIAMETER}${words.number(roundNoise(diameter))}`}${suffix}`;
}
