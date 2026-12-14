// The eye of the construction steps (planes, axes, points, coordinate systems and 3D curves, each with one eye for the whole): whether the 3D view draws and offers
// them. Pure functions on the document, tested in Node. The eyes of the browser folders "Konstruktion" and "3D-Kurven" and of each of their rows run the command
// that calls these.
import type { Feature, HalfCubeDocument } from "./types.ts";

/** The construction steps of the timeline have an eye of their own, like a sketch. */
export const CONSTRUCTION_TYPES = ["constructionPlane", "constructionAxis", "constructionPoint", "coordinateSystem", "curve3d"] as const;

export type ConstructionFeature = Extract<Feature, { type: (typeof CONSTRUCTION_TYPES)[number] }>;

export const isConstructionFeature = (f: Feature): f is ConstructionFeature => (CONSTRUCTION_TYPES as readonly string[]).includes(f.type);

/** The ids of the construction steps of the timeline, in order. */
export const constructionStepIds = (doc: Pick<HalfCubeDocument, "timeline">): string[] => doc.timeline.filter(isConstructionFeature).map((f) => f.id);

/**
 * The document with the eye of these construction steps set (`ids` null: all of them). The same document object when nothing changes, so a call that
 * changes nothing makes no undo step. Ids that name no construction step are ignored here (the command reports them).
 */
export function withConstructionVisible(doc: HalfCubeDocument, ids: readonly string[] | null, visible: boolean): HalfCubeDocument {
  const wanted = ids === null ? null : new Set(ids);
  let changed = false;
  const timeline = doc.timeline.map((f) => {
    if (!isConstructionFeature(f) || (wanted !== null && !wanted.has(f.id)) || f.visible === visible) return f;
    changed = true;
    return { ...f, visible };
  });
  return changed ? { ...doc, timeline } : doc;
}
