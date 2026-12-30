// What the user looks at, as a film or a trial picture takes it: the camera, how much of the view the frame shows, where the parts are, and the animations.
import type { CommandWorkspace } from "../../../commands/workspace.ts";
import type { ViewPose } from "../../../document/types.ts";
import type { FilmView } from "../../../film/types.ts";
import type { RenderDeviceChoice } from "../../../render/output.ts";
import type { CameraPose } from "../../../viewport/types.ts";

const tuple = (v: ViewPose["eye"]): CameraPose["eye"] => [v.x, v.y, v.z];

/** Null without a 3D view. */
export function filmViewOf(workspace: Pick<CommandWorkspace, "camera" | "renderPlaces" | "filmShare" | "filmContext">, device: RenderDeviceChoice): FilmView | null {
  const { camera } = workspace;
  if (!camera) return null;
  const pose = camera.getPose();
  const places = workspace.renderPlaces?.();
  const context = workspace.filmContext?.();
  return {
    pose: { target: tuple(pose.target), eye: tuple(pose.eye), up: tuple(pose.up), projection: pose.projection, orthoHeight: pose.orthoHeight },
    share: workspace.filmShare ?? 1,
    device,
    ...(places ? { places } : {}),
    motion: context?.motion ?? null,
    project: context?.project ?? "",
  };
}
