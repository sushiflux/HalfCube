// Graphics options of the 3D view: tone mapping, environment light, the ground shadow, the render resolution, the rest
// image, ambient occlusion, reflections, and how translucent bodies are ordered. Pure functions and tables, tested in Node; three-viewport.ts applies them. Every colour,
// opacity and strength the effects use comes from the theme (ViewportStyle.lighting); these options only switch them.
import type { Bounds, Vec3 } from "./math.ts";
import { isEmptyBounds } from "./math.ts";
import { REST_SAMPLE_CHOICES } from "./accumulation.ts";

export interface GraphicsOptions {
  /**
   * Highlight compression of lit bodies: colours stay exactly as they are up to TONE_KNEE (linear) and only brighter light is
   * rolled off smoothly instead of clipping (the shoulder of Khronos PBR Neutral, without its toe). Applied in the body shader
   * only: lines, grid, fills and the background keep their theme colours. See toneCurve.
   */
  toneMapping: boolean;
  /** Soft light from an environment (three.js RoomEnvironment, generated, no image file), added to the sky and key light. */
  environment: boolean;
  /**
   * A ground plane under the lowest point of the visible bodies that catches their shadows from a light straight above, fixed in the
   * world (never a sun position or geodata). The ground draws nothing but the shadow; its shadow map is rendered only when the bodies
   * change, so orbiting costs one texture lookup per ground pixel.
   */
  groundShadow: boolean;
  /** Side of the square shadow map in texels (512 to 4096). */
  shadowMapSize: number;
  /** Render resolution per axis relative to the screen (1 to 2): above 1 the view is drawn larger and scaled down (supersampling). */
  resolutionScale: number;
  /**
   * Rest image (accumulation.ts): while camera and scene stand still, this many frames with sub-pixel shifted projections are
   * averaged with equal weights (0, 16, 32 or 64; 0 = MSAA 4x only). While the camera moves the view draws MSAA 4x.
   */
  restSamples: number;
  /**
   * Ambient occlusion (three.js GTAO): corners, fillets and holes get a little less of the soft light. Only at rest, from the first rest
   * frame on. Strength and radius come from the theme (ViewportLighting.aoStrength, aoRadius).
   */
  ambientOcclusion: boolean;
  /**
   * Screen-space reflections (three.js SSRNode) on the bodies and the ground, computed in every rest frame from that frame's own depth,
   * normals and colours; nothing is carried over from an earlier frame. Strengths come from the theme.
   */
  reflections: boolean;
}

/** The look the view had before these options existed: everything off, so tests and screenshots of that look stay valid. */
export const BASE_GRAPHICS: GraphicsOptions = {
  toneMapping: false, environment: false, groundShadow: false, shadowMapSize: 2048, resolutionScale: 1, restSamples: 0, ambientOcclusion: false, reflections: false,
};

export type GraphicsQuality = "standard" | "high" | "maximum";
export const graphicsQualities: readonly GraphicsQuality[] = ["standard", "high", "maximum"];

/**
 * Defaults of the quality levels, measured 2026-11-28 in the real program (Electron, a fast desktop graphics card, 1.5 device px
 * per CSS px, 120 Hz screen; a 500 000-triangle torus and a normal part, WebGPU and WebGL2):
 * - Orbiting costs the same in every level as with these three off (0.2 to 1.5 ms per frame): the rest image, ambient occlusion and
 *   reflections are drawn only at rest, a moving frame goes straight to the screen. High adds the environment light and a finer
 *   shadow; Maximum draws at twice the resolution per axis (about four times the fill work).
 * - At rest one sample per screen frame, 0.3 to 1.7 ms each: the image is finished 150 ms after the camera stops plus one screen
 *   frame per sample (16 samples about 0.3 s at 120 Hz, 32 about 0.45 s, 64 about 0.7 s), then the view stops drawing.
 * - 32 samples give the same smooth edge as 64 (largest step of the edge profile 0.074 against 0.194 with MSAA 4x alone), so no
 *   level uses 64. Ambient occlusion adds 0.1 to 0.3 ms per sample on the normal part.
 * - Reflections stay off in every level: with the theme values that keep line and face colours within 4 levels they change the
 *   ground by only 1 to 5 levels; they are an option of their own.
 */
export const graphicsPresets: Record<GraphicsQuality, GraphicsOptions> = {
  standard: { toneMapping: true, environment: false, groundShadow: true, shadowMapSize: 1024, resolutionScale: 1, restSamples: 16, ambientOcclusion: false, reflections: false },
  high: { toneMapping: true, environment: true, groundShadow: true, shadowMapSize: 2048, resolutionScale: 1, restSamples: 32, ambientOcclusion: true, reflections: false },
  maximum: { toneMapping: true, environment: true, groundShadow: true, shadowMapSize: 4096, resolutionScale: 2, restSamples: 32, ambientOcclusion: true, reflections: false },
};

export const graphicsForQuality = (q: GraphicsQuality): GraphicsOptions => ({ ...graphicsPresets[q] });

export const MIN_SHADOW_MAP = 512;
export const MAX_SHADOW_MAP = 4096;
export const MAX_RESOLUTION_SCALE = 2;

/** The rest-image sample count nearest to `n` among REST_SAMPLE_CHOICES (not a number = base). */
export function normalizeRestSamples(n: number, base: number): number {
  const v = Number.isFinite(n) ? n : base;
  let best: number = REST_SAMPLE_CHOICES[0];
  for (const c of REST_SAMPLE_CHOICES) if (Math.abs(c - v) < Math.abs(best - v)) best = c;
  return best;
}

/** Options with every value in its range: the shadow map a power of two from 512 to 4096, the scale from 1 to 2, the rest samples one of REST_SAMPLE_CHOICES. */
export function normalizeGraphics(g: Partial<GraphicsOptions>, base: GraphicsOptions = BASE_GRAPHICS): GraphicsOptions {
  const merged = { ...base, ...g };
  const size = Number.isFinite(merged.shadowMapSize) ? merged.shadowMapSize : base.shadowMapSize;
  const pow = 2 ** Math.round(Math.log2(Math.min(MAX_SHADOW_MAP, Math.max(MIN_SHADOW_MAP, size))));
  const scale = Number.isFinite(merged.resolutionScale) ? Math.min(MAX_RESOLUTION_SCALE, Math.max(1, merged.resolutionScale)) : 1;
  return {
    toneMapping: merged.toneMapping === true,
    environment: merged.environment === true,
    groundShadow: merged.groundShadow === true,
    shadowMapSize: pow,
    resolutionScale: scale,
    restSamples: normalizeRestSamples(merged.restSamples, base.restSamples),
    ambientOcclusion: merged.ambientOcclusion === true,
    reflections: merged.reflections === true,
  };
}

export const graphicsEqual = (a: GraphicsOptions, b: GraphicsOptions): boolean => (Object.keys(BASE_GRAPHICS) as (keyof GraphicsOptions)[]).every((k) => a[k] === b[k]);

/** True when the options need the rest pipeline (three-quality.ts) instead of drawing straight to the screen. */
export const needsRestPipeline = (g: GraphicsOptions): boolean => g.restSamples > 0 || g.ambientOcclusion || g.reflections;

/**
 * Where the sky light of the bodies comes from: straight above. The world is Z up; a hemisphere light looks along +Y unless it is moved,
 * and the faces that face up would then get no more of the sky than the ones that face to the side.
 */
export const SKY_DIRECTION: Vec3 = [0, 0, 1];

// --- tone curve ---------------------------------------------------------------------------------------------------

/** Linear value below which colours pass unchanged (the start of compression of Khronos PBR Neutral, 0.8 - 0.04). */
export const TONE_KNEE = 0.76;
/**
 * How much a compressed highlight is pulled towards white. Khronos PBR Neutral uses 0.15; that turns a bright saturated colour visibly
 * paler and moves its hue (an orange face by about 4 degrees), and bodies are lit up to the knee and beyond, so the pull is kept small.
 */
export const TONE_DESATURATION = 0.04;

/**
 * The tone curve of the body shader, in linear RGB, after `exposure`: the identity while the brightest channel is below TONE_KNEE;
 * above it the brightest channel is rolled off towards 1 (never reaching it) and the colour is scaled with it, so hue and the ratio
 * of the channels stay, plus a slight pull towards white for very bright light. Khronos PBR Neutral without the toe: Neutral
 * subtracts up to 0.04 from every channel to deepen shadows, which would darken the theme's body colours.
 */
export function toneCurve(rgb: Vec3, exposure = 1): Vec3 {
  const c: [number, number, number] = [rgb[0] * exposure, rgb[1] * exposure, rgb[2] * exposure];
  const peak = Math.max(c[0], c[1], c[2]);
  if (peak < TONE_KNEE) return c;
  const d = 1 - TONE_KNEE;
  const newPeak = 1 - (d * d) / (peak + d - TONE_KNEE);
  const s = newPeak / peak;
  const g = 1 - 1 / (TONE_DESATURATION * (peak - newPeak) + 1);
  return [c[0] * s * (1 - g) + newPeak * g, c[1] * s * (1 - g) + newPeak * g, c[2] * s * (1 - g) + newPeak * g];
}

// --- ground plane -----------------------------------------------------------------------------------------------

/** The ground lies this share of the bodies' size below their lowest point (at least GROUND_GAP_MIN_MM), so it never touches a face. */
export const GROUND_GAP_SHARE = 1e-3;
export const GROUND_GAP_MIN_MM = 1e-3;
/** Half the side of the ground, as a multiple of the bodies' horizontal radius (the shadow then never reaches its edge). */
export const GROUND_EXTENT = 3;

export interface GroundPlacement {
  /** Middle of the ground square (under the middle of the bodies), world mm. */
  center: Vec3;
  /** Half its side, mm. */
  half: number;
  /** Bounds of the square, for the depth range of the camera. */
  bounds: Bounds;
}

/**
 * Where the ground goes: a horizontal square (Z up) just below the lowest point of the visible bodies, centred under them. It
 * depends on the bodies alone, never on the camera, a sun position or geodata. Null without bodies.
 */
export function groundPlacement(bodies: Bounds): GroundPlacement | null {
  if (isEmptyBounds(bodies)) return null;
  const sx = bodies.max[0] - bodies.min[0], sy = bodies.max[1] - bodies.min[1], sz = bodies.max[2] - bodies.min[2];
  const size = Math.max(sx, sy, sz, 1e-6);
  const z = bodies.min[2] - Math.max(size * GROUND_GAP_SHARE, GROUND_GAP_MIN_MM);
  const cx = (bodies.min[0] + bodies.max[0]) / 2, cy = (bodies.min[1] + bodies.max[1]) / 2;
  const half = Math.max(Math.hypot(sx, sy) / 2, size / 2) * GROUND_EXTENT;
  return { center: [cx, cy, z], half, bounds: { min: [cx - half, cy - half, z], max: [cx + half, cy + half, z] } };
}

/**
 * The direction the ground-shadow light shines in (unit vector, world, Z up): from above, tilted a little towards the back right, so
 * the shadow shows beside a part and not only under it, where the part itself would hide it. Fixed in the world: it never follows the
 * camera, a sun position, a date or geodata.
 */
export const SHADOW_LIGHT_DIRECTION: Vec3 = (() => {
  const d: Vec3 = [0.2, 0.3, -1];
  const n = Math.hypot(...d);
  return [d[0] / n, d[1] / n, d[2] / n];
})();

/** The orthographic camera of the shadow light, in world mm: where it stands, where it looks, and its box in its own axes. */
export interface ShadowFrustum {
  position: Vec3;
  target: Vec3;
  /** The camera's up vector (its look-at uses it). */
  up: Vec3;
  left: number;
  right: number;
  top: number;
  bottom: number;
  near: number;
  far: number;
}

const sub3 = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot3 = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit3 = (a: Vec3): Vec3 => {
  const n = Math.hypot(...a) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};

/**
 * The shadow camera for the light along `dir`: a box that holds the bodies and the shadow they throw on the ground (each corner of
 * their bounds and its projection along `dir` onto the ground), grown by `margin` so the soft edge of a shadow is not cut off. The
 * camera axes follow three.js's look-at (z = from target to eye, x = up × z, y = z × x), so the values can be used as they are.
 */
export function shadowFrustum(bodies: Bounds, ground: GroundPlacement, dir: Vec3 = SHADOW_LIGHT_DIRECTION, margin = 1.08): ShadowFrustum {
  const gz = ground.center[2];
  const points: Vec3[] = [];
  for (let i = 0; i < 8; i++) {
    const p: Vec3 = [(i & 1 ? bodies.max : bodies.min)[0], (i & 2 ? bodies.max : bodies.min)[1], (i & 4 ? bodies.max : bodies.min)[2]];
    points.push(p);
    const t = (p[2] - gz) / -dir[2];
    points.push([p[0] + dir[0] * t, p[1] + dir[1] * t, gz]);
  }
  const mid: [number, number, number] = [0, 0, 0];
  for (const p of points) for (let k = 0; k < 3; k++) mid[k] = mid[k]! + p[k]! / points.length;
  const reach = Math.max(...points.map((p) => Math.hypot(...sub3(p, mid)))) + 1e-3;
  // The eye stands back along the light, beyond every point.
  const position: Vec3 = [mid[0] - dir[0] * reach * 2, mid[1] - dir[1] * reach * 2, mid[2] - dir[2] * reach * 2];
  const up: Vec3 = [0, 1, 0];
  const z = unit3(sub3(position, mid));
  const x = unit3(cross3(up, z));
  const y = cross3(z, x);
  let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity, near = Infinity, far = -Infinity;
  for (const p of points) {
    const v = sub3(p, position);
    const px = dot3(v, x), py = dot3(v, y), depth = -dot3(v, z);
    left = Math.min(left, px);
    right = Math.max(right, px);
    bottom = Math.min(bottom, py);
    top = Math.max(top, py);
    near = Math.min(near, depth);
    far = Math.max(far, depth);
  }
  // The whole ground square lies inside the depth range, so no part of it falls behind the far plane (it would read as shadowed
  // there); its sides may lie outside the box, which three.js treats as lit.
  const [gx, gy] = ground.center;
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    const depth = -dot3(sub3([gx + sx * ground.half, gy + sy * ground.half, gz], position), z);
    near = Math.min(near, depth);
    far = Math.max(far, depth);
  }
  const cxm = (left + right) / 2, cym = (top + bottom) / 2;
  const hx = ((right - left) / 2) * margin + 1e-3, hy = ((top - bottom) / 2) * margin + 1e-3;
  const pad = (far - near) * 0.05 + 1e-3;
  return { position, target: mid, up, left: cxm - hx, right: cxm + hx, bottom: cym - hy, top: cym + hy, near: Math.max(0, near - pad), far: far + pad };
}

// --- translucent bodies -------------------------------------------------------------------------------------------

export interface OrderItem {
  bounds: Bounds;
}

/**
 * True when `a` is in front of `b` seen from `eye`, for two bodies whose boxes do not overlap: along an axis that separates the
 * boxes, the box on the eye's side is in front (every ray from the eye to the other box crosses that box's side first). Null when no
 * axis separates them with the eye outside the gap (then either the boxes overlap, or the eye lies between them along the
 * separating axis, where the two are seen on opposite sides of the gap and cannot cover each other: any order is right).
 */
export function inFrontOf(a: Bounds, b: Bounds, eye: Vec3): boolean | null {
  for (let k = 0; k < 3; k++) {
    if (a.max[k]! <= b.min[k]!) {
      // a lies below b along k.
      if (eye[k]! <= a.max[k]!) return true;
      if (eye[k]! >= b.min[k]!) return false;
    } else if (b.max[k]! <= a.min[k]!) {
      if (eye[k]! <= b.max[k]!) return false;
      if (eye[k]! >= a.min[k]!) return true;
    }
  }
  return null;
}

/**
 * The drawing order of translucent bodies, back to front (indices into `items`). Bodies whose boxes are separated by an axis-aligned
 * plane are ordered by the side of that plane the eye is on, which is exact for them and changes only while the two cannot overlap on
 * the screen, so the order never flips visibly while orbiting. Overlapping boxes fall back to the distance of their centres. The
 * pairwise rule is completed into an order by insertion (stable for the same input).
 */
export function translucentOrder(items: readonly OrderItem[], eye: Vec3): number[] {
  const centreDistance = (b: Bounds) => Math.hypot((b.min[0] + b.max[0]) / 2 - eye[0], (b.min[1] + b.max[1]) / 2 - eye[1], (b.min[2] + b.max[2]) / 2 - eye[2]);
  // true when i must be drawn before j (i is behind j).
  const behind = (i: number, j: number): boolean => {
    const front = inFrontOf(items[i]!.bounds, items[j]!.bounds, eye);
    if (front !== null) return !front;
    return centreDistance(items[i]!.bounds) > centreDistance(items[j]!.bounds);
  };
  const order: number[] = [];
  for (let i = 0; i < items.length; i++) {
    // Insert i before the first body it lies behind.
    let at = order.length;
    for (let p = 0; p < order.length; p++) {
      if (behind(i, order[p]!)) {
        at = p;
        break;
      }
    }
    order.splice(at, 0, i);
  }
  return order;
}

/** A body's opacity from the host (undefined or not a number = opaque), kept in 0 .. 1; at 1 the body is drawn opaque. */
export function bodyOpacity(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 1;
  return Math.min(1, Math.max(0, value));
}

// --- ambient occlusion and reflections ------------------------------------------------------------------------------------

/** Reach of the ambient occlusion in view units (mm): the theme's share of the camera distance, so it keeps its size on the screen. */
export function aoRadiusMm(share: number, viewDistance: number): number {
  return Math.max(1e-6, share * Math.max(viewDistance, 1e-6));
}

/** How far a reflected ray reaches (mm): the theme's share of the bodies' size (half the diagonal of their box). */
export function reflectionReachMm(share: number, bodiesRadius: number): number {
  return Math.max(1e-3, share * Math.max(bodiesRadius, 1e-3));
}

/** From the first to the second roughness the screen-space reflections of an appearance fade out. */
const REFLECTING_ROUGHNESS = [0.3, 0.6] as const;

/**
 * The share of the theme's reflection strength a surface of this roughness keeps. The reflections are a sharp mirror picture, which only a smooth surface
 * shows: polished and satin surfaces mirror in full, plaster, concrete and raw wood not at all. A blurred mirror picture would need further passes per frame.
 */
export function reflectionShare(roughness: number): number {
  const t = Math.min(1, Math.max(0, (roughness - REFLECTING_ROUGHNESS[0]) / (REFLECTING_ROUGHNESS[1] - REFLECTING_ROUGHNESS[0])));
  return 1 - t * t * (3 - 2 * t);
}

const reflectDir = (i: Vec3, n: Vec3): Vec3 => {
  const d = 2 * (i[0] * n[0] + i[1] * n[1] + i[2] * n[2]);
  return [i[0] - d * n[0], i[1] - d * n[1], i[2] - d * n[2]];
};

/**
 * The share of the reflected picture a pixel shows, as three-quality.ts weighs it: the surface's strength, times a Fresnel-like
 * term (dot(I, R) + 1) / 2 that is 0 for a head-on view and 1 at grazing angles, times (1 - d / reach)² for the distance d of the hit from
 * the surface plane (the fade of three.js SSRNode, mirror mode). `incident` is the unit view ray towards the surface, `normal` the unit surface normal,
 * `hitDistance` the distance from the surface point to the hit point (0 = no hit). The composite needs it to fade the surface by the
 * same share the reflection is added with: shown = surface * (1 - w) + reflection * w.
 */
export function reflectionWeight(strength: number, incident: Vec3, normal: Vec3, hitDistance: number, reach: number): number {
  if (!(hitDistance > 0) || strength <= 0) return 0;
  const r = reflectDir(incident, normal);
  const fresnel = (incident[0] * r[0] + incident[1] * r[1] + incident[2] * r[2] + 1) / 2;
  // The hit lies on the reflected ray: its distance from the surface plane is the ray length times the ray's share along the normal.
  const planeDistance = hitDistance * Math.max(0, r[0] * normal[0] + r[1] * normal[1] + r[2] * normal[2]);
  const ratio = Math.max(0, 1 - planeDistance / reach);
  return Math.min(1, strength * fresnel * ratio * ratio);
}
