// What is left out of a shortened view, as the user marks it: a stretch from one place to another. What the drawing keeps is the opposite, the pieces that stay.
// Places are mm of the model in the picture of the view. Pure functions.
import type { DrawingShorten } from "../../../../document/types.ts";
import type { DrawingBox } from "../../../../engine/generated/protocol.ts";

export interface Stretch {
  readonly from: number;
  readonly to: number;
}

const endsOf = (axis: DrawingShorten["axis"], box: DrawingBox): [number, number] => (axis === "horizontal" ? [box.minU, box.maxU] : [box.minV, box.maxV]);

/** The stretches a view leaves out, from its low end to the high one; none when it is whole. */
export function leftOutOf(shorten: DrawingShorten | undefined, box: DrawingBox): Stretch[] {
  if (!shorten) return [];
  const [low, high] = endsOf(shorten.axis, box), out: Stretch[] = [];
  let from = low + shorten.low;
  for (const kept of shorten.keep ?? []) {
    out.push({ from, to: kept.from });
    from = kept.to;
  }
  return [...out, { from, to: high - shorten.high }].filter((s) => s.to > s.from);
}

/** At how many places a view is shortened. */
export const breakCount = (shorten: DrawingShorten | undefined): number => (shorten ? (shorten.keep?.length ?? 0) + 1 : 0);

/**
 * The view with one more stretch left out; stretches that touch become one. Null when nothing would stay at an end: there the view only gets cut off, and nobody could
 * see that something is missing.
 */
export function withStretch(shorten: DrawingShorten | undefined, axis: DrawingShorten["axis"], box: DrawingBox, a: number, b: number): DrawingShorten | null {
  const [low, high] = endsOf(axis, box), added = { from: Math.min(a, b), to: Math.max(a, b) };
  const all = [...(shorten?.axis === axis ? leftOutOf(shorten, box) : []), added].sort((p, q) => p.from - q.from);
  const joined: Stretch[] = [];
  for (const next of all) {
    const last = joined.at(-1);
    if (last && next.from <= last.to) joined[joined.length - 1] = { from: last.from, to: Math.max(last.to, next.to) };
    else joined.push(next);
  }
  const first = joined[0]!, end = joined.at(-1)!;
  if (first.from <= low || end.to >= high) return null;
  const keep = joined.slice(1).map((next, i) => ({ from: joined[i]!.to, to: next.from }));
  return { axis, low: first.from - low, high: high - end.to, ...(keep.length > 0 ? { keep } : {}) };
}
