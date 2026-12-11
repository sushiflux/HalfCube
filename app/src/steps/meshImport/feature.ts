// The step "insert mesh" as a document value: made from the dialog's values, and put into a document together with its body record. Small immutable edits
// only; no engine, no React.
import type { Body, Feature, HalfCubeDocument, MeshImportFeature, MeshPlacement, Quantity } from "../../document/types.ts";
import { appendFeature, bodyOf, findFeature, replaceFeature, ROOT_COMPONENT, withBody } from "../../model/doc-edit.ts";
import { isMeshImportFeature, type MeshUnit } from "./spec.ts";

/** The values of a step, as the dialog and the commands set them. */
export interface MeshDraft {
  checksum: string;
  format: MeshImportFeature["format"];
  unit: MeshUnit;
  placement: MeshPlacement;
}

const same = (q: Quantity): Quantity => ({ value: q.value, unit: q.unit, ...(q.expression !== undefined ? { expression: q.expression } : {}) });

/** The step for these values; `rest` carries what the step has besides them when it is an edit (its component, `suppressed`). */
export function meshImportFeature(v: MeshDraft & { id: string; name: string; body: string }, rest: Partial<Feature> = {}): MeshImportFeature {
  const { x, y, z } = v.placement;
  return {
    component: ROOT_COMPONENT,
    ...rest,
    id: v.id,
    type: "meshImport",
    name: v.name,
    checksum: v.checksum,
    format: v.format,
    unit: v.unit,
    placement: { x: same(x), y: same(y), z: same(z) },
    body: v.body,
  };
}

export function meshImportStep(doc: Pick<HalfCubeDocument, "timeline">, id: string): MeshImportFeature | undefined {
  const f = findFeature(doc as HalfCubeDocument, id);
  return f && isMeshImportFeature(f) ? f : undefined;
}

/** The document with this step: replaced in place when the timeline has it, otherwise appended with its body. */
export function withMeshImport(doc: HalfCubeDocument, feature: MeshImportFeature, body: Body): HalfCubeDocument {
  const placed = meshImportStep(doc, feature.id) ? replaceFeature(doc, feature) : appendFeature(doc, feature);
  return bodyOf(placed, body.id) ? placed : withBody(placed, body);
}
