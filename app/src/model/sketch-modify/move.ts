// Moves and turns what is selected, in place: points, curves and whole patterns (the Move tool without the switch "copy"; copy.ts makes a copy
// instead). The points are put where the motion leads them and the sketch is solved from there. Constraints and dimensions to the rest of the sketch
// stay: when one of them does not hold at the target, the selection would not arrive there, and the move is refused with the list of what
// binds it (model/sketch-transform.ts, checkMotion); nothing is switched off, and nothing is put back later. A move is no step of its own, like a drag:
// it records nothing in the timeline of the sketch and a move that changes nothing commits nothing.
//
// The copies of a pattern follow their sources by the pattern's own equations; a copy that is chosen without its source is refused (the source
// decides), and so is projected geometry (fixed).
import { array, object, optional, quantity, string, vec2 } from "../../commands/params.ts";
import type { Vec2 } from "../../document/types.ts";
import type { ModifyModule } from "../sketch-modify.ts";
import { defineModifyCommand } from "../sketch-modify.ts";
import { Invalid } from "../sketch-shape.ts";
import { type Binding, bindingNames, checkMotion, chooseElements, isStill, missedArrival, movePoints, moveMotion } from "../sketch-transform.ts";

export interface MoveInput {
  /** Points, curves and patterns of the sketch to move (what a copy of a pattern is: refused). */
  ids: readonly string[];
  /** The shift after the turn, mm. */
  dx: number;
  dy: number;
  /** The turn, degrees counter-clockwise, about `pivot`. Default 0. */
  angle?: number;
  /** The point the turn is about, mm. Default the origin; the tools pass the base point they asked for. */
  pivot?: Vec2;
}

declare module "../sketch-modify.ts" {
  interface ModifyInputs {
    move: MoveInput;
  }
}

/** The shift, turn and pivot of a move or a copy as the motion they make. */
export const motionOfMove = (input: Pick<MoveInput, "dx" | "dy" | "angle" | "pivot">) => moveMotion([input.pivot?.x ?? 0, input.pivot?.y ?? 0], input.angle ?? 0, input.dx, input.dy);

/** The parameters of the commands sketch.move.modify and sketch.copy.modify. */
export const moveParams = {
  ids: array(string({ minLength: 1 }), { minItems: 1, description: "Ids of the points, curves and patterns of the open sketch to move. A copy of a pattern and projected geometry cannot be moved." }),
  dx: quantity("length", { description: "The shift along the u axis, applied after the turn. A formula is read once." }),
  dy: quantity("length", { description: "The shift along the v axis, applied after the turn. A formula is read once." }),
  angle: optional(quantity("angle", { description: "The turn, counter-clockwise, about the pivot. Default 0." })),
  pivot: optional(vec2({ description: "The point the turn is about, mm. Default the origin." })),
};

export const moveInput = (p: { ids: string[]; dx: { value: number }; dy: { value: number }; angle?: { value: number }; pivot?: Vec2 }): MoveInput => ({
  ids: p.ids,
  dx: p.dx.value,
  dy: p.dy.value,
  ...(p.angle !== undefined ? { angle: p.angle.value } : {}),
  ...(p.pivot !== undefined ? { pivot: p.pivot } : {}),
});

/** The refusal for a selection that the sketch holds back, with the names of what holds it (a dimension d3, a constraint k7). */
export const heldBack = (bound: readonly Binding[]): Invalid => {
  const names = bindingNames(bound);
  const refusal = new Invalid(`The selection cannot go there, it is held in place by: ${names}. Delete or change what holds it, or make a dimension a reference dimension.`, "moveBound", { name: names });
  refusal.ids = bound.map((b) => b.id);
  return refusal;
};

/**
 * The refusal after the solver did not leave the selection where it was put: what holds it back when the sketch has constraints or dimensions
 * that tie it, else the plain statement that the sketch does not let it go there (no names to give: only points of the selection moved).
 */
export const arrivalRefusal = (bound: readonly Binding[]): Invalid => (bound.length > 0 ? heldBack(bound) : new Invalid("The sketch does not let the selection go there.", "moveNoArrival"));

const move: ModifyModule<"move"> = {
  id: "move",
  apply(draft, input) {
    const chosen = chooseElements(draft.sketch, input.ids, "move");
    const motion = motionOfMove(input);
    if (isStill(motion)) return;
    const { bound } = checkMotion(draft.sketch, chosen, motion);
    if (bound.length > 0) throw heldBack(bound);
    movePoints(draft.sketch, chosen, motion);
  },
  // The solver is the last judge: when it did not leave the selection where it was put, something held it back, and nothing is committed.
  verify({ before, asked, solved }, input) {
    const missed = missedArrival(before, asked, solved, input.ids, "move");
    if (missed.off.length > 0) throw arrivalRefusal(missed.bound);
  },
  command: defineModifyCommand({
    params: object(moveParams, { description: "Moves and turns points, curves and patterns of the open sketch (turn about the pivot, then shift). Constraints and dimensions to the rest of the sketch stay; one that the move would break refuses it and is named." }),
    input: (p) => moveInput(p as Parameters<typeof moveInput>[0]),
  }),
};

export default move;
