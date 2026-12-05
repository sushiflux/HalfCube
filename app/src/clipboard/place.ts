// Where a pasted body goes (Ctrl+V, decisions E121 and E130). Pure arithmetic on the bounding box of the copied bodies and on what the pointer hit; no
// document, no view, no engine. The window works out the hit (a body surface under the pointer, or the pointer's line meeting the plane parallel to the
// ground), this file turns it into the move of the copy and into what the marking shows.
//
// THE RULES (the owner's recommendations of E121, laid down here):
//   - The anchor of a copy is the centre of the bounding box of the copied bodies, taken as the bodies are when they are pasted.
//   - Free space: the copy goes to the plane parallel to the ground through the anchor of the original; its anchor comes to where the pointer's line meets
//     that plane. Only X and Y change, the copy stays at the height of the original.
//   - Over a body surface: the copy goes onto that surface, moved only (never turned). Its bounding box rests on the tangent plane at the hit point with
//     the side that faces the surface, the centre of that side over the hit point (see restOffset in viewport/paste-target.ts for the tilted and curved
//     case): the centre of the box ends up on the surface normal through the hit point, as far from it as the box reaches along the normal.
import { baseOf, restOffset, type PasteTargetData } from "../viewport/paste-target.ts";
import { add, normalize, scale, sub, type Bounds, type Vec3 } from "../viewport/math.ts";

/** A bounding box as the model view stores it ({x, y, z} corners) as the viewport's bounds ([x, y, z] corners). */
export const boundsOfBox = (box: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } }): Bounds => ({
  min: [box.min.x, box.min.y, box.min.z],
  max: [box.max.x, box.max.y, box.max.z],
});

/** The box around several boxes. Throws for none (a paste always has at least one body). */
export function unionBox(boxes: readonly Bounds[]): Bounds {
  if (boxes.length === 0) throw new Error("A paste needs at least one body.");
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const b of boxes) {
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i]!, b.min[i]!);
      max[i] = Math.max(max[i]!, b.max[i]!);
    }
  }
  return { min, max };
}

/** The anchor of a copy: the centre of its bounding box. */
export const anchorOfBox = (box: Bounds): Vec3 => scale(add(box.min, box.max), 0.5);

/** The half sizes of a box along X, Y and Z. */
export const halfOfBox = (box: Bounds): Vec3 => scale(sub(box.max, box.min), 0.5);

/** Moves are written with at most this many decimals (1e-6 mm), so a placement does not carry the noise of the arithmetic into the document. */
const MOVE_DECIMALS = 1e6;
const tidy = (v: number): number => {
  const r = Math.round(v * MOVE_DECIMALS) / MOVE_DECIMALS;
  return r === 0 ? 0 : r;
};

export interface Placement {
  /** The move of the copy (mm): from the anchor of the original to where the anchor of the copy goes. */
  vector: Vec3;
  /** Where the centre of the copy's box lies after the move. */
  centre: Vec3;
  /** What the marking shows for it. */
  target: PasteTargetData;
}

/** What the pointer hit: a body surface (point and outward unit normal), or free space (the point where its line meets the plane of the original's anchor). */
export type PasteHit = { kind: "surface"; point: Vec3; normal: Vec3 } | { kind: "space"; point: Vec3 };

/** The placement of a copy whose original has this bounding box, for this hit. */
export function placeCopy(box: Bounds, hit: PasteHit): Placement {
  const anchor = anchorOfBox(box);
  const half = halfOfBox(box);
  if (hit.kind === "space") {
    // On the plane through the anchor, parallel to the ground: the height does not change, whatever the line's z (the caller intersected the plane).
    const centre: Vec3 = [hit.point[0], hit.point[1], anchor[2]];
    const vector: Vec3 = [tidy(centre[0] - anchor[0]), tidy(centre[1] - anchor[1]), 0];
    return {
      vector,
      centre,
      target: { kind: "plane", at: centre, normal: [0, 0, 1], axisU: [1, 0, 0], axisV: [0, 1, 0], halfU: half[0], halfV: half[1] },
    };
  }
  const n = normalize(hit.normal);
  const centre = add(hit.point, scale(n, restOffset(half, n)));
  const vector: Vec3 = [tidy(centre[0] - anchor[0]), tidy(centre[1] - anchor[1]), tidy(centre[2] - anchor[2])];
  const base = baseOf(half, n);
  return { vector, centre, target: { kind: "face", at: hit.point, normal: n, ...base } };
}

/** The placement for an exact target: the centre of the copy's box goes to `point`, nothing else is looked at (scripts, and the AI interface). */
export function placeCentre(box: Bounds, point: Vec3): Placement {
  const anchor = anchorOfBox(box);
  const half = halfOfBox(box);
  const vector: Vec3 = [tidy(point[0] - anchor[0]), tidy(point[1] - anchor[1]), tidy(point[2] - anchor[2])];
  return { vector, centre: point, target: { kind: "plane", at: point, normal: [0, 0, 1], axisU: [1, 0, 0], axisV: [0, 1, 0], halfU: half[0], halfV: half[1] } };
}

/** A move that moves nothing: the copy would lie exactly on its original. */
export const isNoMove = (vector: Vec3): boolean => vector[0] === 0 && vector[1] === 0 && vector[2] === 0;
