// The values of the 3D curve dialog: which kind of curve it is, its sources and the definition they give and back. What belongs to another kind is
// kept while the dialog is open, so switching there and back loses nothing. Pure, run in Node.
import type { Curve3dFeature, Curve3dSurfaceRef, GeomRef } from "../../document/types.ts";

export type Curve3dDefinition = Curve3dFeature["definition"];
export type Curve3dKind = Curve3dDefinition["kind"];
/** A field that takes sources, by its name in the definition. */
export type RefField = "first" | "second" | "curves" | "faces" | "edges" | "points";
export type ProjectionDirection = "sketch" | "normal";

/** The kinds in the order of the dialog's bar (Schnitt, Projektion, Kanten, Punkte). */
export const CURVE3D_KINDS: readonly Curve3dKind[] = ["intersection", "projection", "edges", "points"];

export interface Curve3dDraft {
  kind: Curve3dKind;
  first?: Curve3dSurfaceRef;
  second?: Curve3dSurfaceRef;
  curves: readonly GeomRef[];
  faces: readonly GeomRef[];
  direction: ProjectionDirection;
  edges: readonly GeomRef[];
  points: readonly GeomRef[];
  closed: boolean;
}

export const START_DRAFT: Curve3dDraft = { kind: "intersection", curves: [], faces: [], direction: "sketch", edges: [], points: [], closed: false };

const FIELDS: Readonly<Record<Curve3dKind, readonly RefField[]>> = {
  intersection: ["first", "second"],
  projection: ["curves", "faces"],
  edges: ["edges"],
  points: ["points"],
};

/** The fields of a kind, in the order of its rows. */
export const fieldsOf = (kind: Curve3dKind): readonly RefField[] => FIELDS[kind];

/** A field that holds a list (a click adds to it) rather than one source (a click replaces it). */
export const isListField = (field: RefField): field is "curves" | "faces" | "edges" | "points" => field !== "first" && field !== "second";

/** The fewest points a curve through points takes: 2 open, 3 closed. */
export const fewestPoints = (closed: boolean): number => (closed ? 3 : 2);

/** The sources of a field as a list (one source or none for the two surfaces). */
export function refsOf(draft: Curve3dDraft, field: RefField): readonly (GeomRef | Curve3dSurfaceRef)[] {
  if (field === "first" || field === "second") {
    const one = draft[field];
    return one ? [one] : [];
  }
  return draft[field];
}

/** A field has what it needs. */
export function fieldDone(draft: Curve3dDraft, field: RefField): boolean {
  if (field === "points") return draft.points.length >= fewestPoints(draft.closed);
  return refsOf(draft, field).length > 0;
}

/** The definition of the values, or null while a source is missing. */
export function definitionOf(draft: Curve3dDraft): Curve3dDefinition | null {
  switch (draft.kind) {
    case "intersection":
      return draft.first && draft.second ? { kind: "intersection", first: draft.first, second: draft.second } : null;
    case "projection":
      return draft.curves.length > 0 && draft.faces.length > 0 ? { kind: "projection", curves: [...draft.curves], faces: [...draft.faces], direction: draft.direction } : null;
    case "edges":
      return draft.edges.length > 0 ? { kind: "edges", edges: [...draft.edges] } : null;
    case "points":
      return draft.points.length >= fewestPoints(draft.closed) ? { kind: "points", points: [...draft.points], ...(draft.closed ? { closed: true } : {}) } : null;
  }
}

/** The values a stored definition opens the dialog with. */
export function draftOf(definition: Curve3dDefinition): Curve3dDraft {
  switch (definition.kind) {
    case "intersection":
      return { ...START_DRAFT, kind: "intersection", first: definition.first, second: definition.second };
    case "projection":
      return { ...START_DRAFT, kind: "projection", curves: definition.curves, faces: definition.faces, direction: definition.direction };
    case "edges":
      return { ...START_DRAFT, kind: "edges", edges: definition.edges };
    case "points":
      return { ...START_DRAFT, kind: "points", points: definition.points, closed: definition.closed ?? false };
  }
}

/**
 * The field the next click in the view goes to: the one the user aimed at, else the first that does not have what it needs, else the last (a list
 * takes one more, a single source is replaced).
 */
export function targetOf(draft: Curve3dDraft, aimed: RefField | null): RefField {
  const fields = fieldsOf(draft.kind);
  if (aimed !== null && fields.includes(aimed)) return aimed;
  return fields.find((f) => !fieldDone(draft, f)) ?? fields[fields.length - 1]!;
}
