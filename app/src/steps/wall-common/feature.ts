// The wall step as a document value: made from the dialog's values, and put into a document. Small immutable edits only (the generic ones are in
// model/doc-edit.ts); no engine, no React. A rib or web makes no body of its own: it joins its wall into the body it names.
import type { Feature, GeomRef, HalfCubeDocument, Quantity } from "../../document/types.ts";
import { appendFeature, findFeature, replaceFeature, ROOT_COMPONENT } from "../../model/doc-edit.ts";
import { isWallFeature, type WallDirection, type WallFeature, type WallSide, type WallType } from "./spec.ts";

/** Everything a wall step is made from. */
export interface WallValues {
  id: string;
  name: string;
  curves: readonly GeomRef[];
  thickness: Quantity;
  side: WallSide;
  direction: WallDirection;
  /** Absent: the wall grows until it meets the body. */
  depth?: Quantity;
  /** The body the wall is joined to. */
  body: string;
}

/** The step for these values; `rest` carries what an existing step has besides them (its component, `suppressed`). */
export function wallFeature(type: WallType, v: WallValues, rest: Partial<Feature> = {}): WallFeature {
  return {
    component: ROOT_COMPONENT,
    ...rest,
    id: v.id,
    type,
    name: v.name,
    curves: [...v.curves],
    thickness: v.thickness,
    side: v.side,
    direction: v.direction,
    ...(v.depth ? { depth: v.depth } : {}),
    body: v.body,
  };
}

export function wallStep(doc: HalfCubeDocument, id: string): WallFeature | undefined {
  const f = findFeature(doc, id);
  return f && isWallFeature(f) ? f : undefined;
}

/** The document with this step: replaced in place when the timeline has it, appended otherwise. */
export function withWall(doc: HalfCubeDocument, feature: WallFeature): HalfCubeDocument {
  return wallStep(doc, feature.id) ? replaceFeature(doc, feature) : appendFeature(doc, feature);
}
