// The places of a pattern that are left out: which places a layout has, toggling one, which places a click in the view means (the copies carry their
// place in the names of their faces, `<source name>@<step>.<index1>[.<index2>]`, engine/src/features/replicate.hpp), and the copies that are
// drawn as outlines while they are left out (the "ghost" of the preview). Pure functions, run in Node; the wiring to the view is ui.tsx.
import type { BodyView } from "../../model/editors.ts";
import type { EntityRef } from "../../viewport/types.ts";
import type { PatternPlace } from "./pattern-feature.ts";

/** The two indices of a place (the second is 0 without a second direction). */
const index2Of = (p: PatternPlace): number => p.index2 ?? 0;

export const placeKey = (p: PatternPlace): string => `${p.index1}.${index2Of(p)}`;
export const samePlace = (a: PatternPlace, b: PatternPlace): boolean => a.index1 === b.index1 && index2Of(a) === index2Of(b);
/** The source's own place: never a copy, so never left out. */
export const isSourcePlace = (p: PatternPlace): boolean => p.index1 === 0 && index2Of(p) === 0;

/** The layout's places: `count1` along the first direction, `rows` along the second (1 without one). */
export interface PlaceGrid {
  count1: number;
  rows: number;
}

/** A place that is a copy of this grid: inside it, and not the source's own. */
export const isCopyPlace = (p: PatternPlace, grid: PlaceGrid): boolean => p.index1 >= 0 && p.index1 < grid.count1 && index2Of(p) >= 0 && index2Of(p) < grid.rows && !isSourcePlace(p);

/** Every place of the grid that is a copy, first direction fastest (the order the engine makes them in). */
export function copyPlaces(grid: PlaceGrid): PatternPlace[] {
  const out: PatternPlace[] = [];
  for (let j = 0; j < grid.rows; j++) for (let i = 0; i < grid.count1; i++) if (i !== 0 || j !== 0) out.push(place(i, j));
  return out;
}

/** A place as the step stores it: the second index only when it is not 0. */
export const place = (index1: number, index2 = 0): PatternPlace => (index2 ? { index1, index2 } : { index1 });

/** The places of `wanted` the grid has (each once), and those it has not (a smaller count, no second direction any more). */
export function splitPlaces(wanted: readonly PatternPlace[], grid: PlaceGrid): { live: PatternPlace[]; stale: PatternPlace[] } {
  const live: PatternPlace[] = [];
  const stale: PatternPlace[] = [];
  const seen = new Set<string>();
  for (const p of wanted) {
    if (seen.has(placeKey(p))) continue;
    seen.add(placeKey(p));
    (isCopyPlace(p, grid) ? live : stale).push(place(p.index1, index2Of(p)));
  }
  return { live, stale };
}

/** The list with this place left out, or copied again when it was left out. */
export function toggledPlace(list: readonly PatternPlace[], p: PatternPlace): PatternPlace[] {
  return list.some((q) => samePlace(q, p)) ? list.filter((q) => !samePlace(q, p)) : [...list, place(p.index1, index2Of(p))];
}

/**
 * The places that stay to copy after leaving `skipped` out, of `objects` objects; leaving out the last one would make a pattern that copies nothing
 * (the document refuses it), so the click that would do it is not taken.
 */
export function copiesLeft(grid: PlaceGrid, skipped: readonly PatternPlace[], objects: number): number {
  return Math.max(0, grid.count1 * grid.rows - 1 - skipped.length) * Math.max(1, objects);
}

/** The places the ghost step copies: exactly the places left out (so it skips every other place of the grid). */
export function ghostSkips(grid: PlaceGrid, skipped: readonly PatternPlace[]): PatternPlace[] {
  const out = new Set(skipped.map(placeKey));
  return copyPlaces(grid).filter((p) => !out.has(placeKey(p)));
}

// ------------------------------------------------------------------------------------------------ names and clicks

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The place a persistent name of a face says it is the copy of, for the step `stepId`: the copy word `<step>.<i>` or `<step>.<i>.<j>` after an `@`,
 * ended by the end of the name or one of the delimiters the engine keeps out of a word (`@`, `#`, `:`). Null for a name without the step's word (the
 * source's own faces, faces of other steps).
 */
export function placeOfName(name: string, stepId: string): PatternPlace | null {
  const m = new RegExp(`@${escaped(stepId)}\\.(\\d+)(?:\\.(\\d+))?(?=$|[@#:])`).exec(name);
  if (!m) return null;
  return place(Number(m[1]), m[2] === undefined ? 0 : Number(m[2]));
}

/** What a face of the shown model is, as far as a pattern step is concerned: a copy of its own (or of its ghost) at a place, or nothing of the kind. */
export type CopyFace = { place: PatternPlace; ghost: boolean };

/** The name a face is known by (the stable one when it has one). */
const nameOfFace = (body: BodyView, faceId: number): string | null => {
  const face = body.faces[faceId];
  return face ? (face.refName ?? face.name) : null;
};

/** The name an edge is known by (the stable one when it has one). */
const nameOfEdge = (body: BodyView, edgeId: number): string | null => {
  const edge = body.edges[edgeId];
  return edge ? (edge.refName ?? edge.name) : null;
};

/** What a click in the view can hit of a copy: a face or an edge of it (an edge near the pointer wins over the face under it). */
export type CopyHit = Extract<EntityRef, { kind: "face" | "edge" }>;

/** A face or edge of the shown model (preview bodies included) as part of a copy of the step `stepId` or of its ghost step `ghostId`; null when it is none. */
export function copyOfFace(ref: CopyHit, bodies: readonly BodyView[], stepId: string, ghostId: string | null): CopyFace | null {
  // A preview body stands in the place of the committed body with its id.
  const body = bodies.find((b) => b.id === ref.bodyId && b.preview) ?? bodies.find((b) => b.id === ref.bodyId);
  const name = body ? (ref.kind === "face" ? nameOfFace(body, ref.faceId) : nameOfEdge(body, ref.edgeId)) : null;
  if (name === null) return null;
  const own = placeOfName(name, stepId);
  if (own) return { place: own, ghost: false };
  const ghost = ghostId === null ? null : placeOfName(name, ghostId);
  return ghost ? { place: ghost, ghost: true } : null;
}

/** Every face, in the shown preview bodies, that belongs to the copy at `at` of the step `stepId`: what a hover on one face of a copy marks. */
export function facesOfCopy(at: PatternPlace, stepId: string, bodies: readonly BodyView[]): Extract<EntityRef, { kind: "face" }>[] {
  const out: Extract<EntityRef, { kind: "face" }>[] = [];
  for (const body of bodies) {
    if (!body.preview) continue;
    body.faces.forEach((_, faceId) => {
      const found = placeOfName(nameOfFace(body, faceId) ?? "", stepId);
      if (found && samePlace(found, at)) out.push({ kind: "face", bodyId: body.id, faceId });
    });
  }
  return out;
}
