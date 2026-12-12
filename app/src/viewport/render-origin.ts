// Precision of the 3D view far from the world origin (camera-relative rendering). Pure functions, tested in Node.
//
// The GPU computes in 32-bit floats: about seven significant digits. A part at x = 500 000 mm has vertex coordinates whose last
// bit is worth 1/32 mm; once the camera is near it, the shader subtracts two such numbers (vertex minus eye) and keeps only the
// rounding noise of both, which changes with every camera move: the picture jitters. three.js's node materials build the
// model-view matrix on the GPU (cameraViewMatrix * modelWorldMatrix in float32, ModelNode.js `mediumpModelViewMatrix`), so a
// camera matrix with a large translation alone already loses the digits.
//
// The fix has two parts, both here:
// 1. The render origin follows the eye: every frame the whole world is drawn shifted by minus the camera position, so the
//    camera sits at (0, 0, 0) and its view matrix is a pure rotation. The shift is applied to the world group's matrix in
//    JavaScript, in 64-bit floats; what reaches the GPU per object is (object anchor - eye), a small number near the camera.
// 2. Vertex buffers are stored relative to an anchor near their own geometry (anchorOf), the anchor going into the object's
//    position. Near the origin the anchor is zero and the buffers are used as they are (no copy).
// Picking and every other CPU computation keep working on the world coordinates in 64-bit floats.
import type { Bounds, Vec3 } from "./math.ts";
import { isEmptyBounds } from "./math.ts";

/**
 * Below this distance from the world origin (mm, per axis) a buffer is used as it is: a float32 there resolves 1/8192 mm or
 * better, far below a pixel at any zoom the camera allows (MIN_DISTANCE 0.05 mm).
 */
export const REBASE_LIMIT_MM = 1024;

/**
 * The anchor of geometry with these bounds: zero near the origin, otherwise the bounds' centre rounded to the nearest float32. Being
 * a float32 itself, the anchor subtracts exactly from float32 world coordinates of the same magnitude (Sterbenz), so no precision
 * is lost on the way.
 */
export function anchorOf(bounds: Bounds): Vec3 {
  if (isEmptyBounds(bounds)) return [0, 0, 0];
  const c: [number, number, number] = [0, 0, 0];
  let far = false;
  for (let i = 0; i < 3; i++) {
    const mid = (bounds.min[i]! + bounds.max[i]!) / 2;
    if (Math.abs(bounds.min[i]!) > REBASE_LIMIT_MM || Math.abs(bounds.max[i]!) > REBASE_LIMIT_MM) far = true;
    c[i] = mid;
  }
  if (!far) return [0, 0, 0];
  return [roundAnchor(c[0]), roundAnchor(c[1]), roundAnchor(c[2])];
}

/** A coordinate as the nearest float32 (zero near the origin). */
function roundAnchor(v: number): number {
  return Math.abs(v) < REBASE_LIMIT_MM ? 0 : Math.fround(v);
}

export const isZeroAnchor = (a: Vec3): boolean => a[0] === 0 && a[1] === 0 && a[2] === 0;

/** Bounds of xyz triples (any typed or plain array). */
export function boundsOfXyz(p: ArrayLike<number>): Bounds {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 2 < p.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = p[i + k]!;
      if (v < min[k]!) min[k] = v;
      if (v > max[k]!) max[k] = v;
    }
  }
  return { min, max };
}

export interface Rebased {
  /** xyz relative to `anchor`; the input itself when the anchor is zero and the input is a Float32Array. */
  positions: Float32Array;
  /** Where the buffer's own origin lies in the world (mm, 64-bit). */
  anchor: Vec3;
}

/**
 * World xyz triples as a buffer relative to its anchor. A Float32Array near the origin comes back unchanged (no copy); anything
 * else is written once into a new Float32Array as (p - anchor), computed in 64-bit floats, so values computed in 64 bits (sketch
 * geometry from its plane) keep their full precision and float32 inputs lose nothing.
 */
export function rebase(positions: ArrayLike<number>, bounds: Bounds = boundsOfXyz(positions)): Rebased {
  const anchor = anchorOf(bounds);
  if (isZeroAnchor(anchor) && positions instanceof Float32Array) return { positions, anchor };
  const out = new Float32Array(positions.length);
  for (let i = 0; i + 2 < positions.length; i += 3) {
    out[i] = positions[i]! - anchor[0];
    out[i + 1] = positions[i + 1]! - anchor[1];
    out[i + 2] = positions[i + 2]! - anchor[2];
  }
  return { positions: out, anchor };
}

/**
 * What the GPU gets as the translation of an object with this anchor while the eye is at `eye`: (anchor - eye), computed in 64 bits
 * and rounded once to float32. The error of the drawn position is the rounding of that small number, not of the world coordinates.
 */
export function gpuTranslation(anchor: Vec3, eye: Vec3): Vec3 {
  return [Math.fround(anchor[0] - eye[0]), Math.fround(anchor[1] - eye[1]), Math.fround(anchor[2] - eye[2])];
}

/**
 * Where a vertex ends up relative to the eye on the GPU (float32 arithmetic emulated with Math.fround): the stored local coordinate
 * plus the object's translation. Used by the tests to show the jitter-free path against the naive one.
 */
export function gpuEyeRelative(local: Vec3, anchor: Vec3, eye: Vec3): Vec3 {
  const t = gpuTranslation(anchor, eye);
  return [Math.fround(Math.fround(local[0]) + t[0]), Math.fround(Math.fround(local[1]) + t[1]), Math.fround(Math.fround(local[2]) + t[2])];
}

/** The same without camera-relative rendering: float32 world vertex minus a float32 eye, as a GPU-side model-view product does. */
export function naiveEyeRelative(world: Vec3, eye: Vec3): Vec3 {
  return [Math.fround(Math.fround(world[0]) - Math.fround(eye[0])), Math.fround(Math.fround(world[1]) - Math.fround(eye[1])), Math.fround(Math.fround(world[2]) - Math.fround(eye[2]))];
}

// --- model coordinates on the CPU ------------------------------------------------------------------------------------------------
//
// The engine sends its float32 buffers relative to a float64 origin near their points (BodyMesh.origin and the like, protocol
// constant localOriginFreeMm). The application adds the origin back once, in 64 bits, so picking, measuring, section cuts and every
// other computation on the CPU see the engine's points to well below a micrometre wherever the part lies. Near the model origin the
// origin is zero and the float32 buffer is used as it is (no copy, nothing changes); beyond, the model coordinates live in a
// Float64Array. Everything derived from such a buffer keeps its kind (xyzLike), so a far body never goes through float32 model
// coordinates again; the GPU gets it rebased to an anchor near it (rebase above).

/** xyz triples in model coordinates (mm): float32 near the origin, float64 where float32 would round them coarser than 0.5 um. */
export type XyzArray = Float32Array | Float64Array;

/**
 * Within this distance from the model origin (mm, per coordinate) float32 model coordinates are exact to half of 2^-10 mm, below 0.5 um;
 * the engine's localOriginFreeMm (2^14). Beyond it buffers of model coordinates are Float64Array.
 */
export const FLOAT32_EXACT_MM = 16384;

/** A new xyz buffer of `length` numbers for coordinates up to `reach` mm from the origin (largest absolute coordinate). */
export function xyzFor(length: number, reach: number): XyzArray {
  return reach > FLOAT32_EXACT_MM ? new Float64Array(length) : new Float32Array(length);
}

/** A new buffer of `length` numbers of the same kind as `like` (a copy of part of a body keeps its precision). */
export function xyzLike(like: ArrayLike<number>, length: number): XyzArray {
  return like instanceof Float64Array ? new Float64Array(length) : new Float32Array(length);
}

/** xyz numbers as an XyzArray of the kind their largest coordinate needs. */
export function xyzFrom(values: ArrayLike<number>): XyzArray {
  let reach = 0;
  for (let i = 0; i < values.length; i++) {
    const a = Math.abs(values[i]!);
    if (a > reach) reach = a;
  }
  const out = xyzFor(values.length, reach);
  for (let i = 0; i < values.length; i++) out[i] = values[i]!;
  return out;
}

/**
 * A float32 buffer sent relative to `origin` as model coordinates: the buffer itself when the origin is zero, otherwise a Float64Array
 * of origin + value, added in 64 bits (exact: both are far finer than the result's last bit).
 */
export function withOrigin(local: Float32Array, origin: { x: number; y: number; z: number }): XyzArray {
  const { x, y, z } = origin;
  if (x === 0 && y === 0 && z === 0) return local;
  const out = new Float64Array(local.length);
  for (let i = 0; i + 2 < local.length; i += 3) {
    out[i] = x + local[i]!;
    out[i + 1] = y + local[i + 1]!;
    out[i + 2] = z + local[i + 2]!;
  }
  return out;
}

/** Size of the last bit of a float32 near |v| (mm): how finely float32 world coordinates can describe geometry there. */
export function float32Step(v: number): number {
  const a = Math.abs(v);
  if (a === 0) return 2 ** -149;
  return 2 ** (Math.floor(Math.log2(a)) - 23);
}
