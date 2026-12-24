// The animations of the document (HalfCubeDocument.animations): named lists of moves in time that show the assembly in motion. An animation never changes the
// model. A move stores only what moves, when, for how long and where it ends; it starts from what holds when it begins. Working out the picture at a time is not
// done here, and playing never writes into the document.
//
// Here: reading and storing the list, what a move is about (its target), and the rules of the document check. The engine checks the same rules with the same
// sentences (engine/src/model/animations.cpp); both are held against one list of documents, tests/fixtures/engine/animation-cases.json. Two rules stand elsewhere,
// with their kind: the ids are unique in the whole document (id-rules.ts), and the lengths of a move are within the model extent (model-limits.ts).
//
// What is NOT wrong, because a later change of the model can bring it about: a move whose target is gone (it stays stored, is shown as lost and has no effect),
// moves of the same target that overlap (the one that begins later counts), and a value beyond the limits of its joint (the joint stops there). Nothing ever gives a
// move another target by itself, and no change of the model deletes one (unlike joints, which go with the part they stand on).
import { VALUE_KINDS } from "../assembly/joint-types.ts";
import {
  DOCUMENT_FORMAT_ANIMATIONS,
  MAX_ANIMATION_END_MS,
  MAX_ANIMATION_MOVES,
  MAX_ANIMATION_NAME_CHARS,
  MAX_ANIMATION_TEXT_CHARS,
  MAX_ANIMATIONS,
} from "../engine/generated/protocol.ts";
import { withCurrentFormat } from "./create.ts";
import type { Animation, AnimationMove, HalfCubeDocument, Joint } from "./types.ts";
import { poseProblems } from "./views.ts";

export { MAX_ANIMATION_AMOUNT, MAX_ANIMATION_END_MS, MAX_ANIMATION_MOVE_MS, MAX_ANIMATION_MOVES, MAX_ANIMATION_NAME_CHARS, MAX_ANIMATION_TEXT_CHARS, MAX_ANIMATIONS, MIN_ANIMATION_MOVE_MS } from "../engine/generated/protocol.ts";

/** How far the length of a stored turn may be from 1 (assembly/placement.ts takes the same). */
const TURN_TOLERANCE = 1e-6;

export type AnimationMoveKind = AnimationMove["kind"];

export const animationsOf = (doc: Pick<HalfCubeDocument, "animations">): readonly Animation[] => doc.animations ?? [];

export const animationById = (doc: Pick<HalfCubeDocument, "animations">, id: string): Animation | undefined => animationsOf(doc).find((a) => a.id === id);

/** The move with this id and the animation it is in; ids are unique in the whole document. */
export function moveById(doc: Pick<HalfCubeDocument, "animations">, id: string): { animation: Animation; move: AnimationMove } | undefined {
  for (const animation of animationsOf(doc)) {
    const move = animation.moves.find((m) => m.id === id);
    if (move) return { animation, move };
  }
  return undefined;
}

/** The document with this list of animations, in the form it is stored: no empty list, and the format version that goes with it. */
export const withAnimations = (doc: HalfCubeDocument, animations: readonly Animation[]): HalfCubeDocument => withCurrentFormat({ ...doc, animations: [...animations] });

/** When the last move ends, in ms; 0 for an animation without moves. */
export const animationEnd = (animation: Pick<Animation, "moves">): number => animation.moves.reduce((end, m) => Math.max(end, m.start + m.duration), 0);

/** The moves that lead the camera; the first of them keeps the camera of that moment as the start view of the animation. */
export const movesCamera = (move: Pick<AnimationMove, "kind">): boolean => move.kind === "view" || move.kind === "turntable";

/** How many characters a text has: Unicode code points, the way the engine counts them (an emoji is one, not two). */
export const characterCount = (text: string): number => Array.from(text).length;

// ------------------------------------------------------------------------------------------------ targets

/**
 * What a move is about, as a key: moves with the same key are the same row of the time line and must not overlap there. Joints that follow each other are one
 * target, because moving one moves all of them; it goes by the joint the others follow. A turntable adds to what the views do, so it is a target of its own.
 */
export function moveTargetKey(doc: Pick<HalfCubeDocument, "joints">, move: AnimationMove): string {
  switch (move.kind) {
    case "joint":
      return `joint:${doc.joints?.find((j) => j.id === move.joint)?.link?.joint ?? move.joint}:${move.index}`;
    case "place":
      return `place:${move.part}`;
    case "fade":
      return `fade:${move.target}`;
    case "explode":
    case "view":
    case "turntable":
    case "text":
      return move.kind;
  }
}

/** The unit of a value of a joint, or undefined when the joint has no such value. */
export function jointValueUnit(joint: Pick<Joint, "kind">, index: number): "mm" | "deg" | undefined {
  const kind = VALUE_KINDS[joint.kind][index];
  return kind === undefined ? undefined : kind === "length" ? "mm" : "deg";
}

/** The things of the document a move can be about, looked up once for many moves. */
export interface MoveTargets {
  /** The move names something the document has; one of a kind without a target always does. A suppressed joint is there: it only holds nothing now. */
  has(move: AnimationMove): boolean;
  joint(id: string): Joint | undefined;
  /** An occurrence or a body. */
  hasPart(id: string): boolean;
  hasView(id: string): boolean;
}

export function moveTargets(doc: Pick<HalfCubeDocument, "joints" | "occurrences" | "components" | "views">): MoveTargets {
  const joints = new Map((doc.joints ?? []).map((j) => [j.id, j]));
  const parts = new Set([...(doc.occurrences ?? []).map((o) => o.id), ...doc.components.flatMap((c) => c.bodies.map((b) => b.id))]);
  const views = new Set((doc.views ?? []).map((v) => v.id));
  const has = (move: AnimationMove): boolean => {
    switch (move.kind) {
      case "joint": {
        const joint = joints.get(move.joint);
        // A joint that became another kind may have no such value any more, or an angle where a distance was.
        return joint !== undefined && jointValueUnit(joint, move.index) === move.unit;
      }
      case "place":
        return parts.has(move.part);
      case "fade":
        return parts.has(move.target);
      case "view":
        return views.has(move.view);
      case "explode":
      case "turntable":
      case "text":
        return true;
    }
  };
  return { has, joint: (id) => joints.get(id), hasPart: (id) => parts.has(id), hasView: (id) => views.has(id) };
}

/** The ids of the moves whose target is gone: they stay stored, are shown as lost and are left out when the picture is worked out. */
export function lostMoves(doc: Pick<HalfCubeDocument, "joints" | "occurrences" | "components" | "views">, animation: Pick<Animation, "moves">, targets: MoveTargets = moveTargets(doc)): ReadonlySet<string> {
  return new Set(animation.moves.filter((m) => !targets.has(m)).map((m) => m.id));
}

// ------------------------------------------------------------------------------------------------ the rules of the document check

/** What is wrong with the animations of the document (empty: fine): only their form and the limits, never what they name. */
export function animationProblems(doc: Pick<HalfCubeDocument, "animations" | "format">): string[] {
  const list = doc.animations;
  if (list === undefined) return [];
  if (doc.format < DOCUMENT_FORMAT_ANIMATIONS) return [`document.animations belongs to the format version ${DOCUMENT_FORMAT_ANIMATIONS}, but the document has the version ${doc.format}.`];
  if (list.length > MAX_ANIMATIONS) return [`document.animations has ${list.length} entries; a document has at most ${MAX_ANIMATIONS} animations.`];
  return list.flatMap((a, i) => animationEntryProblems(a, `document.animations[${i}]`));
}

/** What is wrong with one animation; `path` is where it stands. */
export function animationEntryProblems(a: Animation, path: string): string[] {
  const out: string[] = [];
  const where = `${path} (${a.id})`;
  if (a.id === "") out.push(`${where} has an empty id.`);
  if (a.name === "") out.push(`${where}.name is empty.`);
  const chars = characterCount(a.name);
  if (chars > MAX_ANIMATION_NAME_CHARS) out.push(`${where}.name has ${chars} characters; a name has at most ${MAX_ANIMATION_NAME_CHARS}.`);
  if (a.startView) out.push(...poseProblems(a.startView, `${where}.startView`));
  if (a.moves.length > MAX_ANIMATION_MOVES) out.push(`${where}.moves has ${a.moves.length} entries; an animation has at most ${MAX_ANIMATION_MOVES} moves.`);
  else a.moves.forEach((m, k) => out.push(...moveProblems(m, `${path}.moves[${k}]`)));
  return out;
}

function moveProblems(m: AnimationMove, path: string): string[] {
  const out: string[] = [];
  const where = `${path} (${m.id})`;
  if (m.id === "") out.push(`${where} has an empty id.`);
  const end = m.start + m.duration;
  if (end > MAX_ANIMATION_END_MS) out.push(`${where} ends at ${end} ms; a move ends at most ${MAX_ANIMATION_END_MS} ms after the beginning of the animation.`);
  if (m.kind === "place") {
    const { x, y, z, w } = m.turn;
    if (!(Math.abs(Math.sqrt(x * x + y * y + z * z + w * w) - 1) <= TURN_TOLERANCE)) out.push(`${where}.turn has not the length 1; a turn is a unit quaternion.`);
  }
  if (m.kind === "text") {
    if (m.text === "") out.push(`${where}.text is empty.`);
    const chars = characterCount(m.text);
    if (chars > MAX_ANIMATION_TEXT_CHARS) out.push(`${where}.text has ${chars} characters; a text has at most ${MAX_ANIMATION_TEXT_CHARS}.`);
  }
  return out;
}
