// "Bewegung prüfen": a joint is run from one end of its stretch to the other in small steps, and at every step the engine is asked whether parts overlap
// (inspect.interference). Only on request and never while a part is being moved; it can be stopped between two steps. Purely geometric: the parts are put where
// the joints say, nothing is simulated. Afterwards nothing has changed: the document is never committed.
//
// A pair counts when the two parts move against each other over the run (one moves, the other stays, or both move differently); two parts that move together, or
// two that both stand still, are no business of this joint, so an overlap they already had is not reported again.
import type { JointFrames } from "../assembly/joint-frames.ts";
import { valueKindsOf, type ValueRange } from "../assembly/joint-drive.ts";
import { placesOfBodies, placesField, placedKey, type PlacedBody } from "../assembly/placed-bodies.ts";
import { IDENTITY_PLACEMENT, placementsClose, relativePlacement, type Placement } from "../assembly/placement.ts";
import { spaceLookup, jointsOf } from "../document/joints.ts";
import type { HalfCubeDocument } from "../document/types.ts";
import type { RequestOptions } from "../engine/client.ts";
import type { EngineLink } from "./engine-link.ts";
import { previewValues } from "./joint-edit.ts";

/** One step of the run: the values of the joint and the document the view shows there. */
export interface MotionStep {
  readonly index: number;
  readonly count: number;
  readonly values: readonly number[];
  readonly doc: HalfCubeDocument;
}

/** Two parts that overlap over a stretch of the run: the bodies by their place key, and the values at the first and last step they overlap. */
export interface MotionOverlap {
  readonly a: PlacedBody;
  readonly b: PlacedBody;
  /** Which value of the joint was run. */
  readonly value: number;
  readonly from: number;
  readonly to: number;
  /** The largest shared volume over the stretch, mm³. */
  readonly volume: number;
}

export interface MotionCheckResult {
  /** Every overlap, in the order they were found. */
  readonly overlaps: readonly MotionOverlap[];
  /** The stretch of each value that was run. */
  readonly ranges: readonly ValueRange[];
  readonly steps: number;
  /** The run was stopped before its end. */
  readonly stopped: boolean;
}

export interface MotionCheckInput {
  readonly doc: HalfCubeDocument;
  readonly frames: ReadonlyMap<string, JointFrames>;
  readonly joint: string;
  /** The stretch of each value to run (a value whose range is empty stays where it is). */
  readonly ranges: readonly ValueRange[];
  readonly link: Pick<EngineLink, "request">;
  /** A body the engine can compare (a mesh from a file cannot). */
  readonly solid: (body: string) => boolean;
  readonly options?: RequestOptions;
  /** Checked before each step; true ends the run. */
  readonly stopped?: () => boolean;
  /** Each step before it is checked, for the view and the progress line. */
  readonly onStep?: (step: MotionStep) => void;
}

/** How many steps a stretch is cut into: every 2° of a turn, 60 steps along a way, at least 8 and at most 120. */
export function stepCount(kind: "length" | "angle", range: ValueRange): number {
  const span = range.max - range.min;
  if (!(span > 0) || !Number.isFinite(span)) return 0;
  return Math.max(8, Math.min(120, kind === "angle" ? Math.ceil(span / 2) : 60));
}

/** The values of the run, value by value: each value from its lower to its upper end while the others stand where they are. */
export function motionSamples(values: readonly number[], kinds: readonly ("length" | "angle")[], ranges: readonly ValueRange[]): { value: number; values: number[] }[] {
  const out: { value: number; values: number[] }[] = [];
  ranges.forEach((range, i) => {
    const n = stepCount(kinds[i] ?? "length", range);
    for (let k = 0; k <= n && n > 0; k++) {
      const next = [...values];
      next[i] = range.min + ((range.max - range.min) * k) / n;
      out.push({ value: i, values: next });
    }
  });
  return out;
}

const SAME = { distance: 1e-6, angle: 1e-9 };

/** Runs the check. Rejects only with an error of the engine (for example when there are too many pairs to compare). */
export async function checkMotion(input: MotionCheckInput): Promise<MotionCheckResult> {
  const { doc, frames, link, options } = input;
  const joint = jointsOf(doc).find((j) => j.id === input.joint);
  if (!joint) return { overlaps: [], ranges: input.ranges, steps: 0, stopped: false };
  const space = spaceLookup(doc)(joint.in) ?? "root";
  const allBodies = doc.components.flatMap((c) => c.bodies.map((b) => b.id)).filter(input.solid);
  const samples = motionSamples(joint.values, valueKindsOf(joint), input.ranges);
  const placesAt = async (values: readonly number[]) => {
    const { doc: here } = await previewValues(doc, frames, new Map([[joint.id, values]]), link, options);
    const places = placesOfBodies(here, allBodies, { within: space });
    return { here, places, at: new Map(places.map((p) => [placedKey(p), p.at ?? IDENTITY_PLACEMENT])) };
  };
  // Which pairs move against each other: their places at the start, the middle and the end of each value's stretch, compared with those at the very start.
  const probes: Map<string, Placement>[] = [];
  for (let value = 0; value < input.ranges.length; value++) {
    const block = samples.flatMap((s, i) => (s.value === value ? [i] : []));
    if (block.length === 0) continue;
    for (const i of new Set([block[0]!, block[Math.floor(block.length / 2)]!, block[block.length - 1]!])) probes.push((await placesAt(samples[i]!.values)).at);
  }
  const moves = (ka: string, kb: string): boolean => {
    const [a0, ...rest] = probes;
    if (!a0) return false;
    const before = relativePlacement(a0.get(ka) ?? IDENTITY_PLACEMENT, a0.get(kb) ?? IDENTITY_PLACEMENT);
    return rest.some((p) => !placementsClose(relativePlacement(p.get(ka) ?? IDENTITY_PLACEMENT, p.get(kb) ?? IDENTITY_PLACEMENT), before, SAME));
  };
  const open = new Map<string, MotionOverlap>();
  const done: MotionOverlap[] = [];
  let stopped = false;
  for (const [index, sample] of samples.entries()) {
    if (input.stopped?.()) {
      stopped = true;
      break;
    }
    const { here, places } = await placesAt(sample.values);
    input.onStep?.({ index, count: samples.length, values: sample.values, doc: here });
    const found = new Set<string>();
    if (places.length >= 2) {
      const { message } = await link.request({ type: "inspect.interference", bodies: places.map((p) => p.body), ...placesField(places) }, options).reply;
      for (const pair of message.pairs) {
        const a = places[pair.aEntry ?? places.findIndex((p) => p.body === pair.a)];
        const b = places[pair.bEntry ?? places.findIndex((p) => p.body === pair.b)];
        if (!a || !b || !moves(placedKey(a), placedKey(b))) continue;
        const key = `${placedKey(a)}|${placedKey(b)}|${sample.value}`;
        found.add(key);
        const was = open.get(key);
        const v = sample.values[sample.value]!;
        open.set(key, was ? { ...was, to: v, volume: Math.max(was.volume, pair.volume) } : { a, b, value: sample.value, from: v, to: v, volume: pair.volume });
      }
    }
    // A pair that no longer overlaps closes its stretch.
    for (const [key, overlap] of open) {
      if (found.has(key)) continue;
      done.push(overlap);
      open.delete(key);
    }
  }
  done.push(...open.values());
  return { overlaps: done, ranges: input.ranges, steps: samples.length, stopped };
}
