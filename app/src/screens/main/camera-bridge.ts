// Maps between the viewport's camera (CameraPose: tuples) and the document's saved view (ViewPose: x, y, z objects), and builds the
// CameraService the view commands use. Both are plain data in mm; nothing here knows how the viewport draws.
import type { CameraService } from "../../commands/index.ts";
import type { StartView, ViewPose } from "../../document/types.ts";
import { inDocument } from "../../viewport/document-view.ts";
import type { CameraPose, Viewport } from "../../viewport/index.ts";
import type { StartDirection } from "../../viewport/camera.ts";

const toPoint = (v: CameraPose["eye"]): ViewPose["eye"] => ({ x: v[0], y: v[1], z: v[2] });
const toTuple = (v: ViewPose["eye"]): CameraPose["eye"] => [v.x, v.y, v.z];

export const viewPoseOf = (pose: CameraPose): ViewPose => ({
  target: toPoint(pose.target),
  eye: toPoint(pose.eye),
  up: toPoint(pose.up),
  projection: pose.projection,
  orthoHeight: pose.orthoHeight,
});

export const cameraPoseOf = (pose: ViewPose): CameraPose => ({
  target: toTuple(pose.target),
  eye: toTuple(pose.eye),
  up: toTuple(pose.up),
  projection: pose.projection,
  orthoHeight: pose.orthoHeight,
});

/** The camera of a viewport as the commands see it: a saved view is a view of the document, whatever part is worked on. */
export function cameraServiceOf(view: Viewport): CameraService {
  const viewport = inDocument(view);
  return {
    getPose: () => viewPoseOf(viewport.getCameraPose()),
    setPose: (pose, animate) => viewport.setCameraPose(cameraPoseOf(pose), animate),
  };
}

/** The document's start view as the viewport's start direction (null: the standard isometric one). */
export function startDirectionOf(view: StartView | null | undefined): StartDirection | null {
  return view ? { direction: [view.direction.x, view.direction.y, view.direction.z], up: [view.up.x, view.up.y, view.up.z] } : null;
}
