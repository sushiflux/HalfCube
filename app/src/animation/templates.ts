// The ready-made movements a user puts into an animation: open and close, explode, assemble, turntable, and the single moves for a saved view, a text and fading.
// Each is a pure function of the animation and the play head: it says which moves to add and when they run, nothing else. A movement starts at the play head,
// unless what it moves is busy from there on; then it starts half a second after the last movement of those things. Null: there is no room left.
import { MAX_ANIMATION_END_MS, MAX_ANIMATION_MOVES, moveTargetKey } from "../document/animations.ts";
import type { Animation, AnimationMove, HalfCubeDocument } from "../document/types.ts";
import type { NewMove } from "../model/animation-edit.ts";
import { GRID_MS, snapMs } from "../screens/main/animation/timeline-model.ts";
import { inTime, mixNumbers, trackOf, valueAt } from "./track.ts";

/** The pause after what is already there. */
export const TEMPLATE_GAP_MS = 500;
/** Opening or closing once, and the short rest between the two. */
export const OPEN_MS = 1500;
export const OPEN_REST_MS = 500;
export const EXPLODE_MS = 2000;
export const ASSEMBLE_MS = 3000;
export const TURNTABLE_MS = 5000;
export const VIEW_MS = 1500;
export const TEXT_MS = 2500;
export const FADE_MS = 1000;
/** How far "open and close" turns a joint that has no limit. */
export const OPEN_ANGLE_DEG = 90;

export interface TemplateInput {
  readonly doc: Pick<HalfCubeDocument, "joints">;
  /** The animation the moves go into; an empty list of moves for one that is still to be made. */
  readonly animation: Pick<Animation, "moves">;
  /** Where the play head stands, ms. */
  readonly head: number;
}

export interface Insertion {
  readonly moves: readonly NewMove[];
  /** When the first of the new moves starts and the last one ends, ms. */
  readonly from: number;
  readonly to: number;
}

/**
 * The two values "open and close" goes between. With both limits set, they are the limits. Otherwise one end is where the model has the joint (`rest`), and the
 * other lies the positive way: a quarter turn, or two thirds of how long the moving part is along its way (`extent`, mm). A joint with only an upper limit above
 * `rest` opens to that limit; with its upper limit at `rest` it opens the other way.
 */
export function openStretch(limits: OpenJoint["range"], rest: number, kind: "angle" | "length", extent: number): OpenJoint["range"] {
  const lower = Number.isFinite(limits.min);
  const upper = Number.isFinite(limits.max);
  if (lower && upper) return limits;
  const amount = kind === "angle" ? OPEN_ANGLE_DEG : Math.max(1, Math.round((extent * 2) / 3));
  if (upper) return limits.max > rest ? { min: rest, max: limits.max } : { min: rest - amount, max: rest };
  return { min: rest, max: rest + amount };
}

/** A movement of a joint that "open and close" plays: its value, what it stands at at a time and the stretch it can take. */
export interface OpenJoint {
  readonly joint: string;
  readonly index: number;
  readonly at: (time: number) => number;
  readonly range: { readonly min: number; readonly max: number };
}

const endOf = (m: Pick<AnimationMove, "start" | "duration">): number => m.start + m.duration;

/** The key of the thing a new move is about, as moveTargetKey gives it for stored ones. */
export function newMoveKey(doc: Pick<HalfCubeDocument, "joints">, move: NewMove): string {
  if (move.kind === "joint") return moveTargetKey(doc, { id: "", kind: "joint", joint: move.joint, index: move.index, unit: "mm", to: 0, start: 0, duration: 0 });
  if (move.kind === "place") return `place:${move.part}`;
  if (move.kind === "fade") return `fade:${move.target}`;
  return move.kind;
}

/** Where a movement of these things starts: at the play head, or behind the last movement of one of them that runs from there on. */
export function insertStart({ doc, animation, head }: TemplateInput, keys: ReadonlySet<string>): number {
  const at = Math.max(0, snapMs(head));
  const busy = animation.moves.filter((m) => keys.has(moveTargetKey(doc, m)) && endOf(m) > at);
  if (busy.length === 0) return at;
  return Math.ceil((Math.max(...busy.map(endOf)) + TEMPLATE_GAP_MS) / GRID_MS) * GRID_MS;
}

/** Places moves that are built for a start; null when they would not fit any more. */
function placed(input: TemplateInput, keys: ReadonlySet<string>, build: (start: number) => readonly NewMove[]): Insertion | null {
  const from = insertStart(input, keys);
  const moves = build(from);
  const to = Math.max(from, ...moves.map((m) => m.start + m.duration));
  if (to > MAX_ANIMATION_END_MS || input.animation.moves.length + moves.length > MAX_ANIMATION_MOVES) return null;
  return { moves, from, to };
}

type ExplodeMove = Extract<AnimationMove, { kind: "explode" }>;

const explodeMoves = (animation: Pick<Animation, "moves">): ExplodeMove[] => animation.moves.filter((m): m is ExplodeMove => m.kind === "explode");

/** How far the exploded view is open at a time, 0 to 1. */
export function explodeAt(animation: Pick<Animation, "moves">, time: number): number {
  const moves = explodeMoves(animation);
  return valueAt(trackOf(inTime(moves)[0]?.from ?? 0, moves, (m) => m.to, mixNumbers), time);
}

/** How much of a part or body is there at a time, 0 to 1. */
export function fadeAt(animation: Pick<Animation, "moves">, target: string, time: number): number {
  const moves = animation.moves.filter((m): m is Extract<AnimationMove, { kind: "fade" }> => m.kind === "fade" && m.target === target);
  return valueAt(trackOf(1, moves, (m) => (m.hidden ? 0 : 1), mixNumbers), time);
}

/** Each joint goes to the end of its range that is farther away and comes back to where it was. Joints given together move at the same time. */
export function openAndClose(input: TemplateInput, joints: readonly OpenJoint[]): Insertion | null {
  const byKey = new Map<string, OpenJoint>();
  for (const one of joints) {
    const key = moveTargetKey(input.doc, { id: "", kind: "joint", joint: one.joint, index: one.index, unit: "mm", to: 0, start: 0, duration: 0 });
    // Linked joints are one target: moving one moves the others.
    if (!byKey.has(key)) byKey.set(key, one);
  }
  return placed(input, new Set(byKey.keys()), (start) =>
    [...byKey.values()].flatMap(({ joint, index, at, range }): NewMove[] => {
      const rest = at(start);
      const open = Math.abs(range.max - rest) >= Math.abs(range.min - rest) ? range.max : range.min;
      return [
        { kind: "joint", joint, index, to: open, start, duration: OPEN_MS },
        { kind: "joint", joint, index, to: rest, start: start + OPEN_MS + OPEN_REST_MS, duration: OPEN_MS },
      ];
    }),
  );
}

/** Opens the exploded view; when it is open already, it closes first and opens again. */
export function explodeOpen(input: TemplateInput): Insertion | null {
  return placed(input, new Set(["explode"]), (start) =>
    explodeAt(input.animation, start) > 0.5
      ? [
          { kind: "explode", to: 0, start, duration: OPEN_MS },
          { kind: "explode", to: 1, start: start + OPEN_MS + OPEN_REST_MS, duration: EXPLODE_MS },
        ]
      : [{ kind: "explode", to: 1, start, duration: EXPLODE_MS }],
  );
}

/** The parts come together: from the exploded view into the assembly. */
export function assemble(input: TemplateInput): Insertion | null {
  return placed(input, new Set(["explode"]), (start): NewMove[] => {
    if (explodeAt(input.animation, start) > 0.5) return [{ kind: "explode", to: 0, start, duration: EXPLODE_MS }];
    // Without an exploded view so far, the animation begins with the parts apart. With one, they fly out first.
    if (explodeMoves(input.animation).length === 0) return [{ kind: "explode", from: 1, to: 0, start, duration: ASSEMBLE_MS }];
    return [
      { kind: "explode", to: 1, start, duration: OPEN_MS },
      { kind: "explode", to: 0, start: start + OPEN_MS + OPEN_REST_MS, duration: EXPLODE_MS },
    ];
  });
}

export const turntable = (input: TemplateInput): Insertion | null => placed(input, new Set(["turntable"]), (start) => [{ kind: "turntable", by: 360, start, duration: TURNTABLE_MS }]);

export const toView = (input: TemplateInput, view: string): Insertion | null => placed(input, new Set(["view"]), (start) => [{ kind: "view", view, start, duration: VIEW_MS }]);

export const showText = (input: TemplateInput, text: string): Insertion | null => placed(input, new Set(["text"]), (start) => [{ kind: "text", text, start, duration: TEXT_MS }]);

/** Fades each thing out, or back in when it is gone at that time. */
export function fade(input: TemplateInput, targets: readonly string[]): Insertion | null {
  const list = [...new Set(targets)];
  return placed(input, new Set(list.map((t) => `fade:${t}`)), (start) =>
    list.map((target): NewMove => ({ kind: "fade", target, hidden: fadeAt(input.animation, target, start) >= 0.5, start, duration: FADE_MS })),
  );
}
