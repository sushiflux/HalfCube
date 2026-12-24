// What a user does with animations: make one, rename it, make a copy of it, delete it; add moves, change one, delete one, give one another target; keep the
// camera it starts with. Every function commits at most one undo step and leaves the document alone when it refuses or when nothing would be different. Playing,
// the play head and the chosen animation belong to the window and are not here.
//
// A new move and a new target have to name something the document has. After that a move keeps its target whatever becomes of the model (document/animations.ts):
// it is lost while the target is gone, and only retargetMove gives it another one, always one of its own sort (an angle for an angle, a distance for a distance).
// Overlaps and values beyond the limits of a joint are not refused here: they can come about later all the same, and the playing knows what to do with them.
import { normalisePlacement } from "../assembly/placement.ts";
import {
  animationById,
  animationEntryProblems,
  animationsOf,
  characterCount,
  jointValueUnit,
  MAX_ANIMATION_MOVES,
  MAX_ANIMATION_NAME_CHARS,
  MAX_ANIMATIONS,
  moveById,
  movesCamera,
  moveTargets,
  withAnimations,
  type AnimationMoveKind,
} from "../document/animations.ts";
import { VALUE_KINDS } from "../assembly/joint-types.ts";
import { modelLimitProblems } from "../document/model-limits.ts";
import type { DocumentStore } from "../document/store.ts";
import type { Animation, AnimationMove, HalfCubeDocument, ViewPose } from "../document/types.ts";
import { animationSchemaProblems } from "../document/validate.ts";
import { samePose } from "../document/views.ts";
import { FreeNames } from "../files/insert-project.ts";

/**
 * Why an edit was refused; nothing was changed then.
 * - not_found: the document has no such thing;
 * - name: nothing but spaces, or too long;
 * - too_many: the document has as many animations, or the animation as many moves, as it may have;
 * - no_value: the joint has no value with this index;
 * - other_unit: the new joint has no value of the unit of the move (an angle where a distance is needed, or the other way round);
 * - no_target: a move of this kind is about nothing one could choose (explode, turntable, text);
 * - fields: the kind of the move has no such fields;
 * - no_camera_move: nothing in the animation leads the camera, so there is no beginning of it to keep;
 * - invalid: a time, a value or a text is outside what the document allows (the sentences of the document check).
 */
export type AnimationRefusal =
  | { reason: "not_found"; kind: "animation" | "move" | "joint" | "part" | "view"; id: string }
  | { reason: "name"; error: "empty" | "too_long"; limit: number }
  | { reason: "too_many"; what: "animations" | "moves"; limit: number }
  | { reason: "no_value"; joint: string; index: number }
  | { reason: "other_unit"; joint: string; unit: "mm" | "deg" }
  | { reason: "no_target"; kind: AnimationMoveKind }
  | { reason: "fields"; kind: AnimationMoveKind; fields: readonly string[] }
  | { reason: "no_camera_move"; id: string }
  | { reason: "invalid"; problems: readonly string[] };

type Refused = { ok: false; refusal: AnimationRefusal };
export type AnimationDone = { ok: true; animation: Animation; changed: boolean } | Refused;
export type MoveDone = { ok: true; animation: Animation; move: AnimationMove; changed: boolean } | Refused;

const refused = (refusal: AnimationRefusal): Refused => ({ ok: false, refusal });

/** When a move runs; `even` absent or false: gently. */
interface MoveTime {
  start: number;
  duration: number;
  even?: boolean;
}

/** A move to be made: without the id, and for a joint without the unit, which its joint says. */
export type NewMove = MoveTime &
  (
    | { kind: "joint"; joint: string; index: number; to: number }
    | { kind: "place"; part: string; offset: { x: number; y: number; z: number }; turn: { x: number; y: number; z: number; w: number } }
    | { kind: "explode"; to: number; from?: number }
    | { kind: "fade"; target: string; hidden: boolean }
    | { kind: "view"; view: string }
    | { kind: "turntable"; by: number }
    | { kind: "text"; text: string }
  );

/** What a change of a move names; what it does not name stays. The target is changed by retargetMove. */
export interface MovePatch {
  start?: number;
  duration?: number;
  even?: boolean;
  /** joint, explode */
  to?: number;
  /** explode; null: closed at the beginning */
  from?: number | null;
  /** place */
  offset?: { x: number; y: number; z: number };
  turn?: { x: number; y: number; z: number; w: number };
  /** fade */
  hidden?: boolean;
  /** turntable */
  by?: number;
  /** text */
  text?: string;
}

const TIME_FIELDS = ["start", "duration", "even"];
const OWN_FIELDS: Readonly<Record<AnimationMoveKind, readonly string[]>> = {
  joint: ["to"],
  place: ["offset", "turn"],
  explode: ["to", "from"],
  fade: ["hidden"],
  view: [],
  turntable: ["by"],
  text: ["text"],
};

// ------------------------------------------------------------------------------------------------ names

/** A name nobody has yet: "<base> <n>", with n from the number of animations plus one upwards. The window passes the word in its language. */
export function nextAnimationName(doc: Pick<HalfCubeDocument, "animations">, base: string): string {
  const taken = new Set(animationsOf(doc).map((a) => a.name));
  for (let n = taken.size + 1; ; n++) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`;
}

function nameRefusal(name: string): Refused | null {
  if (name === "") return refused({ reason: "name", error: "empty", limit: MAX_ANIMATION_NAME_CHARS });
  return characterCount(name) > MAX_ANIMATION_NAME_CHARS ? refused({ reason: "name", error: "too_long", limit: MAX_ANIMATION_NAME_CHARS }) : null;
}

// ------------------------------------------------------------------------------------------------ building

/** The one stored form of a turn: exactly of length 1 and with w >= 0, which is the short way. One that is none (0, 0, 0, 0) is left for the check to refuse. */
function storedTurn(turn: { x: number; y: number; z: number; w: number }): { x: number; y: number; z: number; w: number } {
  if (!(Math.hypot(turn.x, turn.y, turn.z, turn.w) > 1e-6)) return turn;
  const [x, y, z, w] = normalisePlacement({ move: [0, 0, 0], turn: [turn.x, turn.y, turn.z, turn.w] }).turn;
  const sign = w < 0 ? -1 : 1;
  // A sum with 0 makes 0 of -0.
  return { x: x * sign + 0, y: y * sign + 0, z: z * sign + 0, w: w * sign + 0 };
}

/** The move as it is stored, or why it cannot be made: its target has to be there. */
function builtMove(targets: ReturnType<typeof moveTargets>, asked: NewMove, id: string): { ok: true; move: AnimationMove } | Refused {
  const time = { start: asked.start, duration: asked.duration, ...(asked.even ? { even: true as const } : {}) };
  const made = (move: AnimationMove): { ok: true; move: AnimationMove } => ({ ok: true, move });
  switch (asked.kind) {
    case "joint": {
      const joint = targets.joint(asked.joint);
      if (!joint) return refused({ reason: "not_found", kind: "joint", id: asked.joint });
      const unit = jointValueUnit(joint, asked.index);
      if (unit === undefined) return refused({ reason: "no_value", joint: asked.joint, index: asked.index });
      return made({ id, kind: "joint", joint: asked.joint, index: asked.index, unit, to: asked.to, ...time });
    }
    case "place":
      if (!targets.hasPart(asked.part)) return refused({ reason: "not_found", kind: "part", id: asked.part });
      return made({ id, kind: "place", part: asked.part, offset: { x: asked.offset.x, y: asked.offset.y, z: asked.offset.z }, turn: storedTurn(asked.turn), ...time });
    case "explode":
      return made({ id, kind: "explode", to: asked.to, ...(asked.from !== undefined ? { from: asked.from } : {}), ...time });
    case "fade":
      if (!targets.hasPart(asked.target)) return refused({ reason: "not_found", kind: "part", id: asked.target });
      return made({ id, kind: "fade", target: asked.target, hidden: asked.hidden, ...time });
    case "view":
      if (!targets.hasView(asked.view)) return refused({ reason: "not_found", kind: "view", id: asked.view });
      return made({ id, kind: "view", view: asked.view, ...time });
    case "turntable":
      return made({ id, kind: "turntable", by: asked.by, ...time });
    case "text":
      return made({ id, kind: "text", text: asked.text, ...time });
  }
}

/**
 * The animation with these moves. The first move that leads the camera keeps `camera` as the beginning; once kept it stays, and it goes with the last such move, so
 * a later first one keeps the camera of its own moment.
 */
function withMoves(animation: Animation, moves: readonly AnimationMove[], camera?: ViewPose): Animation {
  const { startView, moves: _moves, ...rest } = animation;
  const start = moves.some(movesCamera) ? (startView ?? camera) : undefined;
  return { ...rest, ...(start ? { startView: start } : {}), moves: [...moves] };
}

/** What the document check would say of this animation, asked before the commit so an edit is refused with a reason. */
function problemsOf(animation: Animation): string[] {
  const schema = animationSchemaProblems(animation, "animation");
  if (schema.length > 0) return schema;
  return [...animationEntryProblems(animation, "animation"), ...modelLimitProblems({ animations: [animation] })];
}

/** Puts the changed animation in the place of the old one, as one undo step. */
function commitChanged(store: DocumentStore, next: Animation): Refused | null {
  const problems = problemsOf(next);
  if (problems.length > 0) return refused({ reason: "invalid", problems });
  store.commit((d) => withAnimations(d, animationsOf(d).map((a) => (a.id === next.id ? next : a))));
  return null;
}

const noAnimation = (id: string): Refused => refused({ reason: "not_found", kind: "animation", id });
const noMove = (id: string): Refused => refused({ reason: "not_found", kind: "move", id });

// ------------------------------------------------------------------------------------------------ animations

/**
 * Makes an animation, empty or with its first moves, as one undo step. `camera`: the camera now, kept as the beginning when one of the moves leads the camera.
 */
export function createAnimation(store: DocumentStore, name: string, moves: readonly NewMove[] = [], camera?: ViewPose): AnimationDone {
  const doc = store.getSnapshot();
  const trimmed = name.trim();
  const bad = nameRefusal(trimmed);
  if (bad) return bad;
  if (animationsOf(doc).length >= MAX_ANIMATIONS) return refused({ reason: "too_many", what: "animations", limit: MAX_ANIMATIONS });
  const built = builtMoves(store, doc, moves, 0);
  if (!built.ok) return built;
  const animation = withMoves({ id: store.newId("z"), name: trimmed, moves: [] }, built.moves, camera);
  const problems = problemsOf(animation);
  if (problems.length > 0) return refused({ reason: "invalid", problems });
  store.commit((d) => withAnimations(d, [...animationsOf(d), animation]));
  return { ok: true, animation, changed: true };
}

/** Gives an animation another name (spaces around it are dropped). Names need not be different from each other. */
export function renameAnimation(store: DocumentStore, id: string, name: string): AnimationDone {
  const animation = animationById(store.getSnapshot(), id);
  if (!animation) return noAnimation(id);
  const trimmed = name.trim();
  const bad = nameRefusal(trimmed);
  if (bad) return bad;
  if (trimmed === animation.name) return { ok: true, animation, changed: false };
  const next: Animation = { ...animation, name: trimmed };
  return commitChanged(store, next) ?? { ok: true, animation: next, changed: true };
}

/** Puts a copy right behind the animation, with ids of its own and, unless one is given, the name with the next free number ("Aufbau" to "Aufbau 2"). */
export function duplicateAnimation(store: DocumentStore, id: string, name?: string): AnimationDone {
  const doc = store.getSnapshot();
  const list = animationsOf(doc);
  const animation = animationById(doc, id);
  if (!animation) return noAnimation(id);
  const given = name?.trim() ?? new FreeNames(" ", MAX_ANIMATION_NAME_CHARS, list.map((a) => a.name)).like(animation.name);
  const bad = nameRefusal(given);
  if (bad) return bad;
  if (list.length >= MAX_ANIMATIONS) return refused({ reason: "too_many", what: "animations", limit: MAX_ANIMATIONS });
  const copy: Animation = { ...animation, id: store.newId("z"), name: given, moves: animation.moves.map((m) => ({ ...m, id: store.newId("z") })) };
  store.commit((d) => withAnimations(d, animationsOf(d).flatMap((a) => (a.id === id ? [a, copy] : [a]))));
  return { ok: true, animation: copy, changed: true };
}

/** Deletes an animation with its moves. */
export function deleteAnimation(store: DocumentStore, id: string): AnimationDone {
  const animation = animationById(store.getSnapshot(), id);
  if (!animation) return noAnimation(id);
  store.commit((d) => withAnimations(d, animationsOf(d).filter((a) => a.id !== id)));
  return { ok: true, animation, changed: true };
}

/** Keeps this camera as the beginning of the animation, in place of the one its first camera move kept. */
export function setAnimationStartView(store: DocumentStore, id: string, camera: ViewPose): AnimationDone {
  const animation = animationById(store.getSnapshot(), id);
  if (!animation) return noAnimation(id);
  if (!animation.moves.some(movesCamera)) return refused({ reason: "no_camera_move", id });
  if (animation.startView && samePose(animation.startView, camera)) return { ok: true, animation, changed: false };
  const { startView: _old, ...rest } = animation;
  const next = withMoves({ ...rest }, animation.moves, camera);
  return commitChanged(store, next) ?? { ok: true, animation: next, changed: true };
}

// ------------------------------------------------------------------------------------------------ moves

function builtMoves(store: DocumentStore, doc: HalfCubeDocument, asked: readonly NewMove[], there: number): { ok: true; moves: AnimationMove[] } | Refused {
  if (there + asked.length > MAX_ANIMATION_MOVES) return refused({ reason: "too_many", what: "moves", limit: MAX_ANIMATION_MOVES });
  const targets = moveTargets(doc);
  const moves: AnimationMove[] = [];
  for (const one of asked) {
    const built = builtMove(targets, one, store.newId("z"));
    if (!built.ok) return built;
    moves.push(built.move);
  }
  return { ok: true, moves };
}

/** Adds moves behind the ones there are, all in one undo step (a template brings several). Gives the animation as it is then; the new moves are its last ones. */
export function addMoves(store: DocumentStore, id: string, moves: readonly NewMove[], camera?: ViewPose): AnimationDone {
  const doc = store.getSnapshot();
  const animation = animationById(doc, id);
  if (!animation) return noAnimation(id);
  if (moves.length === 0) return { ok: true, animation, changed: false };
  const built = builtMoves(store, doc, moves, animation.moves.length);
  if (!built.ok) return built;
  const next = withMoves(animation, [...animation.moves, ...built.moves], camera);
  return commitChanged(store, next) ?? { ok: true, animation: next, changed: true };
}

/** A new end for a movement that is there (a joint or the exploded view). */
export interface MoveEnd {
  readonly move: string;
  readonly to: number;
}

/**
 * New ends for movements that are there and new movements behind them, all as one undo step (what happens at one moment, like every value of a connection going back to
 * rest). Nothing different is no undo step.
 */
export function editMoves(store: DocumentStore, id: string, add: readonly NewMove[], ends: readonly MoveEnd[], camera?: ViewPose): AnimationDone {
  const doc = store.getSnapshot();
  const animation = animationById(doc, id);
  if (!animation) return noAnimation(id);
  const changed = new Map<string, AnimationMove>();
  for (const end of ends) {
    const move = animation.moves.find((m) => m.id === end.move);
    if (!move) return noMove(end.move);
    if (!OWN_FIELDS[move.kind].includes("to")) return refused({ reason: "fields", kind: move.kind, fields: ["to"] });
    changed.set(move.id, { ...move, to: end.to } as AnimationMove);
  }
  const built = builtMoves(store, doc, add, animation.moves.length);
  if (!built.ok) return built;
  const moves = [...animation.moves.map((m) => changed.get(m.id) ?? m), ...built.moves];
  if (built.moves.length === 0 && JSON.stringify(moves) === JSON.stringify(animation.moves)) return { ok: true, animation, changed: false };
  const next = withMoves(animation, moves, camera);
  return commitChanged(store, next) ?? { ok: true, animation: next, changed: true };
}

/** Puts a changed move in the place of the old one; the same move again is no undo step. */
function commitMove(store: DocumentStore, animation: Animation, move: AnimationMove, next: AnimationMove): MoveDone {
  if (JSON.stringify(next) === JSON.stringify(move)) return { ok: true, animation, move, changed: false };
  const changed: Animation = { ...animation, moves: animation.moves.map((m) => (m.id === move.id ? next : m)) };
  return commitChanged(store, changed) ?? { ok: true, animation: changed, move: next, changed: true };
}

/** Changes when a move runs, how, or where it ends. */
export function changeMove(store: DocumentStore, id: string, patch: MovePatch): MoveDone {
  const found = moveById(store.getSnapshot(), id);
  if (!found) return noMove(id);
  const { animation, move } = found;
  const named = Object.entries(patch).filter(([, value]) => value !== undefined);
  const wrong = named.map(([field]) => field).filter((field) => !TIME_FIELDS.includes(field) && !OWN_FIELDS[move.kind].includes(field));
  if (wrong.length > 0) return refused({ reason: "fields", kind: move.kind, fields: wrong });
  const next: Record<string, unknown> = { ...move, ...Object.fromEntries(named), ...(patch.turn ? { turn: storedTurn(patch.turn) } : {}) };
  // Fields that say nothing are not stored: gently is the rule, and closed at the beginning too.
  if (next["even"] === false) delete next["even"];
  if (next["from"] === null) delete next["from"];
  return commitMove(store, animation, move, next as unknown as AnimationMove);
}

/** Deletes a move. The animation stays, also without any move. */
export function deleteMove(store: DocumentStore, id: string): MoveDone {
  const found = moveById(store.getSnapshot(), id);
  if (!found) return noMove(id);
  const next = withMoves(found.animation, found.animation.moves.filter((m) => m.id !== id));
  return commitChanged(store, next) ?? { ok: true, animation: next, move: found.move, changed: true };
}

/**
 * Gives a move another target of the same sort: a joint for a joint, with a value of the same unit (`index`, or the first such value of the new joint), a part or
 * body for a part or body, a view for a view. Times and the end stay. The usual way back for a move whose target is gone.
 */
export function retargetMove(store: DocumentStore, id: string, target: string, index?: number): MoveDone {
  const doc = store.getSnapshot();
  const found = moveById(doc, id);
  if (!found) return noMove(id);
  const { animation, move } = found;
  const targets = moveTargets(doc);
  if (index !== undefined && move.kind !== "joint") return refused({ reason: "fields", kind: move.kind, fields: ["index"] });
  switch (move.kind) {
    case "joint": {
      const joint = targets.joint(target);
      if (!joint) return refused({ reason: "not_found", kind: "joint", id: target });
      if (index !== undefined && jointValueUnit(joint, index) === undefined) return refused({ reason: "no_value", joint: target, index });
      const at = index ?? VALUE_KINDS[joint.kind].findIndex((_, k) => jointValueUnit(joint, k) === move.unit);
      if (at < 0 || jointValueUnit(joint, at) !== move.unit) return refused({ reason: "other_unit", joint: target, unit: move.unit });
      return commitMove(store, animation, move, { ...move, joint: target, index: at });
    }
    case "place":
      if (!targets.hasPart(target)) return refused({ reason: "not_found", kind: "part", id: target });
      return commitMove(store, animation, move, { ...move, part: target });
    case "fade":
      if (!targets.hasPart(target)) return refused({ reason: "not_found", kind: "part", id: target });
      return commitMove(store, animation, move, { ...move, target });
    case "view":
      if (!targets.hasView(target)) return refused({ reason: "not_found", kind: "view", id: target });
      return commitMove(store, animation, move, { ...move, view: target });
    case "explode":
    case "turntable":
    case "text":
      return refused({ reason: "no_target", kind: move.kind });
  }
}
