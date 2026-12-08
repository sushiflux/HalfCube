// What a click in the 3D view is for a field of the coordinate system dialog: as a point (a corner, the centre of a round edge, a sketch point, a
// construction point, the origin) or as an axis (a straight edge, a round face, a sketch line, a construction axis, an origin axis), turned at once
// into the reference the step stores. A part of an earlier coordinate system serves both. Pure functions, run in Node.
import type { GeomRef } from "../../document/types.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { entitiesOf } from "../construction-common/methods.ts";
import { datumPick, type DatumPickWorld } from "../construction-common/pick.ts";

export type FieldWant = "axis" | "point";

/** A construction step that takes one thing of this kind reads a click the same way: a point in a centre, a plane through two lines. */
const READ_AS = { point: "at", axis: "twoLines" } as const;

/** The kinds of thing the view offers for a field. */
export const viewKindsOf = (want: FieldWant): EntityRef["kind"][] => entitiesOf(READ_AS[want]);

/** The reference a click stands for in a field that takes `want`; null when it can be no such thing. */
export function pickedRef(ref: EntityRef, want: FieldWant, world: DatumPickWorld): GeomRef | null {
  const found = datumPick(ref, world, READ_AS[want]);
  if ("refusal" in found) return null;
  return (want === "point" ? found.asPoint : found.asAxis) ?? null;
}
