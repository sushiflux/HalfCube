// Camera math of the 3D view, described by a target point, an azimuth, an elevation, a roll and a zoom distance, in a
// perspective or an orthographic projection. Everything here is pure (no three.js, no DOM) so it is tested in Node.
//
// Conventions (right-handed, Z up, millimetres):
//   azimuth 0, elevation 0  the eye sits on -Y and looks along +Y ("Vorne" / front); +X is on the right of the screen
//   azimuth increases       the eye moves towards +X (azimuth pi/2 = view from the right, pi = from the back)
//   elevation pi/2          the eye is above the target ("Oben" / top), elevation -pi/2 below it
//   roll                    the camera turned about its viewing direction; 0 (or absent) = upright, Z points up on the
//                           screen. A positive roll turns the camera counter-clockwise, so the picture turns clockwise.
// The view basis is built from the angles directly, never with a look-at call, so the poles (top and bottom view) are well
// defined: the azimuth then says which way "up" points on the screen. Azimuth, elevation and roll together describe every
// orientation (they are Euler angles about Z, the camera's right and its viewing direction); a view that went over the top in
// the free orbit has the azimuth of the other side and a roll of about pi.
//
// The zoom is one value, `distance`, in both projections. In the perspective projection it is the distance from the eye to the
// target. In the orthographic projection it stands for the visible height of the view in mm: orthoHeight = 2 * distance *
// tan(fovY / 2) (see orthoHeightOf). It is a state value of the camera that only zooming (and fitting) changes; orbiting and
// panning never touch it, and it is never measured from the scene's geometry. Switching the
// projection keeps it, so the target keeps its size on the screen. Every rule that sizes something in pixels from the zoom (the
// grid levels, the origin planes, the axes' fade) therefore works in both projections unchanged.
import { add, clamp, cross, dot, length, normalize, scale, sub, type Bounds, type Vec3, boundsCenter, boundsCorners, isEmptyBounds } from "./math.ts";
import { quatFromBasis, quatRotate, quatSlerp, quatAxisAngle, quatMultiply } from "./rotation.ts";
import type { CameraPose } from "./types.ts";

export type Projection = "perspective" | "orthographic";

/** "turntable": Z stays vertical on the screen and the horizon level; "free": orbiting may roll the view and go over the top. */
export type OrbitMode = "free" | "turntable";

export interface ViewState {
  target: Vec3;
  /** Radians, see the conventions above. */
  azimuth: number;
  /** Radians, clamped to [-pi/2, pi/2]. */
  elevation: number;
  /** The zoom: the eye's distance from the target in perspective, the visible height in orthographic (mm, see above). */
  distance: number;
  /** Radians in (-pi, pi]; absent = 0 = upright. Only a free orbit or a saved pose rolls the view. */
  roll?: number;
  /** Absent = "perspective". */
  projection?: Projection;
}

/** What the camera needs to know about the screen: vertical field of view (radians) and the size in CSS pixels. */
export interface Lens {
  fovY: number;
  width: number;
  height: number;
}

export interface Ray {
  origin: Vec3;
  /** Unit length. */
  dir: Vec3;
}

export interface CameraBasis {
  eye: Vec3;
  right: Vec3;
  up: Vec3;
  /** Unit vector from the eye towards the target. */
  forward: Vec3;
}

export const DEFAULT_FOV_Y = (35 * Math.PI) / 180;
export const MIN_DISTANCE = 0.05;
export const MAX_DISTANCE = 1e7;
export const HALF_PI = Math.PI / 2;
/** Radians of orbit per pixel of mouse travel. */
export const ORBIT_RADIANS_PER_PIXEL = 0.0065;
/**
 * In the orthographic projection the rays are parallel, so the eye could be anywhere on the viewing axis. The math puts it this far
 * (mm) behind the target, so rays start in front of everything a model has and depths stay positive. The renderer places its own
 * camera nearer, from the content's bounds (three-viewport.ts), so the GPU's single precision does not suffer.
 */
export const ORTHO_EYE_SETBACK = 1e6;

/** The start view: from the front, the right and above (the isometric direction). */
export const HOME_AZIMUTH = Math.PI / 4;
export const HOME_ELEVATION = Math.atan(1 / Math.SQRT2);

export function defaultView(): ViewState {
  return { target: [0, 0, 0], azimuth: HOME_AZIMUTH, elevation: HOME_ELEVATION, distance: 300 };
}

export const isOrthographic = (view: Pick<ViewState, "projection">): boolean => view.projection === "orthographic";

/** Angle folded into (-pi, pi]. */
export function normalizeAngle(a: number): number {
  const twoPi = Math.PI * 2;
  let r = a % twoPi;
  if (r > Math.PI) r -= twoPi;
  if (r <= -Math.PI) r += twoPi;
  return r;
}

const ROLL_EPS = 1e-12;

/** The view with this roll; a roll of (about) 0 leaves the field out, so an upright view looks the same as before rolls existed. */
export function withRoll(view: ViewState, roll: number): ViewState {
  const { roll: _old, ...rest } = view;
  const r = normalizeAngle(roll);
  return Math.abs(r) > ROLL_EPS ? { ...rest, roll: r } : rest;
}

/** The same view, upright: the roll taken away, the eye stays where it is. */
export const levelView = (view: ViewState): ViewState => withRoll(view, 0);

/** The view in this projection (the zoom value stays, so the target keeps its size). Perspective leaves the field out. */
export function withProjection(view: ViewState, projection: Projection): ViewState {
  const { projection: _old, ...rest } = view;
  return projection === "orthographic" ? { ...rest, projection } : rest;
}

/** Unit vector from the target to the eye. */
export function eyeDirection(azimuth: number, elevation: number): Vec3 {
  const ce = Math.cos(elevation);
  return [Math.sin(azimuth) * ce, -Math.cos(azimuth) * ce, Math.sin(elevation)];
}

/** How far the eye of the math sits from the target: the zoom distance in perspective, ORTHO_EYE_SETBACK (at least) in orthographic. */
export function eyeDistance(view: ViewState): number {
  return isOrthographic(view) ? Math.max(ORTHO_EYE_SETBACK, view.distance * 4) : view.distance;
}

export function cameraBasis(view: ViewState): CameraBasis {
  const toEye = eyeDirection(view.azimuth, view.elevation);
  const forward = scale(toEye, -1);
  const upright: Vec3 = [Math.cos(view.azimuth), Math.sin(view.azimuth), 0];
  let right = upright;
  let up = cross(upright, forward);
  const roll = view.roll ?? 0;
  if (roll !== 0) {
    const c = Math.cos(roll), s = Math.sin(roll);
    const u0 = up;
    right = add(scale(upright, c), scale(u0, s));
    up = add(scale(upright, -s), scale(u0, c));
  }
  const eye = add(view.target, scale(toEye, eyeDistance(view)));
  return { eye, right, up, forward };
}

/**
 * The view (angles) of an orientation given by its viewing direction and its up vector (made perpendicular to the direction).
 * At the poles the turn about the vertical goes into the azimuth and the roll is 0. Everything else (distance, projection) comes
 * from `base`.
 */
export function viewFromOrientation(base: ViewState, target: Vec3, forward: Vec3, up: Vec3): ViewState {
  const f = normalize(forward);
  let u = sub(up, scale(f, dot(up, f)));
  if (length(u) < 1e-12) {
    // No usable up: the upright one (world Z, or world Y when looking straight down or up).
    const helper: Vec3 = Math.abs(f[2]) > 1 - 1e-9 ? [0, Math.sign(-f[2]) || 1, 0] : [0, 0, 1];
    u = sub(helper, scale(f, dot(helper, f)));
  }
  u = normalize(u);
  const right = cross(f, u);
  const toEye = scale(f, -1);
  const horizontal = Math.hypot(toEye[0], toEye[1]);
  let azimuth: number, elevation: number, roll: number;
  if (horizontal < 1e-9) {
    elevation = toEye[2] > 0 ? HALF_PI : -HALF_PI;
    azimuth = Math.atan2(right[1], right[0]);
    roll = 0;
  } else {
    elevation = Math.asin(clamp(toEye[2], -1, 1));
    azimuth = Math.atan2(toEye[0], -toEye[1]);
    const r0: Vec3 = [Math.cos(azimuth), Math.sin(azimuth), 0];
    const u0 = cross(r0, f);
    roll = Math.atan2(dot(right, u0), dot(right, r0));
  }
  return withRoll({ ...base, target, azimuth, elevation }, roll);
}

export const tanHalfFov = (lens: Lens): number => Math.tan(lens.fovY / 2);

/** Millimetres per CSS pixel on a plane at the given distance in front of a perspective camera. */
export function worldPerPixel(lens: Lens, depth: number): number {
  return (2 * depth * tanHalfFov(lens)) / Math.max(1, lens.height);
}

/** Pixels per millimetre on a plane at the given depth in front of a perspective camera: what dash patterns are scaled with. */
export function pixelsPerWorld(lens: Lens, depth: number): number {
  return Math.max(1, lens.height) / (2 * Math.max(1e-9, depth) * tanHalfFov(lens));
}

/** Millimetres per CSS pixel at a depth in front of the camera of this view: the same at every depth in orthographic. */
export function worldPerPixelAt(view: ViewState, lens: Lens, depth: number): number {
  return worldPerPixel(lens, isOrthographic(view) ? view.distance : depth);
}

/** Pixels per millimetre at a depth in front of the camera of this view: the same at every depth in orthographic. */
export function pixelsPerWorldAt(view: ViewState, lens: Lens, depth: number): number {
  return pixelsPerWorld(lens, isOrthographic(view) ? view.distance : depth);
}

/** The visible height of the view in mm in the orthographic projection (and what it becomes when a perspective view switches). */
export function orthoHeightOf(view: ViewState, lens: Lens): number {
  return 2 * view.distance * tanHalfFov(lens);
}

/** The zoom distance that gives this visible orthographic height. */
export function distanceForOrthoHeight(height: number, lens: Lens): number {
  return height / (2 * tanHalfFov(lens));
}

export interface ScreenPoint {
  /** CSS pixels from the left edge of the view. */
  x: number;
  /** CSS pixels from the top edge of the view. */
  y: number;
  /** Distance in front of the camera along the viewing direction (mm); positive = visible side. */
  depth: number;
}

/** Projects a world point. Returns null for a point on or behind the camera plane. */
export function worldToScreen(view: ViewState, lens: Lens, p: Vec3, basis: CameraBasis = cameraBasis(view)): ScreenPoint | null {
  const rel = sub(p, basis.eye);
  const depth = dot(rel, basis.forward);
  if (depth <= 1e-9) return null;
  const tanY = tanHalfFov(lens);
  const aspect = lens.width / Math.max(1, lens.height);
  // Half the visible height at the point: fixed in orthographic, growing with the depth in perspective.
  const half = isOrthographic(view) ? view.distance * tanY : depth * tanY;
  const ndcX = dot(rel, basis.right) / (half * aspect);
  const ndcY = dot(rel, basis.up) / half;
  return { x: ((ndcX + 1) / 2) * lens.width, y: ((1 - ndcY) / 2) * lens.height, depth };
}

/**
 * worldToScreen for many points of one view without allocating anything per point (the dash phases of the outlines project thousands
 * of points in every frame of an orbit). Writes x and y to `out` and returns false where worldToScreen returns null; same numbers.
 */
export function screenProjector(view: ViewState, lens: Lens, basis: CameraBasis = cameraBasis(view)): (x: number, y: number, z: number, out: Float64Array) => boolean {
  const [ex, ey, ez] = basis.eye, [fx, fy, fz] = basis.forward, [rx, ry, rz] = basis.right, [ux, uy, uz] = basis.up;
  const tanY = tanHalfFov(lens);
  const aspect = lens.width / Math.max(1, lens.height);
  const ortho = isOrthographic(view);
  const w = lens.width, h = lens.height, orthoHalf = view.distance * tanY;
  return (x, y, z, out) => {
    const dx = x - ex, dy = y - ey, dz = z - ez;
    const depth = dx * fx + dy * fy + dz * fz;
    if (depth <= 1e-9) return false;
    const half = ortho ? orthoHalf : depth * tanY;
    const ndcX = (dx * rx + dy * ry + dz * rz) / (half * aspect);
    const ndcY = (dx * ux + dy * uy + dz * uz) / half;
    out[0] = ((ndcX + 1) / 2) * w;
    out[1] = ((1 - ndcY) / 2) * h;
    return true;
  };
}

/** The ray through a pixel of the view: from the eye in perspective; parallel to the viewing direction in orthographic. */
export function screenRay(view: ViewState, lens: Lens, x: number, y: number, basis: CameraBasis = cameraBasis(view)): Ray {
  const tanY = tanHalfFov(lens);
  const aspect = lens.width / Math.max(1, lens.height);
  const ndcX = (x / Math.max(1, lens.width)) * 2 - 1;
  const ndcY = 1 - (y / Math.max(1, lens.height)) * 2;
  if (isOrthographic(view)) {
    const half = view.distance * tanY;
    const origin = add(basis.eye, add(scale(basis.right, ndcX * half * aspect), scale(basis.up, ndcY * half)));
    return { origin, dir: basis.forward };
  }
  const dir = normalize(add(add(basis.forward, scale(basis.right, ndcX * tanY * aspect)), scale(basis.up, ndcY * tanY)));
  return { origin: basis.eye, dir };
}

/** Where a ray meets the plane through the view target that is perpendicular to the viewing direction. */
export function focalPlanePoint(view: ViewState, ray: Ray, basis: CameraBasis = cameraBasis(view)): Vec3 {
  const cos = dot(ray.dir, basis.forward);
  // From the ray's origin to the plane, along the viewing direction (the eye's distance in perspective).
  const along = isOrthographic(view) ? dot(sub(view.target, ray.origin), basis.forward) : view.distance;
  const t = cos > 1e-9 ? along / cos : along;
  return add(ray.origin, scale(ray.dir, t));
}

const clampElevation = (e: number): number => clamp(e, -HALF_PI, HALF_PI);
const clampDistance = (d: number): number => clamp(d, MIN_DISTANCE, MAX_DISTANCE);

/**
 * Turntable orbit by a mouse travel in pixels (dragging right turns the model to the right, dragging down tips its top towards
 * the viewer). With a pivot point other than the target, that point stays where it is on the screen; otherwise the view turns
 * around its target. Azimuth and elevation change; a roll the view has stays as it is.
 */
export function orbitByPixels(view: ViewState, dxPx: number, dyPx: number, pivot?: Vec3, radiansPerPixel = ORBIT_RADIANS_PER_PIXEL): ViewState {
  return orbitByAngles(view, -dxPx * radiansPerPixel, dyPx * radiansPerPixel, pivot);
}

export function orbitByAngles(view: ViewState, dAzimuth: number, dElevation: number, pivot?: Vec3): ViewState {
  const next: ViewState = { ...view, azimuth: view.azimuth + dAzimuth, elevation: clampElevation(view.elevation + dElevation) };
  if (!pivot) return next;
  // Keep the pivot at the same place in camera space: rotate the whole camera rigidly around it.
  return keepInCameraSpace(view, next, pivot);
}

/** `start` turned to these angles about a point that keeps its place on the screen (default: the target). The angles are absolute, so a long drag does not drift. */
export function turnAboutPivot(start: ViewState, azimuth: number, elevation: number, roll: number, pivot?: Vec3): ViewState {
  const next = withRoll({ ...start, azimuth, elevation: clampElevation(elevation) }, roll);
  return pivot ? keepInCameraSpace(start, next, pivot) : next;
}

/** `next` moved so that `pivot` has the same camera-space position as in `view` (a rigid turn about the pivot). */
function keepInCameraSpace(view: ViewState, next: ViewState, pivot: Vec3): ViewState {
  const before = cameraBasis(view);
  const rel = sub(pivot, before.eye);
  const xc = dot(rel, before.right), yc = dot(rel, before.up), zc = dot(rel, before.forward);
  const after = cameraBasis(next);
  const eye = sub(pivot, add(add(scale(after.right, xc), scale(after.up, yc)), scale(after.forward, zc)));
  return { ...next, target: add(eye, scale(after.forward, eyeDistance(next))) };
}

/**
 * Free orbit: the camera turns about the screen's own axes, a horizontal drag about the screen's up direction and a vertical one
 * about the screen's right direction. A vertical drag from an upright view is the turntable orbit; a horizontal one turns about the
 * tilted screen axis instead of Z, so the view may roll, and it goes over the top without stopping. The pivot (default: the target)
 * stays where it is on the screen.
 */
export function orbitFreeByAngles(view: ViewState, yaw: number, pitch: number, pivot?: Vec3): ViewState {
  if (yaw === 0 && pitch === 0) return view;
  const b = cameraBasis(view);
  const q = quatMultiply(quatAxisAngle(b.up, yaw), quatAxisAngle(b.right, pitch));
  const target = pivot ? add(pivot, quatRotate(q, sub(view.target, pivot))) : view.target;
  return viewFromOrientation(view, target, quatRotate(q, b.forward), quatRotate(q, b.up));
}

/** Free orbit by a mouse travel in pixels, with the same directions and speed as orbitByPixels. */
export function orbitFreeByPixels(view: ViewState, dxPx: number, dyPx: number, pivot?: Vec3, radiansPerPixel = ORBIT_RADIANS_PER_PIXEL): ViewState {
  return orbitFreeByAngles(view, -dxPx * radiansPerPixel, -dyPx * radiansPerPixel, pivot);
}

/** The orbit of the given mode. */
export function orbitInMode(mode: OrbitMode, view: ViewState, dxPx: number, dyPx: number, pivot?: Vec3): ViewState {
  return mode === "free" ? orbitFreeByPixels(view, dxPx, dyPx, pivot) : orbitByPixels(view, dxPx, dyPx, pivot);
}

/** Pans by a mouse travel in pixels: the point under the pointer at the target's depth follows the pointer. */
export function panByPixels(view: ViewState, lens: Lens, dxPx: number, dyPx: number): ViewState {
  const b = cameraBasis(view);
  const k = worldPerPixel(lens, view.distance);
  return { ...view, target: add(view.target, add(scale(b.right, -dxPx * k), scale(b.up, dyPx * k))) };
}

/**
 * Zooms in (factor < 1) or out (factor > 1) about an anchor point, so the anchor stays under the pointer: in perspective the
 * camera moves along the line to the anchor; in orthographic the visible height scales by the factor and the target moves
 * towards the anchor by the same factor. It is the same formula for both. Deliberately without an indicator at the anchor and
 * without a depth slider.
 */
export function zoomAbout(view: ViewState, anchor: Vec3, factor: number): ViewState {
  const distance = clampDistance(view.distance * factor);
  const f = distance / view.distance;
  return { ...view, distance, target: add(anchor, scale(sub(view.target, anchor), f)) };
}

/** The view that shows the whole box with the current orientation and projection and a relative margin around it. */
export function fitBounds(view: ViewState, lens: Lens, bounds: Bounds, margin = 1.12, emptyDistance = 300): ViewState {
  if (isEmptyBounds(bounds)) return { ...view, target: [0, 0, 0], distance: emptyDistance };
  const center = boundsCenter(bounds);
  const b = cameraBasis({ ...view, target: center });
  const tanY = tanHalfFov(lens);
  const tanX = tanY * (lens.width / Math.max(1, lens.height));
  const ortho = isOrthographic(view);
  let need = 0;
  let behind = 0;
  for (const corner of boundsCorners(bounds)) {
    const rel = sub(corner, center);
    const x = Math.abs(dot(rel, b.right)) * margin;
    const y = Math.abs(dot(rel, b.up)) * margin;
    const f = dot(rel, b.forward);
    if (ortho) {
      // The visible half height is distance * tanY at every depth: only the box's extent across the view counts.
      need = Math.max(need, x / tanX, y / tanY);
    } else {
      // The corner has the depth distance + f; it fits when |x| <= depth * tanX and |y| <= depth * tanY.
      need = Math.max(need, x / tanX - f, y / tanY - f);
      behind = Math.max(behind, -f);
    }
  }
  const radius = length(sub(bounds.max, bounds.min)) / 2;
  // A point-like box still gets a sensible distance; nothing may end up behind the camera.
  const distance = clampDistance(Math.max(need, ortho ? 0 : behind + radius * 0.05, radius > 1e-6 ? 0 : emptyDistance / 10));
  return { ...view, target: center, distance };
}

/** A rectangle of the page in CSS pixels. */
export interface PageRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The free strip beside a window is worth fitting into when it is at least this wide, in CSS pixels. */
export const LEAST_FREE_STRIP_PX = 120;

/**
 * How much of a view's width a window over it takes, counted from the view's left and right edge: the wider strip beside the window stays free. null
 * when the window does not lie over the view, or leaves no strip worth using.
 */
export function coveredSides(view: PageRect, window: PageRect): { left: number; right: number } | null {
  if (window.right <= view.left || window.left >= view.right || window.bottom <= view.top || window.top >= view.bottom) return null;
  const before = window.left - view.left;
  const after = view.right - window.right;
  if (Math.max(before, after) < LEAST_FREE_STRIP_PX) return null;
  return after >= before ? { left: view.right - view.left - after, right: 0 } : { left: 0, right: view.right - view.left - before };
}

/** fitBounds for a view whose left and right edge are covered by so many pixels: the box lies in the middle of the free part and fits into it. */
export function fitBoundsBeside(view: ViewState, lens: Lens, bounds: Bounds, covered: { left: number; right: number }): ViewState {
  const free: Lens = { ...lens, width: Math.max(1, lens.width - covered.left - covered.right) };
  let fitted = fitBounds(view, free, bounds);
  // The middle of the free part, seen from the middle of the view: the content is dragged there. In perspective what is nearer than the middle of the
  // content is dragged further, so the eye steps back until every corner lies in the free part.
  const dragged = () => panByPixels(fitted, lens, (covered.left - covered.right) / 2, 0);
  const outside = (v: ViewState): boolean =>
    boundsCorners(bounds).some((corner) => {
      const s = worldToScreen(v, lens, corner);
      return s === null || s.x < covered.left || s.x > lens.width - covered.right;
    });
  if (!isEmptyBounds(bounds)) for (let i = 0; i < 20 && outside(dragged()); i++) fitted = { ...fitted, distance: clampDistance(fitted.distance * 1.06) };
  return dragged();
}

/** A round patch of a plane (the grid quad as far as it is drawn): its middle, its unit normal and its radius. */
export interface PlanePatch {
  center: Vec3;
  normal: Vec3;
  reach: number;
}

/**
 * Where the renderer's orthographic camera sits on the viewing axis, and its near and far planes (distances from that eye). The
 * rays are parallel, so the camera may sit anywhere on the axis: it goes just far enough behind the target that nothing of the
 * content's bounds and nothing of the grid patch lies behind it, and the far plane just beyond them; the zoom distance is the least
 * setback. Only the clipping depends on this. The visible height is the camera's zoom value alone and is never derived from these
 * distances (the orthographic volume is not computed from the distance to the geometry).
 */
export function orthographicDepthRange(view: ViewState, bounds: Bounds, grid: PlanePatch | null): { eye: Vec3; near: number; far: number } {
  const toEye = eyeDirection(view.azimuth, view.elevation);
  // How far things reach from the target towards the eye (front) and away from it (back), along the viewing axis.
  let front = 0, back = 0;
  if (!isEmptyBounds(bounds)) {
    for (const corner of boundsCorners(bounds)) {
      const d = dot(sub(corner, view.target), toEye);
      front = Math.max(front, d);
      back = Math.max(back, -d);
    }
  }
  if (grid && grid.reach > 0) {
    const d = dot(sub(grid.center, view.target), toEye);
    const spread = grid.reach * Math.sqrt(Math.max(0, 1 - dot(grid.normal, toEye) ** 2));
    front = Math.max(front, d + spread);
    back = Math.max(back, -d + spread);
  }
  const margin = Math.max(view.distance * 0.05, 1);
  const setback = Math.max(view.distance, front + margin);
  return {
    eye: add(view.target, scale(toEye, setback)),
    near: Math.max(1e-3, setback - front - margin),
    far: setback + back + margin,
  };
}

// --- poses ------------------------------------------------------------------------------------------------------

/** The view as plain world data (what a camera slot stores). The eye is the one at the zoom distance, also in orthographic. */
export function poseOfView(view: ViewState, lens: Lens): CameraPose {
  const b = cameraBasis(view);
  const eye = sub(view.target, scale(b.forward, view.distance));
  return { target: [...view.target], eye, up: b.up, projection: view.projection ?? "perspective", orthoHeight: orthoHeightOf(view, lens) };
}

/**
 * The view of a pose, or null when the pose has no usable numbers (not finite, the eye on the target, no height). A perspective
 * pose takes its distance from eye and target, an orthographic one from its visible height. The up vector is kept as it is, so a
 * tilted pose comes back tilted; one that is parallel to the viewing direction is replaced by the upright one.
 */
export function viewOfPose(pose: CameraPose, lens: Lens): ViewState | null {
  const finite = (v: readonly number[]) => v.length === 3 && v.every(Number.isFinite);
  if (!finite(pose.target) || !finite(pose.eye) || !finite(pose.up) || !Number.isFinite(pose.orthoHeight)) return null;
  const toEye = sub(pose.eye, pose.target);
  const eyeDist = length(toEye);
  if (!(eyeDist > 1e-12)) return null;
  const ortho = pose.projection === "orthographic";
  const distance = ortho ? distanceForOrthoHeight(pose.orthoHeight, lens) : eyeDist;
  if (!(distance > 0)) return null;
  const base: ViewState = withProjection({ target: [...pose.target], azimuth: 0, elevation: 0, distance: clampDistance(distance) }, ortho ? "orthographic" : "perspective");
  return viewFromOrientation(base, [...pose.target], scale(toEye, -1 / eyeDist), pose.up);
}

// --- standard views ---------------------------------------------------------------------------------------------

export type AxisKey = "+x" | "-x" | "+y" | "-y" | "+z" | "-z";
export const axisKeys: readonly AxisKey[] = ["+x", "-x", "+y", "-y", "+z", "-z"];
export type StandardViewName = "right" | "left" | "back" | "front" | "top" | "bottom";

/** The standard view whose eye sits on this axis end: +X right, -X left, +Y back, -Y front, +Z top, -Z bottom. */
export const viewNameOfAxis: Record<AxisKey, StandardViewName> = { "+x": "right", "-x": "left", "+y": "back", "-y": "front", "+z": "top", "-z": "bottom" };
export const axisOfViewName: Record<StandardViewName, AxisKey> = { right: "+x", left: "-x", back: "+y", front: "-y", top: "+z", bottom: "-z" };
export const oppositeAxis: Record<AxisKey, AxisKey> = { "+x": "-x", "-x": "+x", "+y": "-y", "-y": "+y", "+z": "-z", "-z": "+z" };

const axisVector: Record<AxisKey, Vec3> = { "+x": [1, 0, 0], "-x": [-1, 0, 0], "+y": [0, 1, 0], "-y": [0, -1, 0], "+z": [0, 0, 1], "-z": [0, 0, -1] };
export const axisDirection = (key: AxisKey): Vec3 => axisVector[key];

/** The axis end the eye looks from, if the view is a standard view (within a tolerance in radians), otherwise null. */
export function alignedAxis(view: ViewState, toleranceRad = 1e-3): AxisKey | null {
  const eye = eyeDirection(view.azimuth, view.elevation);
  const minDot = Math.cos(toleranceRad);
  for (const key of axisKeys) if (dot(eye, axisVector[key]) >= minDot) return key;
  return null;
}

const snapQuarter = (azimuth: number): number => Math.round(azimuth / HALF_PI) * HALF_PI;

/**
 * The view looking from an axis end, with the same target, distance and projection, always upright (a roll is taken away). Top and
 * bottom keep the nearest quarter turn.
 */
export function viewFromAxis(view: ViewState, key: AxisKey): ViewState {
  const v = levelView(view);
  switch (key) {
    case "-y": return { ...v, azimuth: 0, elevation: 0 };
    case "+y": return { ...v, azimuth: Math.PI, elevation: 0 };
    case "+x": return { ...v, azimuth: HALF_PI, elevation: 0 };
    case "-x": return { ...v, azimuth: -HALF_PI, elevation: 0 };
    case "+z": return { ...v, azimuth: snapQuarter(view.azimuth), elevation: HALF_PI };
    case "-z": return { ...v, azimuth: snapQuarter(view.azimuth), elevation: -HALF_PI };
  }
}

/** A click on an axis end: look from it, or from the opposite end when the view already looks from there. */
export function viewAfterAxisClick(view: ViewState, key: AxisKey): ViewState {
  return viewFromAxis(view, alignedAxis(view) === key ? oppositeAxis[key] : key);
}

/**
 * The same target seen from exactly the opposite side (the button "Gegenseite"): the viewing direction is negated about the target; the
 * zoom distance, the projection and the up direction of the screen stay. That is a half turn of the camera about its own up vector, so it
 * works from every view (a standard one or not, rolled or not) and in both projections. Front becomes Back, Top becomes Bottom with the
 * same up on the screen, and a second call returns to the first view.
 */
export function viewFromOppositeSide(view: ViewState): ViewState {
  const basis = cameraBasis(view);
  return viewFromOrientation(view, [...view.target], scale(basis.forward, -1), basis.up);
}

// --- 90-degree steps (the arrows at the axis navigator) -----------------------------------------------------------

export type TurnDirection = "left" | "right";
export type TipDirection = "up" | "down" | "left" | "right";

/**
 * The standard view the camera looks from, but only when the view is also upright and turned by a whole quarter. The 90-degree
 * steps are defined from such a view; a free view (orbited by hand, or rolled) has none, so the arrows are hidden there.
 */
export function standardViewOf(view: ViewState, toleranceRad = 1e-3): AxisKey | null {
  const key = alignedAxis(view, toleranceRad);
  if (key === null) return null;
  if (Math.abs(normalizeAngle(view.roll ?? 0)) > toleranceRad) return null;
  return Math.abs(view.azimuth - snapQuarter(view.azimuth)) <= toleranceRad ? key : null;
}

/**
 * A quarter turn about the vertical axis (Z). From an upright standard view this needs no roll: in the top and bottom view it is a
 * roll on the screen (the view stays "Top"), in a side view the neighbouring side comes to the front. "left" turns the part
 * counter-clockwise on the screen in the top view; seen from below the sense flips so an arrow still shows the motion on the
 * screen. Null when the view is not a standard view.
 */
export function viewAfterTurn(view: ViewState, direction: TurnDirection): ViewState | null {
  if (standardViewOf(view) === null) return null;
  const fromBelow = view.elevation < -0.1 ? -1 : 1;
  const step = (direction === "left" ? -1 : 1) * fromBelow * HALF_PI;
  return { ...levelView(view), azimuth: shortestAngle(0, view.azimuth + step) };
}

/**
 * Tips the view by 90 degrees to the neighbouring standard view in the screen direction of the arrow: the eye moves that way,
 * so its new direction is the screen direction itself. From the top view: down is Front, right is Right, up is Back, left is Left.
 * These are the same targets as a click on the axis end that lies in that direction. Null when the view is not a standard view.
 */
export function viewAfterTip(view: ViewState, direction: TipDirection): ViewState | null {
  if (standardViewOf(view) === null) return null;
  const basis = cameraBasis(view);
  const wanted: Vec3 = direction === "up" ? basis.up : direction === "down" ? scale(basis.up, -1) : direction === "right" ? basis.right : scale(basis.right, -1);
  let best: AxisKey = axisKeys[0]!;
  for (const key of axisKeys) if (dot(wanted, axisVector[key]) > dot(wanted, axisVector[best])) best = key;
  return viewFromAxis(view, best);
}

/** The start direction (front, right, above), upright: the standard isometric view. Target, zoom and projection stay. */
export function homeView(view: ViewState): ViewState {
  return { ...levelView(view), azimuth: HOME_AZIMUTH, elevation: HOME_ELEVATION };
}

/** A viewing direction the user set as the start view: from the target towards the eye, and the direction up on the screen. */
export interface StartDirection {
  direction: Vec3;
  up: Vec3;
}

/**
 * The view turned to the start direction of the document (the standard isometric one without own start direction). Target, zoom
 * and projection stay, so a fit afterwards frames everything from that direction. A direction that cannot be turned to (zero, not
 * finite) leaves the isometric one.
 */
export function startDirectionView(view: ViewState, start: StartDirection | null): ViewState {
  if (!start) return homeView(view);
  const usable = (v: Vec3) => v.every(Number.isFinite) && length(v) > 1e-12;
  if (!usable(start.direction) || !usable(start.up)) return homeView(view);
  return viewFromOrientation(withRoll(view, 0), view.target, scale(start.direction, -1), start.up);
}

/** The start direction a camera stands in (its viewing direction and up vector): what "Aktuelle Ansicht als Startansicht festlegen" keeps. */
export function startDirectionOfView(view: ViewState): StartDirection {
  const b = cameraBasis(view);
  return { direction: scale(b.forward, -1), up: b.up };
}

// --- transitions ------------------------------------------------------------------------------------------------

export const easeInOutCubic = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Angle difference b - a folded into (-pi, pi]: the short way round. */
export function shortestAngle(a: number, b: number): number {
  return normalizeAngle(b - a);
}

/** The orientation of a view as a unit quaternion (columns right, up, back). */
function orientationOf(view: ViewState) {
  const b = cameraBasis(view);
  return quatFromBasis(b.right, b.up, scale(b.forward, -1));
}

/**
 * Between two views (t in 0..1); the distance changes in a geometric way, the projection is the second view's. Two upright views
 * turn by their angles (the azimuth the short way, the elevation straight), so the view stays upright on the way; when either is
 * rolled the orientation turns the short way at a constant speed (a levelling turns only about the viewing direction).
 */
export function interpolateView(a: ViewState, b: ViewState, t: number): ViewState {
  const target: Vec3 = [a.target[0] + (b.target[0] - a.target[0]) * t, a.target[1] + (b.target[1] - a.target[1]) * t, a.target[2] + (b.target[2] - a.target[2]) * t];
  const distance = a.distance * Math.pow(b.distance / a.distance, t);
  const projection = b.projection ?? "perspective";
  if (!a.roll && !b.roll) {
    return withProjection({ target, azimuth: a.azimuth + shortestAngle(a.azimuth, b.azimuth) * t, elevation: a.elevation + (b.elevation - a.elevation) * t, distance }, projection);
  }
  if (t >= 1) return { ...b, target: [...b.target] };
  const q = quatSlerp(orientationOf(a), orientationOf(b), t);
  const base = withProjection({ target, azimuth: 0, elevation: 0, distance }, projection);
  return viewFromOrientation(base, target, quatRotate(q, [0, 0, -1]), quatRotate(q, [0, 1, 0]));
}

export function viewsAreEqual(a: ViewState, b: ViewState, eps = 1e-9): boolean {
  return (
    Math.abs(a.azimuth - b.azimuth) < eps &&
    Math.abs(a.elevation - b.elevation) < eps &&
    Math.abs(shortestAngle(a.roll ?? 0, b.roll ?? 0)) < eps &&
    (a.projection ?? "perspective") === (b.projection ?? "perspective") &&
    Math.abs(a.distance - b.distance) < eps * Math.max(1, a.distance) &&
    length(sub(a.target, b.target)) < eps * Math.max(1, a.distance)
  );
}
