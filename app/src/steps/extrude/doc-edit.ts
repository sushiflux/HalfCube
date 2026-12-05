// Small immutable edits of the document that belong to extrusion steps (the generic ones are in model/doc-edit.ts).
import { pruneAnalyses } from "../../document/analysis-targets.ts";
import type { Body, ExtrudeFeature, HalfCubeDocument } from "../../document/types.ts";
import { appendFeature, bodyOf, findFeature, replaceFeature, withBody } from "../../model/doc-edit.ts";

export function extrudeFeature(doc: HalfCubeDocument, id: string): ExtrudeFeature | undefined {
  const f = findFeature(doc, id);
  return f && f.type === "extrude" ? f : undefined;
}

/**
 * The document with this extrusion step: replaced in place when the timeline has it, appended otherwise. A newBody step makes
 * the body `made` (its id is feature.body; the record is added when the document does not list it yet). A join step makes no body:
 * a body the step made before (it was a newBody step) leaves the document, and the analysis references to it go in the same
 * change (pruneAnalyses), the cleanup every delete of a body needs. Steps after it that still use that body are not touched; the
 * document check names them (extrusionProblems), so the caller refuses such a change instead of committing it.
 */
export function withExtrusion(doc: HalfCubeDocument, feature: ExtrudeFeature, made: Body | null): HalfCubeDocument {
  const placed = extrudeFeature(doc, feature.id) ? replaceFeature(doc, feature) : appendFeature(doc, feature);
  if (feature.operation === "newBody") {
    if (!made || made.id !== feature.body || made.createdBy !== feature.id) {
      throw new Error(`The extrusion "${feature.id}" makes the body "${feature.body}" but was given ${made ? `the body "${made.id}" of "${made.createdBy}"` : "no body record"}.`);
    }
    return bodyOf(placed, made.id) ? placed : withBody(placed, made);
  }
  const stale = placed.components.some((c) => c.bodies.some((b) => b.createdBy === feature.id));
  if (!stale) return placed;
  const without = { ...placed, components: placed.components.map((c) => ({ ...c, bodies: c.bodies.filter((b) => b.createdBy !== feature.id) })) };
  return pruneAnalyses(without).doc;
}
