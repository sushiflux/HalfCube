// The arithmetic of the animation's timeline: which rows it has, how the bars of a row share its height, how far a bar can be dragged or stretched before it meets
// the next movement of the same thing, the time scale and the ruler, and reading and writing seconds. Pure, tested in Node; times are whole milliseconds.
import { MAX_ANIMATION_END_MS, MAX_ANIMATION_MOVE_MS, MIN_ANIMATION_MOVE_MS, moveTargetKey } from "../../../document/animations.ts";
import { movingSide } from "../../../document/joints.ts";
import type { Animation, AnimationMove, HalfCubeDocument } from "../../../document/types.ts";

/** The grid of the timeline: what is dragged, typed or stepped with a key is a whole number of these. */
export const GRID_MS = 100;
/** A scale shows at least this much time, so there is room to put a movement behind the last one. */
export const MIN_SPAN_MS = 12_000;
/** And this much free time behind the last movement. */
const SPAN_TAIL_MS = 1500;

export const snapMs = (time: number): number => Math.round(time / GRID_MS) * GRID_MS;

const endOf = (m: Pick<AnimationMove, "start" | "duration">): number => m.start + m.duration;

// ------------------------------------------------------------------------------------------------ rows

/**
 * Which row of the timeline a move belongs to: all moves of one part are in one row, whatever moves it (a joint, a move by hand, a fade). A joint that is gone or
 * moves no part keeps a row of its own; views, text, turntable and the exploded view have one row each.
 */
export function rowKeyOf(doc: Pick<HalfCubeDocument, "joints">, move: AnimationMove): string {
  switch (move.kind) {
    case "joint": {
      const joint = doc.joints?.find((j) => j.id === move.joint);
      // The part a joint moves is the first occurrence on its moving side; what it holds deeper down goes along.
      const part = joint && movingSide(joint).path[0];
      return part === undefined ? `joint:${move.joint}` : `part:${part}`;
    }
    case "place":
      return `part:${move.part}`;
    case "fade":
      return `part:${move.target}`;
    case "explode":
    case "view":
    case "turntable":
    case "text":
      return move.kind;
  }
}

export interface TimelineRow {
  readonly key: string;
  readonly moves: readonly AnimationMove[];
}

/** The rows in the order their first move was made (the order of the list), never sorted by time: a bar that is dragged never makes a row change its place. */
export function rowsOf(doc: Pick<HalfCubeDocument, "joints">, animation: Pick<Animation, "moves">): TimelineRow[] {
  const rows = new Map<string, AnimationMove[]>();
  for (const move of animation.moves) {
    const key = rowKeyOf(doc, move);
    const row = rows.get(key);
    if (row) row.push(move);
    else rows.set(key, [move]);
  }
  return [...rows].map(([key, moves]) => ({ key, moves }));
}

/** Bars of one row that run at the same time (different things of one part) lie under each other: the lane of each, and how many lanes the row has. */
export function lanesOf(moves: readonly AnimationMove[]): { lane: ReadonlyMap<string, number>; count: number } {
  const lane = new Map<string, number>();
  const ends: number[] = [];
  for (const move of [...moves].sort((a, b) => a.start - b.start)) {
    let at = ends.findIndex((end) => end <= move.start);
    if (at < 0) at = ends.length;
    ends[at] = endOf(move);
    lane.set(move.id, at);
  }
  return { lane, count: Math.max(1, ends.length) };
}

// ------------------------------------------------------------------------------------------------ room

/** The stretch of time a move can use without running into another move of the same target, and the moves that bound it. */
export interface Room {
  readonly min: number;
  readonly max: number;
  readonly before?: AnimationMove;
  readonly after?: AnimationMove;
}

export function roomOf(doc: Pick<HalfCubeDocument, "joints">, animation: Pick<Animation, "moves">, move: AnimationMove): Room {
  const key = moveTargetKey(doc, move);
  let min = 0;
  let max = MAX_ANIMATION_END_MS;
  let before: AnimationMove | undefined;
  let after: AnimationMove | undefined;
  for (const other of animation.moves) {
    if (other.id === move.id || moveTargetKey(doc, other) !== key) continue;
    if (other.start <= move.start) {
      if (endOf(other) > min) {
        min = endOf(other);
        before = other;
      }
    } else if (other.start < max) {
      max = other.start;
      after = other;
    }
  }
  // Moves that overlap already (the model changed under them) are not pushed apart: each keeps at least the place it has.
  return { min: Math.min(min, move.start), max: Math.max(max, endOf(move)), ...(before ? { before } : {}), ...(after ? { after } : {}) };
}

/** Why a move did not go all the way it was asked to. */
export type Stop = "zero" | "before" | "after" | "short" | "long";

export interface Timing {
  readonly start: number;
  readonly duration: number;
  readonly stop?: Stop;
}

const stopAt = (stop: Stop | undefined): { stop?: Stop } => (stop ? { stop } : {});

/** The whole bar at another start; it bumps against its neighbours. */
export function shiftMove(move: Pick<AnimationMove, "duration">, room: Room, start: number): Timing {
  const lowest = room.min;
  const highest = Math.max(lowest, room.max - move.duration);
  const to = Math.min(highest, Math.max(lowest, start));
  const stop = start < lowest ? (room.before ? "before" : "zero") : start > highest ? "after" : undefined;
  return { start: to, duration: move.duration, ...stopAt(stop) };
}

/** The beginning of the bar at another time; its end stays. */
export function stretchStart(move: Pick<AnimationMove, "start" | "duration">, room: Room, start: number): Timing {
  const end = endOf(move);
  const lowest = Math.max(room.min, end - MAX_ANIMATION_MOVE_MS);
  const highest = end - MIN_ANIMATION_MOVE_MS;
  const to = Math.min(highest, Math.max(lowest, start));
  const stop = start < lowest ? (end - start > MAX_ANIMATION_MOVE_MS ? "long" : room.before ? "before" : "zero") : start > highest ? "short" : undefined;
  return { start: to, duration: end - to, ...stopAt(stop) };
}

/** The end of the bar at another time; its beginning stays. */
export function stretchEnd(move: Pick<AnimationMove, "start" | "duration">, room: Room, end: number): Timing {
  const lowest = move.start + MIN_ANIMATION_MOVE_MS;
  const highest = Math.max(lowest, Math.min(room.max, move.start + MAX_ANIMATION_MOVE_MS));
  const to = Math.min(highest, Math.max(lowest, end));
  const stop = end < lowest ? "short" : end > highest ? (end - move.start > MAX_ANIMATION_MOVE_MS ? "long" : "after") : undefined;
  return { start: move.start, duration: to - move.start, ...stopAt(stop) };
}

/** A dragged time catches the beginnings and ends of the other moves within `near`, else it lies on the grid. */
export function snapEdge(time: number, edges: readonly number[], near: number): number {
  let best: number | null = null;
  for (const edge of edges) if (Math.abs(edge - time) <= near && (best === null || Math.abs(edge - time) < Math.abs(best - time))) best = edge;
  return best ?? snapMs(time);
}

export const edgesOf = (animation: Pick<Animation, "moves">, except: string): number[] => animation.moves.filter((m) => m.id !== except).flatMap((m) => [m.start, endOf(m)]);

// ------------------------------------------------------------------------------------------------ the scale

/** How much time the timeline shows: everything, with room behind it, in whole seconds. */
export const spanOf = (end: number): number => Math.max(MIN_SPAN_MS, Math.ceil((end + SPAN_TAIL_MS) / 1000) * 1000);

const STEPS = [1, 2, 5, 10, 15, 30, 60, 120] as const;

export interface Tick {
  readonly time: number;
  /** Absent: a small mark without a number. */
  readonly label?: number;
}

/** The marks of the ruler for a scale of `span` ms drawn `width` px wide: numbers that have room, small marks between them. */
export function ticksOf(span: number, width: number): Tick[] {
  const perSecond = (width > 0 ? width : 1000) / (span / 1000);
  const step = STEPS.find((s) => s * perSecond >= 34) ?? STEPS[STEPS.length - 1]!;
  const half = step === 1 && perSecond >= 30 ? 0.5 : step;
  const out: Tick[] = [];
  for (let s = 0; s * 1000 < span; s += half) out.push(s % step === 0 ? { time: s * 1000, label: s } : { time: s * 1000 });
  return out;
}

// ------------------------------------------------------------------------------------------------ seconds

/** Seconds with one decimal at most, with the decimal sign of the language: "3,2", "12". `fixed` keeps the decimal (the clock, whose width must not change). */
export function secondsText(ms: number, decimalComma: boolean, fixed = false): string {
  const n = (Math.round(ms / 100) / 10).toFixed(1);
  const text = fixed || !n.endsWith(".0") ? n : n.slice(0, -2);
  return decimalComma ? text.replace(".", ",") : text;
}

/** A typed time in seconds (point or comma, "s" allowed) as milliseconds on the grid; null when it is no time. */
export function readSeconds(text: string): number | null {
  const t = text.trim().replace(/\s*s$/i, "").replace(",", ".");
  if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? snapMs(n * 1000) : null;
}
