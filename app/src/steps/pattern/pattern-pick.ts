// What a click in the 3D view is for the pattern dialog: the step a face stands for (a pattern of steps), a curve of the path, and which
// direction field a picked direction goes to. Pure functions, run in Node; the wiring to the view is ui.tsx.
import { idNumber } from "../../document/id-number.ts";
import { stepOfName } from "../../document/kinds/geom-ref.ts";
import { curveElements } from "../../document/sketch-elements.ts";
import type { Feature, GeomRef } from "../../document/types.ts";
import type { BodyView } from "../../model/editors.ts";
import type { EntityRef } from "../../viewport/types.ts";
import type { PatternState } from "./pattern-command.ts";

/** Two references are the same when they name the same thing the same way. */
export const sameRef = (a: GeomRef, b: GeomRef | null): boolean => b !== null && JSON.stringify(a) === JSON.stringify(b);

/** The step types whose result a pattern of steps can copy: the steps that make a body of their own (a tool). */
const NOT_COPYABLE = new Set(["sketch", "constructionPlane", "constructionAxis", "constructionPoint", "coordinateSystem"]);

/** The step a face of the shown model stands for as an object of a pattern of steps, or null when no step that can be copied made it. */
export function stepOfFace(ref: Extract<EntityRef, { kind: "face" }>, bodies: readonly BodyView[], timeline: readonly Feature[]): string | null {
  const face = bodies.find((b) => b.id === ref.bodyId && !b.preview)?.faces[ref.faceId];
  if (!face) return null;
  const step = timeline.find((f) => f.id === stepOfName(face.refName ?? face.name));
  return step && !NOT_COPYABLE.has(step.type) ? step.id : null;
}

/** A curve of the path: a curve of a sketch (any kind of curve) or an edge of a body, by its persistent name; null for anything else. */
export function pathCurveOf(ref: EntityRef, bodies: readonly BodyView[], timeline: readonly Feature[]): GeomRef | null {
  if (ref.kind === "edge") {
    const edge = bodies.find((b) => b.id === ref.bodyId && !b.preview)?.edges[ref.edgeId];
    return edge ? { kind: "bodyEdge", edge: { body: ref.bodyId, edge: edge.refName ?? edge.name } } : null;
  }
  if (ref.kind === "sketch") {
    const step = timeline.find((f) => f.id === ref.sketchId);
    if (step?.type !== "sketch") return null;
    // The view numbers a sketch's curves by the digits of their ids (view-bridge.ts entityNumber).
    const curve = curveElements(step.sketch).find((c) => idNumber(c.id) === ref.entityId);
    return curve ? { kind: "sketchCurve", sketch: step.id, curve: curve.id } : null;
  }
  return null;
}

/** Where a direction picked in the view goes: a chosen one is taken out again, otherwise the first empty field, or the second one. */
export function directionSlot(state: Pick<PatternState, "direction1" | "direction2">, ref: GeomRef): { slot: "direction1" | "direction2"; ref: GeomRef | null } {
  if (sameRef(ref, state.direction1)) return { slot: "direction1", ref: null };
  if (sameRef(ref, state.direction2)) return { slot: "direction2", ref: null };
  return { slot: state.direction1 === null ? "direction1" : "direction2", ref };
}
