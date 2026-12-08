// The plane a pick of a construction thing stands for, for the commands that stand on a plane (the primitives, the coil). Pure, run in Node.
import { constructionPlaneRef, coordinateSystemPlaneRef, defaultSketchUp } from "../../document/sketch-plane.ts";
import type { Feature, PlaneRef } from "../../document/types.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import { coordinateSystemPartOfRef } from "../../viewport/construction-pick.ts";

/**
 * The plane a construction pick stands for when it is a construction plane step that worked in the shown model (its datum gives the normal, from
 * which the up direction of the plane follows, as for a sketch on it) or a plane of a coordinate system that worked; null for any other step (an axis,
 * a point), an id that is none, or a plane that is not built (failed, not yet answered).
 */
export function constructionPlaneOf(timeline: readonly Feature[], steps: readonly StepStatus[], stepId: string): PlaneRef | null {
  // A plane of a coordinate system that worked: it has that system's axes.
  const part = coordinateSystemPartOfRef({ kind: "construction", stepId });
  if (part) {
    const built = steps.find((s) => s.featureId === part.step)?.frame !== undefined;
    return built && (part.part === "xy" || part.part === "xz" || part.part === "yz") ? coordinateSystemPlaneRef(part.step, part.part) : null;
  }
  if (timeline.find((f) => f.id === stepId)?.type !== "constructionPlane") return null;
  const datum = steps.find((s) => s.featureId === stepId)?.datum;
  return datum?.kind === "plane" && datum.direction ? constructionPlaneRef(stepId, defaultSketchUp(datum.direction)) : null;
}
