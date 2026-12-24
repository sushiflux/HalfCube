// An animation made ready to be asked for any moment: what every move is about is looked up once, and every start value is worked out, so a frame costs only the
// moves that count at that time. frameAt gives numbers alone (values of joints, places of free parts, how far the exploded view is open, what is faded, the
// camera, the text); picture.ts makes the picture of them. Pure: the same time always gives the same frame, whichever way one came to it.
//
// A move that cannot do anything (its target is gone, its joint is switched off, its part is held by a joint) is left out and marked, never repaired.
import { quatMultiply, quatRotate, quatSlerp } from "../viewport/rotation.ts";
import { quatOf, tupleOf } from "../assembly/doc-vectors.ts";
import { cut, driveGroup, type DriveGroup } from "../assembly/joint-drive.ts";
import type { Placement, Quat, Vec3 } from "../assembly/placement.ts";
import { animationEnd, lostMoves, moveTargetKey, moveTargets } from "../document/animations.ts";
import type { Animation, AnimationMove, HalfCubeDocument } from "../document/types.ts";
import { add, sub } from "../viewport/math.ts";
import type { CameraPose } from "../viewport/types.ts";
import { cameraPoseAt, cameraTrackOf, type CameraTrack } from "./camera.ts";
import type { Stage } from "./stage.ts";
import { endOf, inTime, mixNumbers, trackOf, valueAt, type Track } from "./track.ts";

type MoveOf<K extends AnimationMove["kind"]> = Extract<AnimationMove, { kind: K }>;

/**
 * What the bar of a move has to say:
 * - lost: what it moved is gone; suppressed, noReference: its joint holds nothing at the moment;
 * - fixed, jointed: the part is held in its place, or a joint says where it is;
 * - overlap: another move of the same target runs at the same time; the one that begins later counts;
 * - limit: the joint stops at `value`; reached: the loop it is in lets it go no further than `value` (both in the unit of the move).
 */
export type MoveMark =
  | { readonly kind: "lost" | "suppressed" | "noReference" | "fixed" | "jointed" | "overlap" }
  | { readonly kind: "limit" | "reached"; readonly value: number };

/** By the id of the move. */
export type MoveMarks = ReadonlyMap<string, readonly MoveMark[]>;

/** The moves of one value of a joint, or of joints that are linked: their values go together. */
export interface JointDrive {
  readonly index: number;
  readonly group: DriveGroup;
  /** In the unit of the joint the others follow. */
  readonly track: Track<number>;
  /** By move: what its joint takes of the value of the track. */
  readonly ratios: ReadonlyMap<string, number>;
  /** When the first of them begins. */
  readonly from: number;
}

/** How a part has left its place: the way of its middle, and its turn about it, both in the axes of the space it lies in. */
interface Shift {
  readonly way: Vec3;
  readonly turn: Quat;
}

export interface FreePart {
  readonly part: string;
  /** From its origin to its middle. */
  readonly middle: Vec3;
  readonly track: Track<Shift>;
}

export interface Motion {
  readonly stage: Stage;
  readonly animation: Animation;
  /** When the last move ends, ms. */
  readonly end: number;
  readonly drives: readonly JointDrive[];
  readonly free: readonly FreePart[];
  readonly explode: Track<number>;
  /** How much of a part or body is there, 0 to 1. */
  readonly fades: readonly { readonly target: string; readonly track: Track<number> }[];
  /** Null: no move leads the camera, it stays with the user. */
  readonly camera: CameraTrack | null;
  /** In the order they begin. */
  readonly texts: readonly MoveOf<"text">[];
  readonly marks: MoveMarks;
}

export interface TextShown {
  readonly move: string;
  readonly text: string;
  /** 0 to 1: it comes and goes softly. */
  readonly opacity: number;
}

/** The numbers of one moment. What is not in it is as in the model. */
export interface Frame {
  readonly time: number;
  /** All values of the joints that are moved, as the document stores them. */
  readonly joints: ReadonlyMap<string, readonly number[]>;
  /** For every part that is moved freely: the turn about its origin and the way of its origin, to be added to its place, in the axes of its space. */
  readonly places: ReadonlyMap<string, Placement>;
  /** How far the exploded view is open, 0 to 1. */
  readonly explode: number;
  /** How much of a part or body is there, where it is not all of it. */
  readonly fades: ReadonlyMap<string, number>;
  /** In the coordinates of the document. */
  readonly camera: CameraPose | null;
  readonly text: TextShown | null;
}

/** A text needs this long to come and to go; a short one takes half its time for each. */
const TEXT_SOFT_MS = 300;
const NO_TURN: Quat = [0, 0, 0, 1];
const AT_PLACE: Shift = { way: [0, 0, 0], turn: NO_TURN };

const mixShifts = (from: Shift, to: Shift, way: number): Shift => ({
  way: [mixNumbers(from.way[0], to.way[0], way), mixNumbers(from.way[1], to.way[1], way), mixNumbers(from.way[2], to.way[2], way)],
  turn: quatSlerp(from.turn, to.turn, way),
});

/** The moves of the same target, by its key, each list in the order of the animation. */
function byTarget<M extends AnimationMove>(doc: HalfCubeDocument, moves: readonly M[]): M[][] {
  const out = new Map<string, M[]>();
  for (const m of moves) {
    const key = moveTargetKey(doc, m);
    const list = out.get(key);
    if (list) list.push(m);
    else out.set(key, [m]);
  }
  return [...out.values()];
}

const same = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

/** `doc`: the document of this moment, when only its animations or views are newer than those the stage was made of. */
export function motionOf(stage: Stage, animation: Animation, doc: HalfCubeDocument = stage.doc): Motion {
  const marks = new Map<string, MoveMark[]>();
  const mark = (id: string, m: MoveMark): void => void (marks.get(id) ?? marks.set(id, []).get(id)!).push(m);
  const targets = moveTargets(doc);
  const lost = lostMoves(doc, animation, targets);
  for (const id of lost) mark(id, { kind: "lost" });
  const there = animation.moves.filter((m) => !lost.has(m.id));
  for (const moves of byTarget(doc, there)) {
    const order = inTime(moves);
    const crossing = new Set<string>();
    for (const [i, a] of order.entries()) {
      for (const b of order.slice(i + 1)) {
        if (b.start >= endOf(a)) break;
        crossing.add(a.id).add(b.id);
      }
    }
    for (const id of crossing) mark(id, { kind: "overlap" });
  }

  const works = there.filter((m) => {
    if (m.kind === "place") {
      const hold = stage.holdOf(m.part);
      if (hold) mark(m.id, { kind: hold === "fixed" ? "fixed" : "jointed" });
      return hold === null;
    }
    if (m.kind === "joint") {
      const frames = stage.frames.get(m.joint);
      const off = targets.joint(m.joint)!.suppressed ? "suppressed" : frames?.a.state !== "ok" || frames.b.state !== "ok" ? "noReference" : null;
      if (off) mark(m.id, { kind: off });
      return off === null;
    }
    return true;
  });
  const ofKind = <K extends AnimationMove["kind"]>(kind: K): MoveOf<K>[] => works.filter((m): m is MoveOf<K> => m.kind === kind);

  const drives = byTarget(doc, ofKind("joint")).map((moves): JointDrive => {
    const { index } = moves[0]!;
    const group = driveGroup(doc, targets.joint(moves[0]!.joint)!, index);
    const ratios = new Map(moves.map((m) => [m.id, group.members.find((x) => x.joint.id === m.joint)?.ratio ?? 1]));
    for (const m of moves) {
      const lead = m.to / ratios.get(m.id)!;
      const kept = cut(lead, group.range);
      if (!same(lead, kept)) mark(m.id, { kind: "limit", value: kept * ratios.get(m.id)! });
    }
    const settle = (value: number): number => cut(value, group.range);
    const track = trackOf(group.leader.values[index] ?? 0, moves, (m) => m.to / ratios.get(m.id)!, mixNumbers, settle);
    return { index, group: { ...group, members: group.members.filter((m) => !m.joint.suppressed) }, track, ratios, from: track.steps[0]!.move.start };
  });

  const free = byTarget(doc, ofKind("place")).map((moves): FreePart => {
    const { part } = moves[0]!;
    const middle = stage.middleOf(part);
    // The move stores where the origin ends; the middle goes straight and the part turns about it, so nothing swings out on the way.
    const track = trackOf(AT_PLACE, moves, (m): Shift => {
      const turn = quatOf(m.turn);
      return { way: sub(add(tupleOf(m.offset), quatRotate(turn, middle)), middle), turn };
    }, mixShifts);
    return { part, middle, track };
  });

  const explosions = ofKind("explode");
  return {
    stage,
    animation,
    end: animationEnd(animation),
    drives,
    free,
    explode: trackOf(inTime(explosions)[0]?.from ?? 0, explosions, (m) => m.to, mixNumbers),
    fades: byTarget(doc, ofKind("fade")).map((moves) => ({ target: moves[0]!.target, track: trackOf(1, moves, (m) => (m.hidden ? 0 : 1), mixNumbers) })),
    camera: cameraTrackOf(animation, works, doc.views ?? []),
    texts: inTime(ofKind("text")),
    marks,
  };
}

/** The value of the joint the others follow, cut to what the whole group can reach. */
export const leadAt = (drive: JointDrive, time: number): number => cut(valueAt(drive.track, time), drive.group.range);

/** Writes one value of the joints of a group into the values that are not those of the model. */
export function putLead(into: Map<string, readonly number[]>, drive: JointDrive, lead: number): void {
  for (const { joint, ratio } of drive.group.members) {
    const values = [...(into.get(joint.id) ?? joint.values)];
    values[drive.index] = lead * ratio;
    into.set(joint.id, values);
  }
}

function textAt(texts: Motion["texts"], time: number): TextShown | null {
  // Of texts that overlap the one that began later; when it has gone, an earlier one that is still there.
  for (let i = texts.length - 1; i >= 0; i--) {
    const m = texts[i]!;
    if (time < m.start || time > endOf(m)) continue;
    const soft = Math.min(TEXT_SOFT_MS, m.duration / 2);
    return { move: m.id, text: m.text, opacity: Math.min(1, (time - m.start) / soft, (endOf(m) - time) / soft) };
  }
  return null;
}

/** The numbers of a moment, ms from the beginning. Before the beginning it is the beginning, after the last move everything stays where it ended. */
export function frameAt(motion: Motion, at: number): Frame {
  const time = at > 0 ? at : 0;
  const joints = new Map<string, readonly number[]>();
  for (const drive of motion.drives) if (time >= drive.from) putLead(joints, drive, leadAt(drive, time));
  const places = new Map<string, Placement>();
  for (const { part, middle, track } of motion.free) {
    if (time < track.steps[0]!.move.start) continue;
    const { way, turn } = valueAt(track, time);
    places.set(part, { move: sub(add(way, middle), quatRotate(turn, middle)), turn });
  }
  const fades = new Map<string, number>();
  for (const { target, track } of motion.fades) {
    const there = valueAt(track, time);
    if (there < 1) fades.set(target, there);
  }
  return {
    time,
    joints,
    places,
    explode: valueAt(motion.explode, time),
    fades,
    camera: motion.camera && cameraPoseAt(motion.camera, time),
    text: textAt(motion.texts, time),
  };
}

/** Where a part lies that was moved freely from this place. */
export const shifted = (at: Placement, by: Placement): Placement => ({ move: add(at.move, by.move), turn: quatMultiply(by.turn, at.turn) });
