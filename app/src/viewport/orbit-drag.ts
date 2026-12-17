// One orbit by dragging, from the press to the release, as pure math: the turn with a fixed up axis, the last bit to a straight view on release, the
// steps of 15 degrees and the free orbit. The 3D view, its further panes, the axis navigator, the orbit mode of the view bar and the touchpad all use it.
//
// Nothing holds the picture back while it turns. On release a direction that is at most RELEASE_ANGLE beside a straight one is made exactly straight:
// the turn (every 45 degrees) and the tilt (level, the isometric height, straight from above or below) each on its own. Straight from above or below the
// picture goes to the nearest quarter within RELEASE_QUARTER. Two exceptions: a drag that starts in a straight view and never leaves RELEASE_ANGLE is
// meant as a small turn and is kept; and steps end where they are.
//
// While a sketch is open on a plane that lies askew in space, "straight" means looking exactly onto the sketch: that is the only straight view then, so a
// release never carries the view away from the sketch plane, and the steps are counted from it. On a plane along the world axes the two are the same.
//
// The up axis stays upright. A view that is tilted to the side (a stored one, or one the free orbit left) comes upright over the first LEVEL_TRAVEL
// pixels of the drag, without a jump.
import { HALF_PI, HOME_ELEVATION, ORBIT_RADIANS_PER_PIXEL, alignedAxis, normalizeAngle, orbitFreeByAngles, shortestAngle, turnAboutPivot, viewNameOfAxis, type OrbitMode, type StandardViewName, type ViewState } from "./camera.ts";
import type { Vec3 } from "./math.ts";

const DEG = Math.PI / 180;
export const RELEASE_ANGLE = 6 * DEG;
export const RELEASE_QUARTER = 15 * DEG;
export const ORBIT_STEP = 15 * DEG;
export const LEVEL_TRAVEL = 40;
/** How long the last bit to the straight view takes. */
export const STRAIGHTEN_MS = 170;

const EIGHTH = Math.PI / 4;
const LEVELS = [-HALF_PI, -HOME_ELEVATION, 0, HOME_ELEVATION, HALF_PI];
const EXACT = 1e-6;

/** The viewing direction that looks straight onto an open sketch. */
export interface SketchDirection {
  azimuth: number;
  elevation: number;
}

const clampTilt = (e: number): number => Math.max(-HALF_PI, Math.min(HALF_PI, e));
const nearestTurn = (a: number): number => Math.round(a / EIGHTH) * EIGHTH;
const nearestTilt = (e: number): number => LEVELS.reduce((best, level) => (Math.abs(level - e) < Math.abs(best - e) ? level : best));
const atPole = (e: number): boolean => Math.abs(Math.abs(e) - HALF_PI) < EXACT;

/** Whether the direction onto the sketch is none of the world's own straight ones. */
function isAskew(d: SketchDirection): boolean {
  if (atPole(d.elevation)) return Math.abs(d.azimuth - Math.round(d.azimuth / HALF_PI) * HALF_PI) > EXACT;
  return Math.abs(d.azimuth - nearestTurn(d.azimuth)) > EXACT || Math.abs(d.elevation - nearestTilt(d.elevation)) > EXACT;
}

/** The turn and the tilt made straight where they are near enough. */
function straighten(azimuth: number, elevation: number, askew: SketchDirection | null): { azimuth: number; elevation: number } {
  if (askew) {
    const turn = shortestAngle(azimuth, askew.azimuth);
    const room = atPole(askew.elevation) ? RELEASE_QUARTER : RELEASE_ANGLE;
    return Math.abs(turn) <= room && Math.abs(askew.elevation - elevation) <= RELEASE_ANGLE ? { azimuth: azimuth + turn, elevation: askew.elevation } : { azimuth, elevation };
  }
  const level = nearestTilt(elevation);
  const tilt = Math.abs(level - elevation) <= RELEASE_ANGLE ? level : elevation;
  const turn = atPole(tilt) ? Math.round(azimuth / HALF_PI) * HALF_PI : nearestTurn(azimuth);
  return { azimuth: Math.abs(turn - azimuth) <= (atPole(tilt) ? RELEASE_QUARTER : RELEASE_ANGLE) ? turn : azimuth, elevation: tilt };
}

export interface OrbitDragOptions {
  mode: OrbitMode;
  /** The point that keeps its place on the screen; null: the view's target. */
  pivot: Vec3 | null;
  /** The direction onto the open sketch; null: no sketch is open. */
  sketch?: SketchDirection | null;
}

export class OrbitDrag {
  private readonly start: ViewState;
  private readonly mode: OrbitMode;
  readonly pivot: Vec3 | null;
  private readonly askew: SketchDirection | null;
  private now: ViewState;
  /** Where the mouse is, as angles (the picture may be at the nearest step). */
  private rawTurn: number;
  private rawTilt: number;
  private travel = 0;
  private stepped = false;
  /** The drag began in a straight view and has stayed close to it. */
  private small: boolean;
  /** Free orbit in steps: the turn that has not made a whole step yet. */
  private pending = { yaw: 0, pitch: 0 };

  constructor(start: ViewState, options: OrbitDragOptions) {
    this.start = start;
    this.now = start;
    this.mode = options.mode;
    this.pivot = options.pivot;
    this.askew = options.sketch && isAskew(options.sketch) ? options.sketch : null;
    this.rawTurn = start.azimuth;
    this.rawTilt = start.elevation;
    const at = straighten(start.azimuth, start.elevation, this.askew);
    this.small = !start.roll && Math.abs(at.azimuth - start.azimuth) < EXACT && Math.abs(at.elevation - start.elevation) < EXACT && this.isStraight(at.azimuth, at.elevation);
  }

  private isStraight(azimuth: number, elevation: number): boolean {
    if (this.askew) return Math.abs(shortestAngle(azimuth, this.askew.azimuth)) < EXACT && Math.abs(elevation - this.askew.elevation) < EXACT;
    return Math.abs(elevation - nearestTilt(elevation)) < EXACT && Math.abs(azimuth - nearestTurn(azimuth)) < EXACT;
  }

  get view(): ViewState {
    return this.now;
  }

  /** The mouse moved by these pixels; `steps`: the key for steps is held. Returns the view to show. */
  move(dxPx: number, dyPx: number, steps = false): ViewState {
    const dTurn = -dxPx * ORBIT_RADIANS_PER_PIXEL, dTilt = dyPx * ORBIT_RADIANS_PER_PIXEL;
    this.stepped = steps;
    if (this.mode === "free") return this.moveFree(dTurn, -dTilt, steps);
    this.travel += Math.hypot(dxPx, dyPx);
    this.rawTurn += dTurn;
    this.rawTilt = clampTilt(this.rawTilt + dTilt);
    if (steps) {
      const zeroTurn = this.askew?.azimuth ?? 0, zeroTilt = this.askew?.elevation ?? 0;
      const step = (raw: number, zero: number) => zero + Math.round((raw - zero) / ORBIT_STEP) * ORBIT_STEP;
      return this.show(step(this.rawTurn, zeroTurn), clampTilt(step(this.rawTilt, zeroTilt)));
    }
    if (Math.hypot(this.rawTurn - this.start.azimuth, this.rawTilt - this.start.elevation) > RELEASE_ANGLE) this.small = false;
    return this.show(this.rawTurn, this.rawTilt);
  }

  private moveFree(yaw: number, pitch: number, steps: boolean): ViewState {
    if (!steps) {
      this.pending = { yaw: 0, pitch: 0 };
      return (this.now = orbitFreeByAngles(this.now, yaw, pitch, this.pivot ?? undefined));
    }
    const whole = (angle: number) => Math.trunc(angle / ORBIT_STEP) * ORBIT_STEP;
    const y = this.pending.yaw + yaw, p = this.pending.pitch + pitch;
    this.pending = { yaw: y - whole(y), pitch: p - whole(p) };
    return (this.now = orbitFreeByAngles(this.now, whole(y), whole(p), this.pivot ?? undefined));
  }

  private show(azimuth: number, elevation: number, upright = false): ViewState {
    const left = upright ? 0 : Math.max(0, 1 - this.travel / LEVEL_TRAVEL);
    return (this.now = turnAboutPivot(this.start, azimuth, elevation, normalizeAngle(this.start.roll ?? 0) * left, this.pivot ?? undefined));
  }

  /** The straight view a release now leads to, or null when the view stays as it is. */
  goal(): ViewState | null {
    if (this.mode === "free" || this.travel === 0) return null;
    const { azimuth, elevation, roll } = this.now;
    const to = this.stepped || this.small ? { azimuth, elevation } : straighten(azimuth, elevation, this.askew);
    if (!roll && Math.abs(to.azimuth - azimuth) < EXACT && Math.abs(to.elevation - elevation) < EXACT) return null;
    return turnAboutPivot(this.start, to.azimuth, to.elevation, 0, this.pivot ?? undefined);
  }

  /** The name of the straight view a release leads to, or null when the view stays. */
  goalName(): StraightName | null {
    const goal = this.goal();
    return goal ? (straightNameOf(goal, this.askew) ?? { kind: "straight" }) : null;
  }
}

export type CornerSide = "front" | "frontRight" | "right" | "backRight" | "back" | "backLeft" | "left" | "frontLeft";
/** The name of a straight view: one of the six standard views, a side or corner seen from above, level or below, the view onto the open sketch, or one that is straight only in its turn or its tilt. */
export type StraightName = { kind: "standard"; view: StandardViewName } | { kind: "side"; side: CornerSide; tilt: "level" | "above" | "below" } | { kind: "sketch" } | { kind: "straight" };

const SIDES: readonly CornerSide[] = ["front", "frontRight", "right", "backRight", "back", "backLeft", "left", "frontLeft"];

export function straightNameOf(view: ViewState, sketch: SketchDirection | null = null, tolerance = 1e-3): StraightName | null {
  if (Math.abs(normalizeAngle(view.roll ?? 0)) > tolerance) return null;
  if (sketch && isAskew(sketch)) return Math.abs(shortestAngle(view.azimuth, sketch.azimuth)) <= tolerance && Math.abs(view.elevation - sketch.elevation) <= tolerance ? { kind: "sketch" } : null;
  const key = alignedAxis(view, tolerance);
  if (key === "+z" || key === "-z") return Math.abs(view.azimuth - Math.round(view.azimuth / HALF_PI) * HALF_PI) <= tolerance ? { kind: "standard", view: viewNameOfAxis[key] } : null;
  if (key) return { kind: "standard", view: viewNameOfAxis[key] };
  const turn = Math.round(view.azimuth / EIGHTH);
  if (Math.abs(view.azimuth - turn * EIGHTH) > tolerance) return null;
  const side = SIDES[((turn % 8) + 8) % 8]!;
  if (Math.abs(view.elevation) <= tolerance) return { kind: "side", side, tilt: "level" };
  if (Math.abs(Math.abs(view.elevation) - HOME_ELEVATION) <= tolerance) return { kind: "side", side, tilt: view.elevation > 0 ? "above" : "below" };
  return null;
}
