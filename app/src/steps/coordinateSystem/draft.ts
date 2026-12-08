// The values of the coordinate system dialog: which way it is made, its references and its directions, the definition they give and back. Both
// ways share the origin; what belongs to the other way is kept while the dialog is open, so switching there and back loses nothing. Pure, run in Node.
import type { GeomWant } from "../../document/kinds/types.ts";
import type { CoordinateSystemFeature, GeomRef } from "../../document/types.ts";

export type CoordinateSystemDefinition = CoordinateSystemFeature["definition"];
export type CoordinateSystemWay = CoordinateSystemDefinition["kind"];
/** A field that takes a reference, by its name in the definition. */
export type RefField = "origin" | "xAxis" | "secondAxis" | "xPoint" | "planePoint";

export const COORDINATE_SYSTEM_WAYS: readonly CoordinateSystemWay[] = ["axes", "threePoints"];

export interface CoordinateSystemDraft {
  way: CoordinateSystemWay;
  refs: Partial<Record<RefField, GeomRef>>;
  /** Which axis the second one gives (only with two axes). */
  second: "y" | "z";
  flipX: boolean;
  flipSecond: boolean;
}

export const START_DRAFT: CoordinateSystemDraft = { way: "axes", refs: {}, second: "y", flipX: false, flipSecond: false };

const FIELDS: Readonly<Record<CoordinateSystemWay, readonly RefField[]>> = {
  axes: ["origin", "xAxis", "secondAxis"],
  threePoints: ["origin", "xPoint", "planePoint"],
};

/** The references a way needs, in the order of its fields. */
export const fieldsOf = (way: CoordinateSystemWay): readonly RefField[] => FIELDS[way];

/** What a field takes: the two axes an axis, everything else a point. */
export const wantOf = (field: RefField): Extract<GeomWant, "axis" | "point"> => (field === "xAxis" || field === "secondAxis" ? "axis" : "point");

/** The definition of the values, or null while a reference is missing. A direction that is not turned round is not written. */
export function definitionOf(draft: CoordinateSystemDraft): CoordinateSystemDefinition | null {
  const { origin, xAxis, secondAxis, xPoint, planePoint } = draft.refs;
  if (!origin) return null;
  if (draft.way === "threePoints") return xPoint && planePoint ? { kind: "threePoints", origin, xPoint, planePoint } : null;
  if (!xAxis || !secondAxis) return null;
  return { kind: "axes", origin, xAxis, second: draft.second, secondAxis, ...(draft.flipX ? { flipX: true } : {}), ...(draft.flipSecond ? { flipSecond: true } : {}) };
}

/** The values a stored definition opens the dialog with. */
export function draftOf(definition: CoordinateSystemDefinition): CoordinateSystemDraft {
  if (definition.kind === "threePoints") {
    return { ...START_DRAFT, way: "threePoints", refs: { origin: definition.origin, xPoint: definition.xPoint, planePoint: definition.planePoint } };
  }
  return {
    way: "axes",
    refs: { origin: definition.origin, xAxis: definition.xAxis, secondAxis: definition.secondAxis },
    second: definition.second,
    flipX: definition.flipX ?? false,
    flipSecond: definition.flipSecond ?? false,
  };
}

/** The field the next click in the view goes to: the one the user aimed at, else the first that is empty, else the last (another click replaces it). */
export function targetOf(draft: CoordinateSystemDraft, aimed: RefField | null): RefField {
  const fields = fieldsOf(draft.way);
  if (aimed !== null && fields.includes(aimed)) return aimed;
  return fields.find((f) => !draft.refs[f]) ?? fields[fields.length - 1]!;
}
