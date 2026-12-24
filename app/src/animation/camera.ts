// The camera of an animation: it goes from saved view to saved view, and a turntable adds its degrees to that. A move to a view starts from where the camera is
// when it begins, the degrees added until then included, so it ends exactly at the view; what a turntable adds from then on comes on top.
import { tupleOf } from "../assembly/doc-vectors.ts";
import { movesCamera } from "../document/animations.ts";
import type { Animation, AnimationMove, NamedView, ViewPose } from "../document/types.ts";
import { DEFAULT_FOV_Y, interpolateView, normalizeAngle, poseOfView, viewOfPose, type Lens, type ViewState } from "../viewport/camera.ts";
import type { CameraPose } from "../viewport/types.ts";
import { inTime, mixNumbers, stepAt, trackOf, valueAt, wayAt, type TimedMove, type Track } from "./track.ts";

export interface CameraTrack {
  readonly base: ViewState;
  readonly views: readonly { readonly move: TimedMove; readonly from: ViewState; readonly to: ViewState; /** What the turntables had added when it began, degrees. */ readonly turned: number }[];
  /** What the turntables add, degrees. */
  readonly turns: Track<number>;
}

/** The poses of the document and those of the 3D view say the same; the size of the window plays no part in the way between them. */
const LENS: Lens = { fovY: DEFAULT_FOV_Y, width: 1, height: 1 };

const viewOf = (pose: ViewPose): ViewState | null =>
  viewOfPose({ target: tupleOf(pose.target), eye: tupleOf(pose.eye), up: tupleOf(pose.up), projection: pose.projection, orthoHeight: pose.orthoHeight }, LENS);

/** Around what it looks at, about the vertical axis. */
const around = (view: ViewState, degrees: number): ViewState => (degrees === 0 ? view : { ...view, azimuth: normalizeAngle(view.azimuth + (degrees * Math.PI) / 180) });

/** Where the camera is at a time. */
export function cameraAt(track: CameraTrack, time: number): ViewState {
  const turned = valueAt(track.turns, time);
  const step = stepAt(track.views, time);
  if (!step) return around(track.base, turned);
  const way = wayAt(step.move, time);
  return around(way <= 0 ? step.from : way >= 1 ? step.to : interpolateView(step.from, step.to, way), turned - step.turned);
}

export const cameraPoseAt = (track: CameraTrack, time: number): CameraPose => poseOfView(cameraAt(track, time), LENS);

/**
 * The camera of the moves that lead it (those with a target), or null when none does. It starts at the view the animation keeps; without one, at the view of its
 * first move, and a turntable alone then has nothing to turn.
 */
export function cameraTrackOf(animation: Pick<Animation, "startView">, moves: readonly AnimationMove[], views: readonly NamedView[]): CameraTrack | null {
  const leading = moves.filter(movesCamera);
  if (leading.length === 0) return null;
  const poses = new Map(views.map((v) => [v.id, viewOf(v.pose)]));
  const toViews = inTime(leading.flatMap((m) => {
    const to = m.kind === "view" ? poses.get(m.view) : undefined;
    return to ? [{ start: m.start, move: m, to }] : [];
  }));
  const base = (animation.startView && viewOf(animation.startView)) ?? toViews[0]?.to;
  if (!base) return null;
  const turns = trackOf(0, leading.flatMap((m) => (m.kind === "turntable" ? [m] : [])), (m, from) => from + m.by, mixNumbers);
  const steps: CameraTrack["views"][number][] = [];
  const track: CameraTrack = { base, views: steps, turns };
  for (const { move, to } of toViews) steps.push({ from: cameraAt(track, move.start), to, move, turned: valueAt(turns, move.start) });
  return track;
}
