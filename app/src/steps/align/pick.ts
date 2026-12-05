// What the next click of the align dialog fills: the bodies, what is aligned ("from") or where it goes ("to"). The same rule as the move dialog's
// (steps/move/pick.ts): the field the user clicked if there is one, else the first thing still missing, else the bodies. What a click on a thing of the
// view is for the field is `alignClick` there (a face is a plane, never an axis, for an align).
import type { GeomRef } from "../../document/types.ts";
import type { PickTarget } from "../move/pick.ts";

/** What an align's clicks can fill. */
export type AlignTarget = Exclude<PickTarget, "axis">;

export interface AlignPickState {
  objects: readonly string[];
  from: GeomRef | null;
  to: GeomRef | null;
  active: AlignTarget | null;
}

/** The first thing the dialog still lacks, or null when everything is chosen. */
export function alignMissing(state: Omit<AlignPickState, "active">): AlignTarget | null {
  if (state.objects.length === 0) return "objects";
  if (state.from === null) return "from";
  if (state.to === null) return "to";
  return null;
}

export const alignTargetOf = (state: AlignPickState): AlignTarget => state.active ?? alignMissing(state) ?? "objects";
