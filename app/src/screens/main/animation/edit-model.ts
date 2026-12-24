// What a change in the timeline or in the view means for the animation, before anything is written: the animation as it will be (shown while something is dragged)
// and what has to be asked of the commands on release. The rule for moving a part: the move begins at the play head, takes 1.5 s (shorter only when the next move
// of the same thing is in the way) and stores only where it ends. An existing move of the same thing changes its end only when the play head is inside it (at its
// end it is over: the next move begins there) or when the user chose its bar. Pure, tested in Node.
import { driveGroup } from "../../../assembly/joint-drive.ts";
import { jointValueUnit, MAX_ANIMATION_END_MS, MAX_ANIMATION_MOVE_MS, MIN_ANIMATION_MOVE_MS, moveTargetKey } from "../../../document/animations.ts";
import type { Animation, AnimationMove, HalfCubeDocument } from "../../../document/types.ts";
import type { MovePatch, NewMove } from "../../../model/animation-edit.ts";
import type { Timing } from "./timeline-model.ts";

/** How long a move made by moving a part takes; never taken from the part or from how it was moved. */
export const RECORD_MS = 1500;

export type Xyz = { x: number; y: number; z: number };
export type Xyzw = Xyz & { w: number };

export type AnimationEdit =
  /** A value of a joint as it shall be at the end of the move (mm or degrees). */
  | { readonly kind: "joint"; readonly joint: string; readonly index: number; readonly value: number }
  /** Where a part that no joint moves shall be at the end, as a `place` move stores it. */
  | { readonly kind: "place"; readonly part: string; readonly offset: Xyz; readonly turn: Xyzw }
  /** A bar that is dragged, or its fields. */
  | { readonly kind: "time"; readonly move: string; readonly timing: Timing };

/** The ids the preview gives to what does not exist yet; the commands give the real ones. */
export const PREVIEW_MOVE = "preview-move";
export const PREVIEW_ANIMATION = "preview-animation";

export interface EditResult {
  /** The animation as it will be. */
  readonly animation: Animation;
  /** The move that changes or is made. */
  readonly move: AnimationMove;
  /** True when it is made. */
  readonly added: boolean;
  /** What the commands are asked: the change of the move, or the new move. */
  readonly patch?: MovePatch;
  readonly create?: NewMove;
}

export type EditOutcome = EditResult | { readonly kind: "full" } | { readonly kind: "same" };

type EditDoc = Pick<HalfCubeDocument, "joints">;

const endOf = (m: AnimationMove): number => m.start + m.duration;

/** The key of the thing an edit of a part is about, as moveTargetKey gives it for moves. */
export function editTargetKey(doc: EditDoc, edit: Extract<AnimationEdit, { kind: "joint" | "place" }>): string {
  return edit.kind === "place" ? `place:${edit.part}` : moveTargetKey(doc, { id: "", kind: "joint", joint: edit.joint, index: edit.index, unit: "mm", to: 0, start: 0, duration: 0 });
}

/**
 * The move an edit at `time` changes: the chosen one when it is about the same thing, else the one of that thing the play head stands in (from its beginning up
 * to, not including, its end; the one that began last); undefined when a new move is made. `chosen`: a bar the user picked, not one that is only marked because
 * it was just made.
 */
export function moveUnderHead(doc: EditDoc, animation: Pick<Animation, "moves">, key: string, time: number, chosen: string | null): AnimationMove | undefined {
  const same = animation.moves.filter((m) => moveTargetKey(doc, m) === key);
  const picked = same.find((m) => m.id === chosen);
  if (picked) return picked;
  return same.filter((m) => m.start <= time && time < endOf(m)).sort((a, b) => b.start - a.start)[0];
}

/** Start and length of a new move of this thing at `time`; null when there is no room for the shortest one. */
export function newTiming(doc: EditDoc, animation: Pick<Animation, "moves">, key: string, time: number): Timing | null {
  const next = animation.moves.filter((m) => moveTargetKey(doc, m) === key && m.start > time).reduce((n, m) => Math.min(n, m.start), MAX_ANIMATION_END_MS);
  const room = next - time;
  return room < MIN_ANIMATION_MOVE_MS ? null : { start: time, duration: Math.min(RECORD_MS, MAX_ANIMATION_MOVE_MS, room) };
}

const jointRatio = (doc: EditDoc, joint: string, index: number, of: string): number => {
  const found = doc.joints?.find((j) => j.id === joint);
  return (found && driveGroup(doc, found, index).members.find((m) => m.joint.id === of)?.ratio) || 1;
};

const withMove = (animation: Animation, move: AnimationMove): Animation => ({
  ...animation,
  moves: animation.moves.some((m) => m.id === move.id) ? animation.moves.map((m) => (m.id === move.id ? move : m)) : [...animation.moves, move],
});

/**
 * What an edit does to the animation at the play head `time`. `same`: nothing would be different (a value that is there already makes no move). `full`: the
 * play head stands where no new move fits.
 */
export function applyEdit(doc: EditDoc, animation: Animation, edit: AnimationEdit, time: number, chosen: string | null, current?: number): EditOutcome {
  if (edit.kind === "time") {
    const move = animation.moves.find((m) => m.id === edit.move);
    if (!move) return { kind: "same" };
    const { start, duration } = edit.timing;
    const next = { ...move, start, duration };
    return { animation: withMove(animation, next), move: next, added: false, patch: { start, duration } };
  }
  const key = editTargetKey(doc, edit);
  const under = moveUnderHead(doc, animation, key, time, chosen);
  if (under) {
    if (edit.kind === "place") {
      if (under.kind !== "place") return { kind: "same" };
      const next = { ...under, offset: edit.offset, turn: edit.turn };
      return { animation: withMove(animation, next), move: next, added: false, patch: { offset: edit.offset, turn: edit.turn } };
    }
    if (under.kind !== "joint") return { kind: "same" };
    // The move may belong to a linked joint; its value is in the unit and at the ratio of that joint.
    const to = (edit.value / jointRatio(doc, edit.joint, edit.index, edit.joint)) * jointRatio(doc, edit.joint, edit.index, under.joint);
    const next = { ...under, to };
    return { animation: withMove(animation, next), move: next, added: false, patch: { to } };
  }
  // A value that is there already at the play head makes no move.
  if (edit.kind === "joint" && current !== undefined && Math.abs(edit.value - current) < 1e-9) return { kind: "same" };
  const timing = newTiming(doc, animation, key, time);
  if (!timing) return { kind: "full" };
  const at = { start: timing.start, duration: timing.duration };
  if (edit.kind === "place") {
    const create: NewMove = { kind: "place", part: edit.part, offset: edit.offset, turn: edit.turn, ...at };
    const move: AnimationMove = { id: PREVIEW_MOVE, kind: "place", part: edit.part, offset: edit.offset, turn: edit.turn, ...at };
    return { animation: withMove(animation, move), move, added: true, create };
  }
  const joint = doc.joints?.find((j) => j.id === edit.joint);
  const unit = joint && jointValueUnit(joint, edit.index);
  if (!unit) return { kind: "same" };
  const create: NewMove = { kind: "joint", joint: edit.joint, index: edit.index, to: edit.value, ...at };
  const move: AnimationMove = { id: PREVIEW_MOVE, kind: "joint", joint: edit.joint, index: edit.index, unit, to: edit.value, ...at };
  return { animation: withMove(animation, move), move, added: true, create };
}

/** The moment the play head shows after an edit: the end of the move, of a text its middle (at its end it is gone). */
export const headOf = (move: AnimationMove): number => (move.kind === "text" ? move.start + Math.round(move.duration / 200) * 100 : move.start + move.duration);
