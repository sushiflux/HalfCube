// Small immutable edits of the document: every function returns a new document and shares what it did not change.
import { pruneAnalyses } from "../document/analysis-targets.ts";
import type {
  Body,
  ExtrudeFeature,
  Feature,
  OriginPlane,
  HalfCubeDocument,
  SketchData,
  SketchFeature,
} from "../document/types.ts";

export const ROOT_COMPONENT = "root";

export function findFeature(doc: HalfCubeDocument, id: string): Feature | undefined {
  return doc.timeline.find((f) => f.id === id);
}

export function sketchFeature(doc: HalfCubeDocument, id: string): SketchFeature | undefined {
  const f = findFeature(doc, id);
  return f && f.type === "sketch" ? f : undefined;
}

export function extrudeFeature(doc: HalfCubeDocument, id: string): ExtrudeFeature | undefined {
  const f = findFeature(doc, id);
  return f && f.type === "extrude" ? f : undefined;
}

export function planeOf(f: SketchFeature): OriginPlane {
  return f.plane.plane;
}

export function withSketch(doc: HalfCubeDocument, id: string, sketch: SketchData): HalfCubeDocument {
  return { ...doc, timeline: doc.timeline.map((f) => (f.id === id && f.type === "sketch" ? { ...f, sketch } : f)) };
}

export function appendFeature(doc: HalfCubeDocument, feature: Feature): HalfCubeDocument {
  return { ...doc, timeline: [...doc.timeline, feature] };
}

/** Replaces the step with the same id (an edited extrusion keeps its place in the timeline). */
export function replaceFeature(doc: HalfCubeDocument, feature: Feature): HalfCubeDocument {
  return { ...doc, timeline: doc.timeline.map((f) => (f.id === feature.id ? feature : f)) };
}

/** Adds a body to the root component, or replaces the body with the same id. */
export function withBody(doc: HalfCubeDocument, body: Body): HalfCubeDocument {
  return {
    ...doc,
    components: doc.components.map((c) => {
      if (c.id !== ROOT_COMPONENT) return c;
      const exists = c.bodies.some((b) => b.id === body.id);
      return { ...c, bodies: exists ? c.bodies.map((b) => (b.id === body.id ? body : b)) : [...c.bodies, body] };
    }),
  };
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

export function bodyOf(doc: HalfCubeDocument, id: string): Body | undefined {
  for (const c of doc.components) for (const b of c.bodies) if (b.id === id) return b;
  return undefined;
}

/** Number for the next default name ("Skizze3"): one more than the steps of this type so far. */
export function nextNumber(doc: HalfCubeDocument, type: Feature["type"]): number {
  return doc.timeline.filter((f) => f.type === type).length + 1;
}
