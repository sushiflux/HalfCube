// The camera in other coordinates. The 3D view works in the coordinates of one space: those of the document, or those of the part that is worked on at its place.
// When that changes, everything in the view gets other numbers and the picture stays the same; this file works out the numbers of the camera for it. `at`
// is always where the coordinates that are left lie in those that come. Pure functions, tested in Node.
import { applyDirection, applyPlacement, type Placement } from "../assembly/placement.ts";
import { cameraBasis, viewFromOrientation, type StartDirection, type ViewState } from "./camera.ts";
import type { CameraPose } from "./types.ts";

const unturned = ({ turn }: Placement): boolean => turn[0] === 0 && turn[1] === 0 && turn[2] === 0;

export function viewIn(at: Placement, view: ViewState): ViewState {
  const target = applyPlacement(at, view.target);
  // Only moved: the angles are the same, to the last digit.
  if (unturned(at)) return { ...view, target };
  const { forward, up } = cameraBasis(view);
  return viewFromOrientation(view, target, applyDirection(at, forward), applyDirection(at, up));
}

export const poseIn = (at: Placement, pose: CameraPose): CameraPose => ({ ...pose, target: applyPlacement(at, pose.target), eye: applyPlacement(at, pose.eye), up: applyDirection(at, pose.up) });

export const startDirectionIn = (at: Placement, start: StartDirection): StartDirection => ({ direction: applyDirection(at, start.direction), up: applyDirection(at, start.up) });
