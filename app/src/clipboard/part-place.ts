// Where a part that is put in once more goes: at the pointer by the rules of a pasted body (place.ts), or beside the original. It is moved only and keeps the turn
// of the place that was copied. Pure arithmetic on the document and on the box of the part; the result is the placement in the coordinates of the component it goes
// into, which is what the document stores, and what the marking in the view shows.
import { composePlacements, IDENTITY_PLACEMENT, relativePlacement, type Placement } from "../assembly/placement.ts";
import { placedBox } from "../assembly/placed-bodies.ts";
import { activePlaceOf } from "../document/active-place.ts";
import { componentOf, isWithin, parentOf, ROOT_COMPONENT } from "../document/components.ts";
import { expandPlaces, hasOwnSpace, occurrencesOf, placesByComponent } from "../document/occurrences.ts";
import type { HalfCubeDocument } from "../document/types.ts";
import type { BoundingBox } from "../engine/generated/protocol.ts";
import type { Vec3 } from "../viewport/math.ts";
import type { PasteTargetData } from "../viewport/paste-target.ts";
import { boundsOfBox, placeCentre, placeCopy, type PasteHit } from "./place.ts";

type Tree = Pick<HalfCubeDocument, "components" | "occurrences">;

/** The component a part goes into, and the place of that one the numbers are meant at. */
export interface PartHome {
  in: string;
  path: string;
}

/** The place around a place: "i7" for "i7/i3", "" for "i7". */
const around = (path: string): string => path.split("/").slice(0, -1).join("/");

/** Where one more of a part goes: into the active component, or, while the part itself or something in it is active, to where the part lies. */
export function homeFor(doc: Tree, component: string, from: string, active: PartHome): PartHome {
  if (!isWithin(doc, component, active.in)) return active;
  return besideHome(doc, component, from);
}

/** What a part lies in at the place `from`. */
export function besideHome(doc: Tree, component: string, from: string): PartHome {
  const path = activePlaceOf(doc, component, from);
  if (hasOwnSpace(doc, component)) {
    const occurrence = occurrencesOf(doc).find((o) => o.id === path.split("/").at(-1));
    return { in: occurrence?.in ?? ROOT_COMPONENT, path: around(path) };
  }
  const c = componentOf(doc, component);
  return { in: (c && parentOf(doc, c)) ?? ROOT_COMPONENT, path };
}

/** Where the place with this path lies in the document. */
const worldAt = (doc: Tree, path: string): Placement => (path === "" ? IDENTITY_PLACEMENT : (expandPlaces(doc).find((p) => p.path === path)?.at ?? IDENTITY_PLACEMENT));

/** The free room between a part and the one put beside it: a quarter of its width, between these two (mm). */
const GAP_MIN = 5;
const GAP_MAX = 50;

export type PartTarget =
  /** What the pointer hit. */
  | PasteHit
  /** The centre of its box comes exactly here. */
  | { kind: "centre"; point: Vec3 }
  | { kind: "beside" };

export interface PartPlace {
  /** Where it lies in the component it goes into. */
  placement: Placement;
  /** How far it is from the place that was copied, in the document. */
  vector: Vec3;
  target: PasteTargetData;
}

export interface PartAsked {
  component: string;
  /** The place that was copied. */
  from: string;
  /** The box of the part in its own coordinates; null for an empty one, which then counts as a point. */
  box: BoundingBox | null;
  home: PartHome;
  to: PartTarget;
}

export const EMPTY_BOX: BoundingBox = { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };

/** The box of a part at the place that was copied, along the axes of the document; the pointer's plane for free space goes through its middle. */
export const copiedBox = (doc: Tree, component: string, from: string, box: BoundingBox | null): BoundingBox => placedBox(box ?? EMPTY_BOX, worldAt(doc, activePlaceOf(doc, component, from)));

export function placePart(doc: Tree, { component, from, box, home, to }: PartAsked): PartPlace {
  const path = activePlaceOf(doc, component, from);
  const original = worldAt(doc, path);
  const bounds = boundsOfBox(placedBox(box ?? EMPTY_BOX, original));
  const centre: Vec3 = [(bounds.min[0] + bounds.max[0]) / 2, (bounds.min[1] + bounds.max[1]) / 2, (bounds.min[2] + bounds.max[2]) / 2];
  const result =
    to.kind === "beside" ? placeCentre(bounds, besideOf(doc, component, original, centre, bounds.max[0] - bounds.min[0])) : to.kind === "centre" ? placeCentre(bounds, to.point) : placeCopy(bounds, to);
  const { vector, target } = result;
  const wanted: Placement = { move: [original.move[0] + vector[0], original.move[1] + vector[1], original.move[2] + vector[2]], turn: original.turn };
  return { placement: relativePlacement(worldAt(doc, home.path), wanted), vector, target };
}

/** The first place beside the original, to the right, that lies over none of the equal parts. */
function besideOf(doc: Tree, component: string, original: Placement, centre: Vec3, width: number): Vec3 {
  const step = width + Math.min(GAP_MAX, Math.max(GAP_MIN, width / 4));
  const taken = (placesByComponent(doc).get(component) ?? []).map((p) => p.at.move);
  const free = (k: number): boolean => taken.every((m) => Math.hypot(m[0] - original.move[0] - k * step, m[1] - original.move[1], m[2] - original.move[2]) > width - 1e-6);
  let k = 1;
  while (!free(k)) k++;
  return [centre[0] + k * step, centre[1], centre[2]];
}

/** A placement given in the coordinates of the component it lies in, in those of the document (for a caller that draws it). */
export const inDocument = (doc: Tree, home: PartHome, placement: Placement): Placement => composePlacements(worldAt(doc, home.path), placement);
