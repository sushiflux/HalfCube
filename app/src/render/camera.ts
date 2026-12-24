// The camera of a picture from the camera of the 3D view. The height of the picture shows what the height of the view shows, in both projections, so a
// picture of the view's shape is congruent with it, and one of another shape shows more or less at its sides.
import type { RenderSetup } from "../document/types.ts";
import type { CameraPose } from "../viewport/types.ts";
import { DEFAULT_FOV_Y } from "../viewport/camera.ts";
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from "../viewport/math.ts";
import type { RenderCamera } from "./generated/protocol.ts";

/** Height of the film the focal length is meant for (mm), as cameras for 24 x 36 mm have it. */
const FILM_HEIGHT = 24;
/** Radius of the lens at full blur, as a part of the distance to what is looked at. */
const FULL_BLUR = 0.04;

export const fovOfFocalLength = (mm: number): number => 2 * Math.atan(FILM_HEIGHT / 2 / mm);
export const focalLengthOfFov = (fovY: number): number => FILM_HEIGHT / 2 / Math.tan(fovY / 2);
/** The focal length of the 3D view: what a document without one uses. */
export const VIEW_FOCAL_LENGTH = focalLengthOfFov(DEFAULT_FOV_Y);

/** The bodies as a ball: what the depth range has to hold (mm). */
export interface SceneBall {
  center: Vec3;
  radius: number;
}

/** millimetres of the document -> metres about the middle of the scene. */
export const toScene = (point: Vec3, center: Vec3): Vec3 => scale(sub(point, center), 0.001);

export const vec = ([x, y, z]: Vec3): { x: number; y: number; z: number } => ({ x, y, z });

export function renderCamera(pose: CameraPose, setup: Pick<RenderSetup, "focalLength" | "blur">, ball: SceneBall, viewFovY = DEFAULT_FOV_Y): RenderCamera {
  const back = sub(pose.eye, pose.target);
  const forward = scale(normalize(back), -1);
  // Square to forward to the last digit, whatever the pose was stored with.
  const up = normalize(sub(pose.up, scale(forward, dot(pose.up, forward))));
  const orthographic = pose.projection === "orthographic";
  const fovY = setup.focalLength === undefined ? viewFovY : fovOfFocalLength(setup.focalLength);
  const reach = length(sub(ball.center, pose.target)) + ball.radius;
  // Another lens: nearer or farther, so that what is looked at keeps its size. Orthographic: the eye only has to lie before everything.
  const distance = orthographic ? 2 * reach + pose.orthoHeight : (length(back) * Math.tan(viewFovY / 2)) / Math.tan(fovY / 2);
  const eye = sub(pose.target, scale(forward, distance));
  const metres = distance / 1000;
  return {
    projection: pose.projection,
    eye: vec(toScene(eye, ball.center)),
    forward: vec(forward),
    up: vec(up),
    fovY,
    height: pose.orthoHeight / 1000,
    near: orthographic ? 0 : metres / 1000,
    // The ground goes on behind the bodies.
    far: metres + (reach / 1000) * 100,
    aperture: orthographic ? 0 : (setup.blur / 100) * FULL_BLUR * metres,
    focus: metres,
  };
}

/** What a frame in the middle of the view sees that takes this part of its height: the same camera with a narrower lens. */
export function shareOfPose(pose: CameraPose, share: number, viewFovY = DEFAULT_FOV_Y): { pose: CameraPose; viewFovY: number } {
  return { pose: { ...pose, orthoHeight: pose.orthoHeight * share }, viewFovY: 2 * Math.atan(Math.tan(viewFovY / 2) * share) };
}

/** Where a point of the scene (metres) lies in the picture: x and y from -1 to 1 over the HEIGHT of the picture, y upwards. Null: behind the eye. */
export function projectToPicture(camera: RenderCamera, point: Vec3): [number, number] | null {
  const of = ({ x, y, z }: { x: number; y: number; z: number }): Vec3 => [x, y, z];
  const forward = of(camera.forward), up = of(camera.up), right = cross(forward, up);
  const from = sub(point, of(camera.eye));
  const depth = dot(from, forward);
  if (camera.projection === "orthographic") return [(2 * dot(from, right)) / camera.height, (2 * dot(from, up)) / camera.height];
  if (depth <= 0) return null;
  const half = depth * Math.tan(camera.fovY / 2);
  return [dot(from, right) / half, dot(from, up) / half];
}

/** The four corners of what the picture shows, in the plane through the target (mm): the frame the 3D view can draw. Counter-clockwise from the lower left. */
export function pictureFrame(pose: CameraPose, width: number, height: number, viewFovY = DEFAULT_FOV_Y): [Vec3, Vec3, Vec3, Vec3] {
  const back = sub(pose.eye, pose.target);
  const forward = scale(normalize(back), -1);
  const up = normalize(sub(pose.up, scale(forward, dot(pose.up, forward))));
  const right = cross(forward, up);
  const half = pose.projection === "orthographic" ? pose.orthoHeight / 2 : length(back) * Math.tan(viewFovY / 2);
  const at = (x: number, y: number): Vec3 => add(pose.target, add(scale(right, (x * half * width) / height), scale(up, y * half)));
  return [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)];
}
