// What a drawing asks the engine: how the views look at the model, and how the anchor of a dimension, which names a body by its id and the way to it, becomes a request
// that names it by its place in the list of the shown bodies. Pure functions.
import type { PlainViewKind } from "../document/drawings.ts";
import type { DrawingAnchor, Vec3 } from "../document/types.ts";
import type { DrawingAnchorRequest, DrawingViewRequest } from "../engine/generated/protocol.ts";
import type { ShownBody } from "./types.ts";

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const UP = v(0, 0, 1);

/** From where each kind of view looks at the model (from the model to the eye) and what is up in it. The front is where y is lowest. */
export const VIEW_DIRECTIONS: Readonly<Record<PlainViewKind, { readonly towards: Vec3; readonly up: Vec3 }>> = {
  top: { towards: UP, up: v(0, 1, 0) },
  bottom: { towards: v(0, 0, -1), up: v(0, -1, 0) },
  front: { towards: v(0, -1, 0), up: UP },
  back: { towards: v(0, 1, 0), up: UP },
  left: { towards: v(-1, 0, 0), up: UP },
  right: { towards: v(1, 0, 0), up: UP },
  pictorial: { towards: v(1, -1, 1), up: UP },
};

/** The request behind a view. Hidden and smooth edges are always asked for, so that switching them needs no new answer; the sheet leaves them out. */
export const viewRequestOf = (kind: PlainViewKind): DrawingViewRequest => ({ ...VIEW_DIRECTIONS[kind], hidden: true, smooth: true });

/** The places of the bodies of a list by body and way. Made once per list: a sheet asks thousands of times, and a list can be as long. */
const placesByList = new WeakMap<readonly ShownBody[], Map<string, number>>();

const wayKey = (body: string, path: readonly string[] | undefined): string => `${(path ?? []).join("/")}|${body}`;

function placesIn(bodies: readonly ShownBody[]): Map<string, number> {
  let places = placesByList.get(bodies);
  if (!places) {
    places = new Map();
    for (const [i, b] of bodies.entries()) if (!places.has(wayKey(b.body, b.path))) places.set(wayKey(b.body, b.path), i);
    placesByList.set(bodies, places);
  }
  return places;
}

/**
 * The place of a body (DrawingBodyRef) in the list. Without a path it names the place without occurrences, not the first one there is: a reference never moves to
 * another place. Undefined: the drawing does not show it any more.
 */
export const entryOf = (ref: { readonly body: string; readonly path?: readonly string[] | undefined }, bodies: readonly ShownBody[]): number | undefined => placesIn(bodies).get(wayKey(ref.body, ref.path));

/** The request for an anchor, or null when a body it names is not in the drawing any more: then the anchor is lost, and the engine is not asked. */
export function anchorRequestOf(anchor: DrawingAnchor, bodies: readonly ShownBody[]): DrawingAnchorRequest | null {
  if (anchor.kind === "extent") {
    if (!anchor.bodies) return { kind: "extent", axis: anchor.axis };
    const entries = anchor.bodies.map((b) => entryOf(b, bodies));
    return entries.some((e) => e === undefined) ? null : { kind: "extent", axis: anchor.axis, entries: entries as number[] };
  }
  const entry = entryOf(anchor.at, bodies);
  if (entry === undefined) return null;
  if (anchor.kind === "edge") return { kind: "edge", entry, edge: anchor.edge };
  if (anchor.kind === "vertex") return { kind: "vertex", entry, vertex: anchor.vertex };
  return { kind: "face", entry, face: anchor.face };
}
