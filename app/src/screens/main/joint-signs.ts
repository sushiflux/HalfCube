// Where the signs of the connections stand in the view: at the point of the side the other one sits on (side a), with its axis, in the coordinates of the
// document, at the place the view works in. Pure, tested in Node.
import type { JointState } from "../../assembly/apply-joints.ts";
import type { Vec3 } from "../../viewport/math.ts";
import type { JointFrames } from "../../assembly/joint-frames.ts";
import { applyDirection, applyPlacement, type Placement } from "../../assembly/placement.ts";
import { activePlaceOf } from "../../document/active-place.ts";
import { jointsOf, spaceLookup } from "../../document/joints.ts";
import { expandPlaces } from "../../document/occurrences.ts";
import type { HalfCubeDocument, Joint } from "../../document/types.ts";
import { jointTroubleOf, type JointTrouble } from "./tree-model.ts";

export interface JointSign {
  readonly id: string;
  readonly name: string;
  readonly kind: Joint["kind"];
  /** The component whose folder holds it. */
  readonly component: string;
  /** The place of its space the sign is drawn at ("" at the top). */
  readonly place: string;
  readonly trouble?: JointTrouble;
  /** Switched off: it holds nothing, so its sign is drawn faint. */
  readonly suppressed?: true;
  /** The point and its axes in the coordinates of the document. */
  readonly origin: Vec3;
  readonly z: Vec3;
  readonly x: Vec3;
}

/**
 * The signs of the connections the view shows. `doc` is the document the view draws (the parts where their connections put them), `frames` the frames of the sides
 * from the last time the connections were followed, `place` the place the active component is worked at: a space that is there several times shows its signs at
 * the place on the way to it, else at its first. A connection whose two sides are both lost, whose part is hidden or whose own eye is off has no sign.
 */
export function jointSigns(doc: HalfCubeDocument, frames: ReadonlyMap<string, JointFrames>, states: ReadonlyMap<string, JointState>, place: string): JointSign[] {
  const list = jointsOf(doc);
  if (list.length === 0 || frames.size === 0) return [];
  const spaceOf = spaceLookup(doc);
  const places = new Map(expandPlaces(doc).map((p) => [p.path, p]));
  const out: JointSign[] = [];
  for (const j of list) {
    // The eye of a connection hides only its sign.
    if (j.hidden) continue;
    const f = frames.get(j.id);
    if (!f) continue;
    const space = spaceOf(j.in);
    if (space === undefined) continue;
    const spacePath = activePlaceOf(doc, space, place);
    // The sign stands on the point the other part comes to; when that one is lost, on the other point.
    const side = f.a.state === "ok" ? ("a" as const) : f.b.state === "ok" ? ("b" as const) : null;
    if (side === null) continue;
    const frame = f[side];
    if (frame.state !== "ok") continue;
    const part = j[side].path[0];
    const path = part === undefined ? spacePath : spacePath === "" ? part : `${spacePath}/${part}`;
    const at = places.get(path);
    if (!at || at.hidden) continue;
    const placement: Placement = at.at;
    const trouble = jointTroubleOf(states.get(j.id));
    out.push({
      id: j.id,
      name: j.name,
      kind: j.kind,
      component: j.in,
      place: spacePath,
      ...(trouble ? { trouble } : {}),
      ...(j.suppressed ? { suppressed: true as const } : {}),
      origin: applyPlacement(placement, frame.frame.origin),
      z: applyDirection(placement, frame.frame.z),
      x: applyDirection(placement, frame.frame.x),
    });
  }
  return out;
}
