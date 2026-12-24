// THE ADAPTER between the placed bodies of the computing side (placed-bodies.ts: a body id and the way to a place) and the 3D view, which names the same thing by a
// scene id (viewport/scene-id.ts) and speaks to the rest of the program in the ids of the document (viewport/document-view.ts). Everything that has to know
// both goes through this file; nothing else of the analyses and the measure tool knows how the view names a place.
//
//   - What is drawn for a body at one place (an overlap, a mark, the bodies of a cut) is given to the view under the scene id and in the coordinates of the document.
//     The view puts what has the id of the document at every place of it; a scene id is at one place already, so it stays as it is.
//   - A click comes back without its place; while the view tells of it, it knows which place was clicked.
import type { DocumentView } from "../viewport/document-view.ts";
import { sceneIdOf, sceneRefOf } from "../viewport/scene-id.ts";
import type { EntityRef, Viewport } from "../viewport/types.ts";
import type { PlacedBody } from "./placed-bodies.ts";

/** The id the view draws a body at a place under. */
export const shownId = ({ body, path }: Pick<PlacedBody, "body" | "path">): string => sceneIdOf(body, path) as unknown as string;

/** A thing at a place as the view marks it there, and at no other place. */
export const shownRef = (ref: EntityRef, path: string): EntityRef => sceneRefOf(ref, path) as unknown as EntityRef;

/** The place of the thing the view is telling of at this moment; "" in the space of the document, and for a view that knows no places. The origin is the one of the part that is worked on. */
export function pathOfClick(viewport: Viewport, ref: EntityRef): string {
  return (viewport as Partial<DocumentView>).placeOf?.(ref) ?? "";
}
