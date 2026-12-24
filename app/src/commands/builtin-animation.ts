// The commands of the animations: make one, rename it, copy it, delete it, keep the camera it starts with; add moves, change one, delete one, give one another
// target. Each call is one undo step (none when nothing is different), and none changes the model. The window, the templates and the AI interface run the same
// commands. An animation and a move are named by their ids ("z12"); times are whole milliseconds from the beginning of the animation.
import { MAX_ANIMATION_AMOUNT, MAX_ANIMATION_END_MS, MAX_ANIMATION_MOVE_MS, MAX_ANIMATION_MOVES, MAX_ANIMATION_NAME_CHARS, MAX_ANIMATION_TEXT_CHARS, MIN_ANIMATION_MOVE_MS } from "../document/animations.ts";
import type { ViewPose } from "../document/types.ts";
import {
  addMoves,
  changeMove,
  createAnimation,
  deleteAnimation,
  deleteMove,
  duplicateAnimation,
  editMoves,
  nextAnimationName,
  renameAnimation,
  retargetMove,
  setAnimationStartView,
  type AnimationRefusal,
  type NewMove,
} from "../model/animation-edit.ts";
import { array, boolean, nullable, number, object, oneOf, optional, string } from "./params.ts";
import { fail, failParams, type CommandContext, type CommandRegistry } from "./registry.ts";

/** Answers a refused edit; the details hold the refusal itself, so a caller with a window can say it in its own words. */
function answer(refusal: AnimationRefusal): never {
  const details = { reason: refusal.reason, refusal };
  switch (refusal.reason) {
    case "not_found":
      return fail("not_found", `The document has no ${refusal.kind === "part" ? "occurrence or body" : refusal.kind} "${refusal.id}".`, { ...details, kind: refusal.kind, id: refusal.id });
    case "name":
      return fail("refused", refusal.error === "empty" ? "The name is empty." : `The name is too long; it has at most ${refusal.limit} characters.`, details);
    case "too_many":
      return fail("refused", refusal.what === "animations" ? `The document holds ${refusal.limit} animations already, the most it can hold; delete one first.` : `An animation has at most ${refusal.limit} moves.`, details);
    case "no_value":
      return fail("refused", `The joint "${refusal.joint}" has no value ${refusal.index}.`, details);
    case "other_unit":
      return fail("refused", `The move needs ${refusal.unit === "deg" ? "an angle" : "a distance"}, which the chosen value of the joint "${refusal.joint}" is not.`, details);
    case "no_target":
      return fail("refused", `A move of the kind "${refusal.kind}" has no target to choose.`, details);
    case "fields":
      return failParams(refusal.fields.map((field) => ({ path: field, message: `A move of the kind "${refusal.kind}" has no field "${field}".`, code: "fields" })));
    case "no_camera_move":
      return fail("refused", `No move of the animation "${refusal.id}" leads the camera, so there is no camera to begin with.`, details);
    case "invalid":
      return fail("refused", refusal.problems.join(" "), details);
  }
}

const animationId = string({ minLength: 1, description: "Id of the animation (\"z12\")." });
const moveId = string({ minLength: 1, description: "Id of the move (\"z13\")." });
const animationName = (description: string) => string({ minLength: 1, description: `${description} At most ${MAX_ANIMATION_NAME_CHARS} characters.` });

const vector = (description: string) => object({ x: number(), y: number(), z: number() }, { description });
const startTime = number({ integer: true, min: 0, max: MAX_ANIMATION_END_MS, description: "When it begins, in ms from the beginning of the animation." });
const durationTime = number({ integer: true, min: MIN_ANIMATION_MOVE_MS, max: MAX_ANIMATION_MOVE_MS, description: `How long it takes, in ms. It ends at most ${MAX_ANIMATION_END_MS} ms after the beginning.` });
const evenFlag = boolean({ description: "true: at an even speed; false: it starts and stops gently." });
const amount = (description: string) => number({ min: -MAX_ANIMATION_AMOUNT, max: MAX_ANIMATION_AMOUNT, description });
const share = (description: string) => number({ min: 0, max: 1, description });
const offsetField = vector("place: how far the part is at the end from its place in the model, in mm, in the coordinates of the space it lies in.");
const turnField = object({ x: number(), y: number(), z: number(), w: number() }, { description: "place: how the part is turned at the end about its origin on top of the model, as a quaternion; it takes the short way, at most half a turn." });
const textField = string({ minLength: 1, description: `text: what is shown at the bottom of the picture, at most ${MAX_ANIMATION_TEXT_CHARS} characters.` });

const MOVE_KINDS = ["joint", "place", "explode", "fade", "view", "turntable", "text"] as const satisfies readonly NewMove["kind"][];

const newMove = object(
  {
    kind: oneOf(MOVE_KINDS, {
      description:
        "joint: a value of a joint (target, index, to); place: a part no joint moves (target, offset, turn); explode: the exploded view (to, from); fade: a part or body disappears or appears (target, hidden); view: the camera goes to a saved view (target); turntable: the camera goes around (by); text: a text at the bottom (text).",
    }),
    start: startTime,
    duration: durationTime,
    even: optional(evenFlag),
    target: optional(string({ minLength: 1, description: "What moves: id of the joint (joint), of the occurrence or body (place, fade), of the saved view (view)." })),
    index: optional(number({ integer: true, min: 0, max: 2, description: "joint: which of its values, in the order of Joint.values. Absent: the first." })),
    to: optional(amount("joint: the value at the end (mm or degrees); explode: how far open at the end, 0 to 1.")),
    from: optional(share("explode: how far open from the beginning on; only the first move of this kind in the animation uses it. Absent: closed.")),
    offset: optional(offsetField),
    turn: optional(turnField),
    hidden: optional(boolean({ description: "fade: true, it is gone at the end; false, it is there." })),
    by: optional(amount("turntable: how far around, in degrees; negative the other way.")),
    text: optional(textField),
  },
  { description: "One move. It starts from what holds when it begins; stored is only where it ends." },
);

type MoveParam = NonNullable<ReturnType<typeof newMove.parse> extends infer P ? (P extends { ok: true; value: infer V } ? V : never) : never>;

const FIELDS: Readonly<Record<NewMove["kind"], { needs: readonly (keyof MoveParam)[]; takes: readonly (keyof MoveParam)[] }>> = {
  joint: { needs: ["target", "to"], takes: ["index"] },
  place: { needs: ["target"], takes: ["offset", "turn"] },
  explode: { needs: ["to"], takes: ["from"] },
  fade: { needs: ["target", "hidden"], takes: [] },
  view: { needs: ["target"], takes: [] },
  turntable: { needs: ["by"], takes: [] },
  text: { needs: ["text"], takes: [] },
};
const COMMON: readonly (keyof MoveParam)[] = ["kind", "start", "duration", "even"];

/** The move a parameter asks for; a missing field of its kind, or one its kind does not have, is an invalid parameter that names it. */
function toMove(p: MoveParam, at: number): NewMove {
  const { needs, takes } = FIELDS[p.kind];
  const issues = [
    ...needs.filter((f) => p[f] === undefined).map((f) => ({ path: `moves.${at}.${f}`, message: `A move of the kind "${p.kind}" needs "${f}".`, code: "required" })),
    ...(Object.keys(p) as (keyof MoveParam)[])
      .filter((f) => p[f] !== undefined && !COMMON.includes(f) && !needs.includes(f) && !takes.includes(f))
      .map((f) => ({ path: `moves.${at}.${f}`, message: `A move of the kind "${p.kind}" has no field "${f}".`, code: "fields" })),
  ];
  if (issues.length > 0) return failParams(issues);
  const time = { start: p.start, duration: p.duration, ...(p.even ? { even: true } : {}) };
  switch (p.kind) {
    case "joint":
      return { kind: "joint", joint: p.target!, index: p.index ?? 0, to: p.to!, ...time };
    case "place":
      return { kind: "place", part: p.target!, offset: p.offset ?? { x: 0, y: 0, z: 0 }, turn: p.turn ?? { x: 0, y: 0, z: 0, w: 1 }, ...time };
    case "explode":
      return { kind: "explode", to: p.to!, ...(p.from !== undefined ? { from: p.from } : {}), ...time };
    case "fade":
      return { kind: "fade", target: p.target!, hidden: p.hidden!, ...time };
    case "view":
      return { kind: "view", view: p.target!, ...time };
    case "turntable":
      return { kind: "turntable", by: p.by!, ...time };
    case "text":
      return { kind: "text", text: p.text!, ...time };
  }
}

const coordinate = number({ description: "Model coordinate in mm." });
const point = () => object({ x: coordinate, y: coordinate, z: coordinate });
const camera = (description: string) =>
  object({ target: point(), eye: point(), up: point(), projection: oneOf(["perspective", "orthographic"] as const), orthoHeight: number({ min: 0, description: "Visible height of the orthographic view in mm; greater than 0." }) }, { description });
const beginning = optional(camera("The camera the animation begins with, kept when one of these moves is its first that leads the camera (view, turntable). Absent: the camera now."));

/** The camera to keep: the given one, else the one of the 3D view now; undefined when there is no view. */
const cameraNow = (ctx: CommandContext, given: ViewPose | undefined): ViewPose | undefined => given ?? ctx.workspace.camera?.getPose();

export function defineAnimationCommands(registry: CommandRegistry): void {
  registry.define({
    id: "animation.create",
    title: "commands.animation.create",
    params: object({
      name: optional(animationName("Name of the animation. Default \"Animation <n>\" with the first number that is free.")),
      moves: optional(array(newMove, { maxItems: MAX_ANIMATION_MOVES, description: "Its first moves. Default none." })),
      startView: beginning,
    }),
    run: (ctx, p) => {
      const name = p.name ?? nextAnimationName(ctx.store.getSnapshot(), "Animation");
      const result = createAnimation(ctx.store, name, (p.moves ?? []).map(toMove), cameraNow(ctx, p.startView));
      return result.ok ? { animation: result.animation } : answer(result.refusal);
    },
  });

  registry.define({
    id: "animation.rename",
    title: "commands.animation.rename",
    params: object({ id: animationId, name: animationName("The new name; spaces around it are dropped.") }),
    run: (ctx, p) => {
      const result = renameAnimation(ctx.store, p.id, p.name);
      return result.ok ? { animation: result.animation, changed: result.changed } : answer(result.refusal);
    },
  });

  registry.define({
    id: "animation.duplicate",
    title: "commands.animation.duplicate",
    params: object({ id: animationId, name: optional(animationName("Name of the copy. Default the same name with the next free number.")) }),
    run: (ctx, p) => {
      const result = duplicateAnimation(ctx.store, p.id, p.name);
      return result.ok ? { animation: result.animation } : answer(result.refusal);
    },
  });

  registry.define({
    id: "animation.delete",
    title: "commands.animation.delete",
    params: object({ id: animationId }),
    run: (ctx, p) => {
      const result = deleteAnimation(ctx.store, p.id);
      return result.ok ? { animation: result.animation } : answer(result.refusal);
    },
  });

  registry.define({
    id: "animation.setStartView",
    title: "commands.animation.setStartView",
    params: object({ id: animationId, startView: optional(camera("The camera the animation begins with from now on. Absent: the camera now.")) }),
    run: (ctx, p) => {
      const pose = cameraNow(ctx, p.startView);
      if (!pose) return fail("unavailable", "No camera was given and there is no 3D view to take it from.", { reason: "needs_camera" });
      const result = setAnimationStartView(ctx.store, p.id, pose);
      return result.ok ? { animation: result.animation, changed: result.changed } : answer(result.refusal);
    },
  });

  registry.define({
    id: "animation.addMoves",
    title: "commands.animation.addMoves",
    params: object({ id: animationId, moves: array(newMove, { minItems: 1, maxItems: MAX_ANIMATION_MOVES, description: "The moves to add, all in one undo step." }), startView: beginning }),
    run: (ctx, p) => {
      const result = addMoves(ctx.store, p.id, p.moves.map(toMove), cameraNow(ctx, p.startView));
      return result.ok ? { animation: result.animation, moves: result.animation.moves.slice(-p.moves.length) } : answer(result.refusal);
    },
  });

  registry.define({
    id: "animation.editMoves",
    title: "commands.animation.editMoves",
    params: object({
      id: animationId,
      add: optional(array(newMove, { maxItems: MAX_ANIMATION_MOVES, description: "Moves to add." })),
      ends: optional(array(object({ move: moveId, to: amount("The new value at the end (joint: mm or degrees; explode: 0 to 1).") }), { maxItems: MAX_ANIMATION_MOVES, description: "Moves that are there and get another end." })),
      startView: beginning,
    }),
    run: (ctx, p) => {
      const result = editMoves(ctx.store, p.id, (p.add ?? []).map(toMove), p.ends ?? [], cameraNow(ctx, p.startView));
      return result.ok ? { animation: result.animation, changed: result.changed } : answer(result.refusal);
    },
  });

  registry.define({
    id: "animation.changeMove",
    title: "commands.animation.changeMove",
    params: object({
      move: moveId,
      start: optional(startTime),
      duration: optional(durationTime),
      even: optional(evenFlag),
      to: optional(amount("joint: the value at the end (mm or degrees); explode: how far open at the end, 0 to 1.")),
      from: optional(nullable(share("explode: how far open from the beginning on; null: closed."))),
      offset: optional(offsetField),
      turn: optional(turnField),
      hidden: optional(boolean({ description: "fade: true, it is gone at the end; false, it is there." })),
      by: optional(amount("turntable: how far around, in degrees.")),
      text: optional(textField),
    }),
    run: (ctx, { move, ...patch }) => {
      const result = changeMove(ctx.store, move, patch);
      return result.ok ? { move: result.move, animation: result.animation.id, changed: result.changed } : answer(result.refusal);
    },
  });

  registry.define({
    id: "animation.deleteMove",
    title: "commands.animation.deleteMove",
    params: object({ move: moveId }),
    run: (ctx, p) => {
      const result = deleteMove(ctx.store, p.move);
      return result.ok ? { move: result.move, animation: result.animation.id } : answer(result.refusal);
    },
  });

  registry.define({
    id: "animation.retargetMove",
    title: "commands.animation.retargetMove",
    params: object({
      move: moveId,
      target: string({ minLength: 1, description: "Id of the new target, of the same sort as the old one: a joint, an occurrence or body, or a saved view." }),
      index: optional(number({ integer: true, min: 0, max: 2, description: "Joint only: which of its values. Absent: the first of the same unit." })),
    }),
    run: (ctx, p) => {
      const result = retargetMove(ctx.store, p.move, p.target, p.index);
      return result.ok ? { move: result.move, animation: result.animation.id, changed: result.changed } : answer(result.refusal);
    },
  });
}
