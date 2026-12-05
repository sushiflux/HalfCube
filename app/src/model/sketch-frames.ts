// Where a sketch lies, as the model knows it. A sketch on an origin plane always has its fixed frame. A sketch on a body face has
// the frame and the projected geometry (the edges of the face as fixed geometry) that the engine worked out at the last rebuild
// (StepStatus.frame and .projected); the engine keeps nothing between commands, so every sketch.solve of such a sketch carries both
// unchanged. A face sketch whose face was not found, is not planar or comes from a failed step has neither: it cannot be opened or
// solved until its plane is chosen again. Pure functions, tested in Node.
import type { PlaneFrame, Problem, ProjectedGeometry, StepStatus } from "../engine/generated/protocol.ts";
import type { OriginPlane, SketchFeature } from "../document/types.ts";
import { isOriginPlane, planeNeedsFrame, planeRefs } from "../document/sketch-plane.ts";

/** The frames of the origin planes, as the engine answers them (normal = u x v). */
const ORIGIN_FRAMES: Readonly<Record<OriginPlane, PlaneFrame>> = {
  xy: { origin: { x: 0, y: 0, z: 0 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 1, z: 0 }, normal: { x: 0, y: 0, z: 1 } },
  xz: { origin: { x: 0, y: 0, z: 0 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 0, z: 1 }, normal: { x: 0, y: -1, z: 0 } },
  yz: { origin: { x: 0, y: 0, z: 0 }, u: { x: 0, y: 1, z: 0 }, v: { x: 0, y: 0, z: 1 }, normal: { x: 1, y: 0, z: 0 } },
};

export function originSketchFrame(plane: OriginPlane): PlaneFrame {
  return ORIGIN_FRAMES[plane];
}

export const EMPTY_PROJECTED: ProjectedGeometry = Object.freeze({ points: [], lines: [], circles: [], arcs: [] });

/**
 * True when the engine's last rebuild must say where the sketch lies before it can be opened or solved: a sketch on a body face or a
 * construction plane (its frame), and a sketch with projections on any plane (what they give is worked out from the bodies before it).
 */
export function sketchNeedsEngineState(feature: SketchFeature): boolean {
  return planeNeedsFrame(feature.plane) || (feature.projections?.length ?? 0) > 0;
}

/**
 * Where a sketch lies now.
 * - resolved: its frame, and for a face its projected geometry (null on an origin plane). warning: the step's warning
 *   (sketch_plane_turned: the axes were chosen again; projected_lost: constraints name projected geometry the face has no more).
 * - pending: a face sketch the shown model has no state for yet (a rebuild is on its way).
 * - failed: a face sketch whose face an earlier step removed (reference_lost) or cut into pieces (reference_ambiguous), whose face is not
 *   planar (face_not_planar) or that comes from a failed step (upstream_failed). Choosing its plane again repairs it.
 */
export type SketchPlaneState =
  | { state: "resolved"; frame: PlaneFrame; projected: ProjectedGeometry | null; warning?: Problem }
  | { state: "pending" }
  | { state: "failed"; problem: Problem };

/** steps: the step states of the shown model (ModelView.steps); null or a list without the sketch while none is known. */
export function sketchPlaneState(feature: SketchFeature, steps: readonly StepStatus[] | null): SketchPlaneState {
  if (isOriginPlane(feature.plane) && !sketchNeedsEngineState(feature)) return { state: "resolved", frame: originSketchFrame(feature.plane.plane), projected: null };
  const step = steps?.find((s) => s.featureId === feature.id);
  if (!step) return { state: "pending" };
  if (isOriginPlane(feature.plane)) {
    // An origin plane with projections: the frame is fixed; the projected geometry comes from the rebuild. A projection that failed the
    // step leaves the sketch without it (and its problem as the warning), so the sketch can still be opened and the projection removed.
    const frame = originSketchFrame(feature.plane.plane);
    const warning = step.state !== "ok" && step.problem ? { warning: step.problem } : {};
    return { state: "resolved", frame, projected: step.frame ? (step.projected ?? EMPTY_PROJECTED) : EMPTY_PROJECTED, ...warning };
  }
  if (step.frame) {
    return {
      state: "resolved",
      frame: step.frame,
      projected: step.projected ?? EMPTY_PROJECTED,
      ...(step.state === "warning" && step.problem ? { warning: step.problem } : {}),
    };
  }
  return {
    state: "failed",
    problem: step.problem ?? { code: "face_not_found", message: `The sketch ${feature.id} has no frame in the last rebuild.`, refs: planeRefs(feature.plane) },
  };
}

/**
 * What sketch.solve carries besides the sketch and its plane: nothing for an origin plane (the engine knows its frame), the frame and
 * the projected geometry for a body face or a construction plane (required there; the engine refuses a frame for an origin plane), and
 * the projected geometry of the projections of a sketch on an origin plane.
 */
export interface SolvePlane {
  frame?: PlaneFrame;
  projected?: ProjectedGeometry;
}

/** The fields of sketch.solve for a resolved sketch. */
export function solvePlaneOf(feature: SketchFeature, state: Extract<SketchPlaneState, { state: "resolved" }>): SolvePlane {
  // An origin plane: the engine knows its frame; the projected geometry of its projections comes along when there are any.
  if (!planeNeedsFrame(feature.plane)) return sketchNeedsEngineState(feature) ? { projected: state.projected ?? EMPTY_PROJECTED } : {};
  return { frame: state.frame, projected: state.projected ?? EMPTY_PROJECTED };
}

/**
 * A text that changes whenever what the sketch is solved on changes (its frame and projected geometry, or that it is not known), so a
 * cache of answers per sketch (the regions of the finished sketches) knows when to ask again. Origin planes have a fixed key.
 */
export function sketchPlaneKey(feature: SketchFeature, state: SketchPlaneState): string {
  if (isOriginPlane(feature.plane) && !sketchNeedsEngineState(feature)) return feature.plane.plane;
  if (state.state !== "resolved") return state.state === "failed" ? `failed:${state.problem.code}` : "pending";
  return JSON.stringify([state.frame, state.projected]);
}

/** A sketch on a body face cannot be opened or solved: its plane is not resolved (problem) or not known yet (no problem). */
export class SketchPlaneError extends Error {
  readonly sketchId: string;
  readonly problem: Problem | null;
  constructor(sketchId: string, problem: Problem | null, message?: string) {
    super(
      message ??
        (problem
          ? `The sketch "${sketchId}" has no plane to be drawn on (${problem.code}): ${problem.message}`
          : `The plane of the sketch "${sketchId}" is not known yet; the model is still being rebuilt.`),
    );
    this.name = "SketchPlaneError";
    this.sketchId = sketchId;
    this.problem = problem;
  }
}
