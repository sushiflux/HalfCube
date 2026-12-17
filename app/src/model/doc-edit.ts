// Small immutable edits of the document: every function returns a new document and shares what it did not change.
import { componentOfBody, hasComponent, ROOT_COMPONENT } from "../document/components.ts";
import type { DocumentStore } from "../document/store.ts";
import type {
  Body,
  Feature,
  HalfCubeDocument,
  PlaneRef,
  SketchData,
  SketchFeature,
} from "../document/types.ts";

/** What an editor hands on to the step it makes beside the values of its dialog: always the component, and what a step being edited has (`suppressed`). */
export type StepBase<F extends Feature = Feature> = Partial<F> & { component: string };

/** What every new step starts with: it belongs to the component that is active now. Every way to make a step takes it from here. */
export const newStepBase = (store: Pick<DocumentStore, "activeComponent">): { component: string } => ({ component: store.activeComponent });

export function findFeature(doc: HalfCubeDocument, id: string): Feature | undefined {
  return doc.timeline.find((f) => f.id === id);
}

export function sketchFeature(doc: HalfCubeDocument, id: string): SketchFeature | undefined {
  const f = findFeature(doc, id);
  return f && f.type === "sketch" ? f : undefined;
}

/** The origin plane a sketch lies on, or null for a sketch on a body face. */
export function originPlaneOf(f: SketchFeature): "xy" | "xz" | "yz" | null {
  return f.plane.kind === "originPlane" ? f.plane.plane : null;
}

export function withSketch(doc: HalfCubeDocument, id: string, sketch: SketchData): HalfCubeDocument {
  return { ...doc, timeline: doc.timeline.map((f) => (f.id === id && f.type === "sketch" ? { ...f, sketch } : f)) };
}

/** The sketch step id on another plane; its own geometry stays as it is (in sketch coordinates). */
export function withSketchPlane(doc: HalfCubeDocument, id: string, plane: PlaneRef): HalfCubeDocument {
  return { ...doc, timeline: doc.timeline.map((f) => (f.id === id && f.type === "sketch" ? { ...f, plane } : f)) };
}

/**
 * The sketch step id shown or hidden (its eye). The same document when the sketch is already so or does not exist, so a caller can
 * tell "nothing changed" by identity. Its data keeps its identity too: whatever is cached per sketch data (the areas) stays valid.
 */
export function withSketchVisible(doc: HalfCubeDocument, id: string, visible: boolean): HalfCubeDocument {
  const feature = sketchFeature(doc, id);
  if (!feature || feature.visible === visible) return doc;
  return { ...doc, timeline: doc.timeline.map((f) => (f.id === id && f.type === "sketch" ? { ...f, visible } : f)) };
}

/**
 * The place a new step goes to: the end of the timeline, or the rollback marker when the document has one (the marker stays before the step
 * it stood before, so the new step is built and everything from that step on stays rolled back). Where the marker names no step: the end.
 */
export function insertionIndex(doc: Pick<HalfCubeDocument, "timeline" | "rollbackBefore">): number {
  const at = doc.rollbackBefore === undefined ? -1 : doc.timeline.findIndex((f) => f.id === doc.rollbackBefore);
  return at < 0 ? doc.timeline.length : at;
}

/** The document with a new step at the rollback marker (at the end when there is none). */
export function appendFeature(doc: HalfCubeDocument, feature: Feature): HalfCubeDocument {
  const at = insertionIndex(doc);
  return { ...doc, timeline: [...doc.timeline.slice(0, at), feature, ...doc.timeline.slice(at)] };
}

/** Replaces the step with the same id (an edited extrusion keeps its place in the timeline). */
export function replaceFeature(doc: HalfCubeDocument, feature: Feature): HalfCubeDocument {
  return { ...doc, timeline: doc.timeline.map((f) => (f.id === feature.id ? feature : f)) };
}

/** Adds a body to the component of the step that makes it (the step is in the timeline already), or replaces the body with the same id where it lies. */
export function withBody(doc: HalfCubeDocument, body: Body): HalfCubeDocument {
  const step = findFeature(doc, body.createdBy)?.component;
  const home = componentOfBody(doc, body.id)?.id ?? (step !== undefined && hasComponent(doc, step) ? step : ROOT_COMPONENT);
  return {
    ...doc,
    components: doc.components.map((c) => {
      if (c.id !== home) return c;
      const exists = c.bodies.some((b) => b.id === body.id);
      return { ...c, bodies: exists ? c.bodies.map((b) => (b.id === body.id ? body : b)) : [...c.bodies, body] };
    }),
  };
}

export function bodyOf(doc: HalfCubeDocument, id: string): Body | undefined {
  for (const c of doc.components) for (const b of c.bodies) if (b.id === id) return b;
  return undefined;
}

/** The number a name ends with ("Skizze3" gives 3), or 0 for a name that ends with none. */
export function trailingNumber(name: string): number {
  const digits = /(\d{1,9})\s*$/.exec(name);
  return digits ? Number(digits[1]) : 0;
}

/**
 * Number for the next default name ("Skizze3"): one more than the steps of this type so far, and more than any number their names end
 * with, so a name that is still in use is not given out again after a step was deleted ("Skizze1" gone, "Skizze2" left: the next one is 3).
 */
export function nextNumber(doc: HalfCubeDocument, type: Feature["type"]): number {
  const same = doc.timeline.filter((f) => f.type === type);
  return Math.max(same.length, ...same.map((f) => trailingNumber(f.name))) + 1;
}

/** Number for the next default name of a body ("Körper3"): the same rule as nextNumber over all bodies of the document. */
export function nextBodyNumber(doc: Pick<HalfCubeDocument, "components">): number {
  const bodies = doc.components.flatMap((c) => c.bodies);
  return Math.max(bodies.length, ...bodies.map((b) => trailingNumber(b.name))) + 1;
}
