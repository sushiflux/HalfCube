// What a click in the 3D view is for the move and the align dialog: a body, or the geometry a field takes (an axis, a point, a plane). Pure functions, run
// in Node; the wiring to the view is in ui.tsx of each step.
//
// A face is both: it belongs to a body (an object) and it is a plane or a round surface (geometry). The dialogs have no "active field" the user must set
// first, so the rule is the order a move is made in: while no body is chosen a click on a face chooses its body; then the next missing geometry is what
// the clicks fill, and a field the user clicked on (its button) is the one the next click goes to. Shift always chooses a body, so a second body can be
// added at any time. Everything is turned into the reference the step stores AT ONCE, while the view still shows the model it was made in (the view's
// numbers name another face after the next rebuild).
import type { GeomRef } from "../../document/types.ts";
import type { GeomWant } from "../../document/kinds/types.ts";
import { datumPick, type DatumPickWorld } from "../construction-common/pick.ts";
import type { EntityRef } from "../../viewport/types.ts";
import type { MoveKind } from "./spec.ts";

/** What a click can fill: the bodies, the axis of a turn, the two points of a move from point to point (and of an align: its "from" and "to"). */
export type PickTarget = "objects" | "axis" | "from" | "to";

/** Why a click changed nothing. */
export type PickRefusal =
  /** The target takes bodies and this is no body or face of one. */
  | "objectNeeded"
  /** The target takes an axis (a line, a straight edge, a round face, a construction axis) and this is none. */
  | "axisWrongKind"
  /** The target takes a point (a corner, a construction point, a sketch point, the origin) and this is none. */
  | "pointWrongKind"
  /** The align's "to" takes a geometry of the kind "from" is (a plane for a plane, ...) and this is another. */
  | "kindMismatch"
  /** Something the pick cannot turn into a reference (a face or an edge the shown model does not have any more). */
  | "unknown";

export type PickResult = { kind: "object"; body: string } | { kind: "geom"; target: Exclude<PickTarget, "objects">; geom: GeomRef } | { kind: "refused"; why: PickRefusal };

/** The targets of a kind of move in the order they are filled. */
export function targetsOf(kind: MoveKind): readonly PickTarget[] {
  switch (kind) {
    case "rotate":
      return ["objects", "axis"];
    case "pointToPoint":
      return ["objects", "from", "to"];
    case "translate":
    case "free":
      return ["objects"];
  }
}

/** The part of a dialog's state the pick depends on. */
export interface PickState {
  kind: MoveKind;
  objects: readonly string[];
  axis: GeomRef | null;
  from: GeomRef | null;
  to: GeomRef | null;
  active: PickTarget | null;
}

/** The first thing the kind still lacks, or null when everything is chosen. */
export function missingTarget(state: Omit<PickState, "active">): PickTarget | null {
  const has: Record<PickTarget, boolean> = { objects: state.objects.length > 0, axis: state.axis !== null, from: state.from !== null, to: state.to !== null };
  return targetsOf(state.kind).find((t) => !has[t]) ?? null;
}

/** What the next click fills: the field the user activated if it belongs to the kind, else the first thing still missing, else the bodies. */
export function pickTargetOf(state: PickState): PickTarget {
  if (state.active && targetsOf(state.kind).includes(state.active)) return state.active;
  return missingTarget(state) ?? "objects";
}

/** Whether two references are the same one (a second click on a chosen reference takes it out again). */
export const sameGeom = (a: GeomRef, b: GeomRef | null): boolean => b !== null && JSON.stringify(a) === JSON.stringify(b);

const bodyOfFace = (ref: EntityRef): string | null => (ref.kind === "face" || ref.kind === "body" ? ref.bodyId : null);

/** What a pick of the view is for a move (the targets of `pickTargetOf`). */
export function moveClick(ref: EntityRef, target: PickTarget, shift: boolean, world: DatumPickWorld): PickResult {
  const body = bodyOfFace(ref);
  if (target === "objects" || shift) return body !== null ? { kind: "object", body } : { kind: "refused", why: "objectNeeded" };
  const found = datumPick(ref, world);
  if (target === "axis") {
    if ("asAxis" in found && found.asAxis) return { kind: "geom", target, geom: found.asAxis };
    // A flat face is no axis but it is a body: the click chooses the body (the bodies stay changeable while the axis is asked for).
    return body !== null ? { kind: "object", body } : { kind: "refused", why: "axisWrongKind" };
  }
  if ("asPoint" in found && found.asPoint) return { kind: "geom", target, geom: found.asPoint };
  return body !== null ? { kind: "object", body } : { kind: "refused", why: "pointWrongKind" };
}

/** The kind of geometry an align moves: told by its "from". */
export type AlignKindOfGeom = GeomWant;

/**
 * What a pick of the view is for an align. "from" takes a plane (a flat face, an origin plane, a construction plane), an axis (a straight edge, a sketch
 * line, an origin or construction axis) or a point (a corner, a construction point, a sketch point, the origin); a round face is no axis here (an
 * align takes a face as a plane only). "to" takes the same kind as "from" (`want`); with no "from" yet the bodies are asked for first.
 */
export function alignClick(ref: EntityRef, target: Exclude<PickTarget, "axis">, want: AlignKindOfGeom | null, shift: boolean, world: DatumPickWorld): PickResult {
  const body = bodyOfFace(ref);
  if (target === "objects" || shift) return body !== null ? { kind: "object", body } : { kind: "refused", why: "objectNeeded" };
  const found = datumPick(ref, world);
  if ("refusal" in found) return { kind: "refused", why: "unknown" };
  // The reading the pick gives, as the kind of geometry an align can use it as.
  const reading: { want: AlignKindOfGeom; geom: GeomRef } | null =
    found.asPlane ? { want: "plane", geom: found.asPlane }
    : found.asPoint ? { want: "point", geom: found.asPoint }
    // A round face names an axis with a body face reference; an align reads a body face as a plane, so it is no axis of an align.
    : found.asAxis && found.asAxis.kind !== "bodyFace" ? { want: "axis", geom: found.asAxis }
    : null;
  if (!reading) return body !== null ? { kind: "object", body } : { kind: "refused", why: "unknown" };
  if (target === "from") return { kind: "geom", target, geom: reading.geom };
  if (want !== null && reading.want !== want) return { kind: "refused", why: "kindMismatch" };
  return { kind: "geom", target, geom: reading.geom };
}

/** The kinds of entity the view offers while a target of a move is asked for (the filters of the view are switched on for these). A face is always offered: it chooses a body. */
export function moveViewKinds(target: PickTarget): EntityRef["kind"][] {
  switch (target) {
    case "objects":
      return ["face"];
    case "axis":
      return ["face", "edge", "sketch", "construction"];
    case "from":
    case "to":
      return ["face", "vertex", "construction", "sketchPoint"];
  }
}

/** The same for an align: its "from" takes every kind of geometry, its "to" the kind "from" is (all of them while "from" is not chosen). */
export function alignViewKinds(target: Exclude<PickTarget, "axis">, want: AlignKindOfGeom | null): EntityRef["kind"][] {
  if (target === "objects") return ["face"];
  if (target === "to") {
    if (want === "plane") return ["face", "plane", "construction"];
    if (want === "axis") return ["face", "edge", "sketch", "construction"];
    if (want === "point") return ["face", "vertex", "construction", "sketchPoint"];
  }
  return ["face", "plane", "edge", "vertex", "sketch", "construction", "sketchPoint"];
}
