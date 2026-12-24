// What the projection tools ("Projizieren", "Schnittmenge") pick in the 3D view while a sketch is open: a body edge, a body face or, with
// the switch "Ganzer Körper", the whole body under the pointer. The window gives the tools a BodyPicker (MainWindow wires it to the
// viewport); the mapping from a pick of the view to a projection source is a pure function here, tested in Node.
import type { ProjectionSource } from "../../../document/types.ts";
import type { BodyView } from "../../../model/editors.ts";
import type { ForeignSource } from "../../../model/sketch-foreign.ts";
import { sourceBody } from "../../../model/sketch-projections.ts";
import type { Placement } from "../../../assembly/placement.ts";
import type { SceneRef } from "../../../viewport/scene-id.ts";
import type { EntityRef } from "../../../viewport/types.ts";

/** A pick of the view as a source of a projection, and the reference the view highlights for it. */
export interface BodyPick {
  source: ProjectionSource;
  ref: EntityRef;
  /** The thing lies in another part, or in this one at another place: it can only be copied (SketchEditor.copyForeign). Null: what that part offers is no edge and no face. */
  foreign?: ForeignSource | null;
  /** Its name in the view, so only the place under the pointer is marked. */
  shown?: SceneRef;
}

/** What a projection tool may take: an edge or a face, or the whole body under the pointer. */
export type BodyPickWhat = "edgeOrFace" | "body";

/** The 3D view as the projection tools see it. Coordinates are those of Pointer (CSS px inside the view). */
export interface BodyPicker {
  /** The edge, face or body under the pointer, or null (nothing there, or a body of a preview). Things of other parts only with `others` (BodyPick.foreign). */
  pick(x: number, y: number, what: BodyPickWhat, others?: boolean): BodyPick | null;
  /** Marks a pick in the 3D view as the pointer's target (null: nothing). */
  hover(pick: BodyPick | null): void;
}

/**
 * The projection source a pick of the view stands for: an edge or a face by its persistent name (the short reference name when the engine
 * gave one), or the body itself when what is "body". Null for anything else (planes, sketches, construction geometry, corners) and for a
 * body the shown model does not have or only previews.
 */
export function bodyPickOf(ref: EntityRef, bodies: readonly BodyView[], what: BodyPickWhat): BodyPick | null {
  if (ref.kind !== "edge" && ref.kind !== "face" && ref.kind !== "body") return null;
  const body = bodies.find((b) => b.id === ref.bodyId && !b.preview);
  if (!body) return null;
  if (what === "body") return { source: { kind: "body", body: body.id }, ref: { kind: "body", bodyId: body.id } };
  if (ref.kind === "edge") {
    const edge = body.edges[ref.edgeId];
    return edge ? { source: { kind: "bodyEdge", edge: { body: body.id, edge: edge.refName ?? edge.name } }, ref } : null;
  }
  if (ref.kind === "face") {
    const face = body.faces[ref.faceId];
    return face ? { source: { kind: "bodyFace", face: { body: body.id, face: face.refName ?? face.name } }, ref } : null;
  }
  return null;
}

/** The same for a thing of another part that lies at `at` in the coordinates of the part that is sketched on. */
export function foreignPickOf(ref: EntityRef, bodies: readonly BodyView[], what: BodyPickWhat, at: Placement | undefined, shown: SceneRef): BodyPick | null {
  const pick = bodyPickOf(ref, bodies, what);
  if (!pick) return null;
  const id = sourceBody(pick.source);
  const body = bodies.find((b) => b.id === id)!;
  const name = ref.kind === "edge" ? body.edges[ref.edgeId]?.name : ref.kind === "face" ? body.faces[ref.faceId]?.name : undefined;
  const kind = ref.kind === "edge" ? "edge" : "face";
  return { ...pick, shown, foreign: what === "body" || name === undefined ? null : { body: id, kind, name, at } };
}
