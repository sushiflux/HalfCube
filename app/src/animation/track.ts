// One thing that moves in time: its moves, and what it stands at for any time. A move stores only where it ends; it starts from what holds when it begins, so the
// starts are worked out here once, in the order the moves begin. Pure, and the same for every kind of thing: a number, a place, a camera.

export interface TimedMove {
  readonly id: string;
  /** Milliseconds from the beginning of the animation. */
  readonly start: number;
  readonly duration: number;
  /** At an even speed; otherwise it starts and stops gently. */
  readonly even?: boolean;
}

export const endOf = (move: Pick<TimedMove, "start" | "duration">): number => move.start + move.duration;

/** How far a move is on its way at a time, 0 to 1. */
export function wayAt(move: TimedMove, time: number): number {
  const u = Math.min(1, Math.max(0, (time - move.start) / move.duration));
  return move.even ? u : u * u * (3 - 2 * u);
}

/** In the order they begin; of two that begin together the one further back in the animation comes later. */
export const inTime = <M extends Pick<TimedMove, "start">>(moves: readonly M[]): M[] =>
  moves.map((move, i) => ({ move, i })).sort((a, b) => a.move.start - b.move.start || a.i - b.i).map(({ move }) => move);

export interface TrackStep<T> {
  readonly move: TimedMove;
  readonly from: T;
  readonly to: T;
}

export interface Track<T> {
  /** What holds before the first move. */
  readonly base: T;
  /** In the order they begin. */
  readonly steps: readonly TrackStep<T>[];
  /** Between two values, `way` from 0 to 1. */
  readonly between: (from: T, to: T, way: number) => T;
}

/** The step that counts at a time: of several that overlap the one that begins later. Null before the first. */
export function stepAt<S extends { readonly move: Pick<TimedMove, "start"> }>(steps: readonly S[], time: number): S | null {
  let low = 0;
  let high = steps.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (steps[middle]!.move.start <= time) low = middle + 1;
    else high = middle;
  }
  return low === 0 ? null : steps[low - 1]!;
}

export function valueAt<T>(track: Track<T>, time: number): T {
  const step = stepAt(track.steps, time);
  if (!step) return track.base;
  const way = wayAt(step.move, time);
  // The two ends are exactly what they are, without the rounding of a mix.
  return way <= 0 ? step.from : way >= 1 ? step.to : track.between(step.from, step.to, way);
}

/** `endAt` says where a move ends, given where it starts. `settle`: where a value the track asks for really is (a joint stops at its limit); a move starts there. */
export function trackOf<T, M extends TimedMove>(base: T, moves: readonly M[], endAt: (move: M, from: T) => T, between: Track<T>["between"], settle: (value: T) => T = (value) => value): Track<T> {
  const steps: TrackStep<T>[] = [];
  const track: Track<T> = { base, steps, between };
  for (const move of inTime(moves)) {
    const from = settle(valueAt(track, move.start));
    steps.push({ move, from, to: endAt(move, from) });
  }
  return track;
}

export const mixNumbers = (from: number, to: number, way: number): number => from + (to - from) * way;
