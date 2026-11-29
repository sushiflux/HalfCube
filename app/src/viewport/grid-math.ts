// Layout of the ground grid: which spacing it has, where the quad that carries it sits, and how far it reaches. Pure functions
// (no three.js, no DOM), tested in Node. The lines themselves are drawn by a shader (three-grid.ts) that evaluates them per pixel,
// so the grid has no edge: it covers the whole plane and only fades out far away, where lines would be too dense to draw cleanly.
import { cameraBasis, isOrthographic, pixelsPerWorld, tanHalfFov, type Lens, type ViewState } from "./camera.ts";
import { add, dot, scale, sub, type Vec3 } from "./math.ts";
import type { Frame3 } from "./sketch/frame.ts";

/** The grid fades out completely at this many times the larger one of the zoom distance and the eye's height above the plane. */
export const REACH_FACTOR = 60;
/** The fade by distance starts at this fraction of the reach. */
export const REACH_FADE_START = 0.5;
/** Lines of one level that are at least this many pixels apart are drawn fully ... */
export const DENSE_FULL_PX = 12;
/** ... and lines closer than this are not drawn at all (in between they fade). */
export const DENSE_NONE_PX = 4;

/** The most levels of lines the grid draws at the same time (see gridLevels: never more than four are needed). */
export const MAX_GRID_LEVELS = 5;
/** A level of lines starts to appear when its lines are this many pixels apart ... */
export const LEVEL_FADE_IN_START_PX = 10;
/** ... and is fully there at this spacing, a comfortable distance between two lines. */
export const LEVEL_FADE_IN_FULL_PX = 36;
/** Lines closer than this look like fine lines (the minor line style) ... */
export const LEVEL_MINOR_PX = 48;
/** ... and lines at least this far apart look like coarse lines (the major style); in between the look blends. */
export const LEVEL_MAJOR_PX = 200;

/** Distance between two lines of level n, mm: ... 0.1, 0.5, 1, 5, 10, 50, 100 ... (the factor alternates 5 and 2). */
export function levelSpacing(n: number): number {
  const decade = Math.floor(n / 2);
  const base = decade >= 0 ? Math.pow(10, decade) : 1 / Math.pow(10, -decade);
  return n % 2 === 0 ? base : 5 * base;
}

export interface GridLevel {
  /** Distance between two lines of this level, mm. Every line of a coarser level is also a line of this one. */
  spacing: number;
  /** 0 when the level's lines are too close on the screen to show, 1 when they are far enough apart; continuous in between. */
  opacity: number;
  /** 0 = look of a fine line, 1 = look of a coarse line; continuous. */
  major: number;
  /**
   * How many lines of this level lie between two lines of the next coarser level that is drawn (2 or 5), 0 for the coarsest drawn
   * level. The lines of the coarser level are drawn by that level alone: this one leaves out every n-th line, so a line is never
   * drawn twice on top of itself and does not change when a level joins or leaves.
   */
  coarser: number;
}

/**
 * The levels of lines for a zoom: from the finest level whose lines are still a few pixels apart up to the first level whose lines
 * look fully coarse (the levels beyond it have the same look and their lines already belong to it). Finest level first. Each level
 * fades in with its screen spacing and its look moves from fine to coarse with it, so zooming in subdivides every cell into finer
 * ones without a switch, and zooming out merges them again. The input is the pixels per mm at the zoom distance (pixelsPerWorld of
 * the view's distance to its target): the levels depend on the zoom alone, never on what the camera sees of the plane.
 */
export function gridLevels(pxPerMm: number): GridLevel[] {
  const ppm = Math.max(1e-12, pxPerMm);
  // The first level that has any opacity: its lines are more than LEVEL_FADE_IN_START_PX apart. Two levels per decade.
  let n = Math.floor(2 * Math.log10(LEVEL_FADE_IN_START_PX / ppm)) - 2;
  while (levelSpacing(n) * ppm <= LEVEL_FADE_IN_START_PX) n++;
  const levels: GridLevel[] = [];
  for (; levels.length < MAX_GRID_LEVELS; n++) {
    const spacing = levelSpacing(n);
    const px = spacing * ppm;
    levels.push({ spacing, opacity: smooth(clamp01((px - LEVEL_FADE_IN_START_PX) / (LEVEL_FADE_IN_FULL_PX - LEVEL_FADE_IN_START_PX))), major: smooth(clamp01((px - LEVEL_MINOR_PX) / (LEVEL_MAJOR_PX - LEVEL_MINOR_PX))), coarser: 0 });
    if (px >= LEVEL_MAJOR_PX) break;
  }
  for (let i = 0; i + 1 < levels.length; i++) levels[i]!.coarser = Math.round(levels[i + 1]!.spacing / levels[i]!.spacing);
  return levels;
}

export interface GridLayout {
  /** The levels of lines, finest first (see gridLevels). Derived from the zoom distance (the view's distance to its target) only. */
  levels: GridLevel[];
  /** The coarsest spacing: the quad's middle is a multiple of it, so it is a multiple of every level's spacing. */
  snap: number;
  /** Middle of the quad in the plane's own coordinates. */
  centerU: number;
  centerV: number;
  /** Half the side of the quad, mm. */
  half: number;
  /** Distance from `fadeFrom` beyond which nothing of the grid is drawn, mm. */
  reach: number;
  /**
   * The world point the fade towards the far end is measured from: the eye in perspective; in orthographic (where the eye has no
   * place of its own) the point of the plane in the middle of the view.
   */
  fadeFrom: Vec3;
  /** The quad's middle in the world. */
  centerWorld: Vec3;
}

/**
 * The grid of a plane for a view. The levels come from the zoom distance alone (`view.distance`), never from what the camera sees
 * of the plane. `frame` is the plane (null = the XY plane through the origin). The quad is centred under the eye, snapped to a
 * multiple of the coarsest spacing so it moves in whole steps while the pattern itself stays put in the world. In orthographic the
 * quad is centred on the point of the plane in the middle of the view, and the reach follows the zoom alone.
 */
export function gridLayout(view: ViewState, lens: Lens, frame: Frame3 | null): GridLayout {
  const levels = gridLevels(pixelsPerWorld(lens, view.distance));
  const snap = levels[levels.length - 1]!.spacing;
  const basis = cameraBasis(view);
  const origin: Vec3 = frame ? frame.origin : [0, 0, 0];
  const normal: Vec3 = frame ? frame.normal : [0, 0, 1];
  const toPlane = (p: Vec3): [number, number, number] => {
    const rel = sub(p, origin);
    return frame ? [dot(rel, frame.u), dot(rel, frame.v), dot(rel, frame.normal)] : [rel[0], rel[1], rel[2]];
  };
  const fromPlane = (u: number, v: number): Vec3 => (frame ? add(origin, add(scale(frame.u, u), scale(frame.v, v))) : [u, v, 0]);
  let eu: number, ev: number, reach: number, fadeFrom: Vec3;
  if (isOrthographic(view)) {
    // The point of the plane on the viewing axis through the target (or the target's foot when the axis runs along the plane).
    const [tu, tv, th] = toPlane(view.target);
    const fn = dot(basis.forward, normal);
    const f = frame ? [dot(basis.forward, frame.u), dot(basis.forward, frame.v)] : [basis.forward[0], basis.forward[1]];
    const s = Math.abs(fn) > 1e-6 ? -th / fn : 0;
    eu = tu + f[0]! * s;
    ev = tv + f[1]! * s;
    reach = REACH_FACTOR * view.distance;
    fadeFrom = fromPlane(eu, ev);
  } else {
    const [pu, pv, height] = toPlane(basis.eye);
    eu = pu;
    ev = pv;
    reach = REACH_FACTOR * Math.max(view.distance, Math.abs(height));
    fadeFrom = basis.eye;
  }
  // A point of the plane within `reach` of the eye is within `reach` of the eye's foot point; the snap moves the centre by less
  // than one snap step, so this half size always covers it.
  const half = reach + 2 * snap;
  const centerU = Math.round(eu / snap) * snap, centerV = Math.round(ev / snap) * snap;
  return { levels, snap, centerU, centerV, half, reach, fadeFrom, centerWorld: fromPlane(centerU, centerV) };
}

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const smooth = (x: number): number => x * x * (3 - 2 * x);

/**
 * How visible the lines of one level are, from their distance on the screen (px between two neighbours): 1 when they are far apart
 * enough to be drawn cleanly, 0 when they would be a flicker. The shader computes the same with the pixel footprint of the plane.
 */
export function densityFade(spacingPx: number): number {
  if (!(spacingPx > DENSE_NONE_PX)) return 0;
  if (spacingPx >= DENSE_FULL_PX) return 1;
  return smooth((spacingPx - DENSE_NONE_PX) / (DENSE_FULL_PX - DENSE_NONE_PX));
}

/**
 * How much of a pixel a line covers when the line's centre is `distancePx` away from the pixel's centre (measured across the
 * line, in device pixels) and the line is `widthPx` wide. The line is the box of its width smeared over one pixel, so a row of
 * pixels spaced one apart always adds up to exactly the line's width, wherever the line falls between them: the line stays
 * unbroken at every slope and sub-pixel position. A line thinner than one pixel is drawn one pixel wide and paler by the same
 * ratio, which keeps its total ink and avoids dropouts. The shader (three-grid.ts) evaluates the same formula.
 */
export function lineCoverage(distancePx: number, widthPx: number): number {
  const drawn = Math.max(widthPx, 1);
  return clamp01(drawn * 0.5 + 0.5 - distancePx) * (widthPx / drawn);
}

/** 1 near the eye, falling to 0 at the reach: a safety net so the far end of the quad never shows. */
export function reachFade(distance: number, reach: number): number {
  if (!(reach > 0)) return 0;
  const t = (distance / reach - REACH_FADE_START) / (1 - REACH_FADE_START);
  if (t <= 0) return 1;
  if (t >= 1) return 0;
  return 1 - smooth(t);
}

/** The camera in the plane's own frame (u, v, normal), for the shader that works out what one pixel covers on the plane. */
export interface GridCamera {
  /** The eye: its u and v relative to the quad's middle, and its height above the plane (signed). */
  eye: Vec3;
  /** The viewing direction (unit). */
  forward: Vec3;
  /** How the ray direction changes from one device pixel to the next, to the right and upward. */
  stepX: Vec3;
  stepY: Vec3;
  /**
   * Orthographic: what one device pixel covers on the plane along u and v (mm), the same everywhere on the plane; the shader then
   * uses it instead of the perspective formula. Null in perspective. Very large (not infinite) when the plane is seen edge-on.
   */
  orthoFootprint: [number, number] | null;
  /**
   * Orthographic: how far the hit on the plane moves (u and v, mm) for one device pixel to the right and one upward, the same
   * everywhere on the plane. Null in perspective (planeShift works it out per point there).
   */
  orthoMove: [[number, number], [number, number]] | null;
}

/** Stands in for an infinite footprint in a uniform (a plane seen exactly edge-on). */
const HUGE_FOOTPRINT = 1e30;

/**
 * The camera of `view` seen from the plane `frame` (null = XY) with the quad centred at (layout.centerU, layout.centerV).
 * `pixelRatio` is device pixels per CSS pixel: line widths and the fade are measured in device pixels.
 */
export function gridCamera(view: ViewState, lens: Lens, frame: Frame3 | null, layout: Pick<GridLayout, "centerU" | "centerV">, pixelRatio: number): GridCamera {
  const b = cameraBasis(view);
  const inFrame = (v: Vec3): Vec3 => (frame ? [dot(v, frame.u), dot(v, frame.v), dot(v, frame.normal)] : v);
  const rel = frame ? sub(b.eye, frame.origin) : b.eye;
  const eye = inFrame(rel);
  const tanY = tanHalfFov(lens);
  const tanX = tanY * (lens.width / Math.max(1, lens.height));
  const stepX = scale(inFrame(b.right), (2 * tanX) / Math.max(1, lens.width * pixelRatio));
  const stepY = scale(inFrame(b.up), (2 * tanY) / Math.max(1, lens.height * pixelRatio));
  const forward = inFrame(b.forward);
  let orthoFootprint: [number, number] | null = null;
  let orthoMove: [[number, number], [number, number]] | null = null;
  if (isOrthographic(view)) {
    // Parallel rays: a pixel step moves the ray's start by `step` (mm) and its hit on the plane by step - forward * step.n / forward.n.
    const mmPerPx = (2 * view.distance * tanY) / Math.max(1, lens.height * pixelRatio);
    const sx = scale(inFrame(b.right), mmPerPx), sy = scale(inFrame(b.up), mmPerPx);
    if (Math.abs(forward[2]) < 1e-12) {
      orthoFootprint = [HUGE_FOOTPRINT, HUGE_FOOTPRINT];
      orthoMove = [[0, 0], [0, 0]];
    } else {
      const along = (s: Vec3): Vec3 => [s[0] - (forward[0] * s[2]) / forward[2], s[1] - (forward[1] * s[2]) / forward[2], 0];
      const dx = along(sx), dy = along(sy);
      orthoFootprint = [Math.min(HUGE_FOOTPRINT, Math.hypot(dx[0], dy[0])), Math.min(HUGE_FOOTPRINT, Math.hypot(dx[1], dy[1]))];
      orthoMove = [[dx[0], dx[1]], [dy[0], dy[1]]];
    }
  }
  return { eye: [eye[0] - layout.centerU, eye[1] - layout.centerV, eye[2]], forward, stepX, stepY, orthoFootprint, orthoMove };
}

/**
 * Where the plane point (u, v) (relative to the quad's middle) would be if the picture were not shifted: the point that the
 * unshifted projection shows at the pixel where the projection shifted by `jitterPx` (device pixels, x right, y up) shows (u, v).
 * The grid evaluates its lines there during the rest image (accumulation.ts): its lines are anti-aliased analytically already, and
 * without this the sub-pixel shifts would only blur them (a one-pixel line lost up to 20 levels of its core). First order in the
 * shift, which is a fraction of a pixel. The shader (three-grid.ts) evaluates the same formula.
 */
export function planeShift(camera: GridCamera, u: number, v: number, jitterPx: readonly [number, number]): [number, number] {
  if (camera.orthoMove) {
    const [mx, my] = camera.orthoMove;
    return [mx[0] * jitterPx[0] + my[0] * jitterPx[1], mx[1] * jitterPx[0] + my[1] * jitterPx[1]];
  }
  const q: Vec3 = [u - camera.eye[0], v - camera.eye[1], -camera.eye[2]];
  if (Math.abs(q[2]) < 1e-12) return [0, 0];
  const t = dot(q, camera.forward);
  const along = (step: Vec3): [number, number] => [t * (step[0] - (q[0] * step[2]) / q[2]), t * (step[1] - (q[1] * step[2]) / q[2])];
  const dx = along(camera.stepX);
  const dy = along(camera.stepY);
  return [dx[0] * jitterPx[0] + dy[0] * jitterPx[1], dx[1] * jitterPx[0] + dy[1] * jitterPx[1]];
}

/**
 * What one device pixel covers on the plane, in mm along u and v, at the plane point (u, v) given relative to the quad's middle.
 * The ray through that point has direction q = point - eye; its depth along the view is t = q . forward, and the point moves
 * with the pixel by t * (step - q * step.n / q.n) (the plane is n = 0). The shader (three-grid.ts) evaluates the same formula.
 * Infinite when the eye lies in the plane (the plane is seen edge-on). In orthographic it is the same everywhere (orthoFootprint).
 */
export function pixelFootprint(camera: GridCamera, u: number, v: number): [number, number] {
  if (camera.orthoFootprint) return camera.orthoFootprint[0] >= HUGE_FOOTPRINT ? [Infinity, Infinity] : [...camera.orthoFootprint];
  const q: Vec3 = [u - camera.eye[0], v - camera.eye[1], -camera.eye[2]];
  if (Math.abs(q[2]) < 1e-12) return [Infinity, Infinity];
  const t = dot(q, camera.forward);
  const along = (step: Vec3): Vec3 => [t * (step[0] - (q[0] * step[2]) / q[2]), t * (step[1] - (q[1] * step[2]) / q[2]), 0];
  const dx = along(camera.stepX);
  const dy = along(camera.stepY);
  return [Math.hypot(dx[0], dy[0]), Math.hypot(dx[1], dy[1])];
}
