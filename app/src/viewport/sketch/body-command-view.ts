// Which way the camera looks after a body command (Extrude) was started from a sketch. The sketch view looks straight onto the
// plane, where the height of the body cannot be seen, so the command turns the camera to an oblique view. Pure functions
// (no three.js, no DOM), tested in Node.
import { cameraBasis, eyeDirection, HALF_PI, HOME_AZIMUTH, HOME_ELEVATION, withProjection, type ViewState } from "../camera.ts";
import { clamp, dot, normalize, type Vec3 } from "../math.ts";
import { frameOfView, type Frame3 } from "./frame.ts";

/** A view whose line of sight is within this angle of the plane's normal counts as straight onto the plane (degrees). */
export const STRAIGHT_ON_DEG = 20;
/** A view whose line of sight is within this angle of the plane itself counts as edge-on: the profile is a line (degrees). */
export const EDGE_ON_DEG = 15;

const rad = (deg: number): number => (deg * Math.PI) / 180;

/** The angle (degrees, 0 to 90) between the line of sight of a view and the normal of a plane, whichever side it looks from. */
export function angleToNormalDeg(frame: Frame3, view: ViewState): number {
  const c = Math.abs(dot(cameraBasis(view).forward, normalize(frame.normal)));
  return (Math.acos(clamp(c, 0, 1)) * 180) / Math.PI;
}

/** True when the view shows the height of a body standing on the plane: neither straight onto it nor edge-on. */
export function showsHeight(frame: Frame3, view: ViewState): boolean {
  const angle = angleToNormalDeg(frame, view);
  return angle > STRAIGHT_ON_DEG && angle < 90 - EDGE_ON_DEG;
}

/**
 * The eight isometric directions (towards the eye) are the corners of a cube; this is the one that looks onto the front side of
 * the plane (the side its normal points to) and lies nearest to the standard isometric view (front, right, above). A direction
 * straight onto the plane (a tilted plane whose normal is a cube diagonal) is left out; when none is left the best of the rest.
 */
export function isometricOnto(frame: Frame3): Vec3 {
  const n = normalize(frame.normal);
  const home = eyeDirection(HOME_AZIMUTH, HOME_ELEVATION);
  const corners: Vec3[] = [];
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) corners.push(normalize([x, y, z]));
  const oblique = (d: Vec3) => dot(d, n) < Math.cos(rad(STRAIGHT_ON_DEG));
  const front = corners.filter((d) => dot(d, n) > 0.2 && oblique(d));
  const pool = front.length > 0 ? front : corners.filter(oblique);
  const byHome = (a: Vec3, b: Vec3) => dot(b, home) - dot(a, home);
  // Prefer the corners that still look at the plane squarely enough to show its profile (the front side, not too slanted).
  const squarely = pool.filter((d) => dot(d, n) >= 0.5);
  return [...(squarely.length > 0 ? squarely : pool)].sort(byHome)[0]!;
}

/**
 * The orientation the camera takes when a body command starts from the sketch on `frame`: the view from before the sketch was
 * opened when it is known and shows the height (see showsHeight), else the isometric view onto the plane's front side. Only the
 * orientation (and the projection) matter; the caller fits the content. `current` supplies target and distance for the
 * isometric case.
 */
export function viewForBodyCommand(frame: Frame3, before: ViewState | null, current: ViewState): ViewState {
  if (before && showsHeight(frame, before)) return { ...before, target: [...before.target] };
  const d = isometricOnto(frame);
  const elevation = clamp(Math.asin(clamp(d[2], -1, 1)), -HALF_PI, HALF_PI);
  const azimuth = Math.atan2(d[0], -d[1]);
  return withProjection({ target: [...current.target], azimuth, elevation, distance: current.distance }, current.projection ?? "perspective");
}

/** What the viewport needs to turn the camera for a body command: the camera of the sketch's viewport. */
export interface FittingViewport {
  getTargetView(): ViewState;
  fittedView(view: ViewState): ViewState;
}

/**
 * The view the camera turns to when a body command starts from the sketch on `sketch`: the orientation of viewForBodyCommand, moved
 * and zoomed to show the whole content (the sketch included, so call it while the sketch is open).
 */
export function bodyCommandView(viewport: FittingViewport, sketch: Parameters<typeof frameOfView>[0], before: ViewState | null): ViewState {
  return viewport.fittedView(viewForBodyCommand(frameOfView(sketch), before, viewport.getTargetView()));
}
