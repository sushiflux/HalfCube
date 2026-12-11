// The light a metallic look reflects: one fixed set of values, a studio around the part (a sky that is bright above and dark below the horizon,
// and a few soft boxes), written as a plain function of a direction so that the 3D view and the picture of a ball read the very same numbers.
// The view bakes the function into a picture and filters it for the roughness of a surface; the ball asks it directly with a blur that grows with the
// roughness. Nothing here depends on a renderer.
//
// Directions are in the frame of the environment: +y is up. Radiance is linear, 1 being a white surface lit as a sheet of paper in the open.

export type Vec3 = readonly [number, number, number];

/** A rectangular soft box: seen from the middle of the studio it is `halfWidth` x `halfHeight` wide in the tangent plane in front of its centre. */
interface SoftBox {
  /** Direction of its centre, and the direction its width runs along (both are made unit length and square to each other). */
  centre: Vec3;
  across: Vec3;
  halfWidth: number;
  halfHeight: number;
  /** Extra width of the soft edge in the tangent plane: 0 is a crisp panel, larger values a broad glow. */
  soft?: number;
  /** Radiance of the lit panel. */
  radiance: number;
  /** Colour of the panel (a cool or a warm white keeps a metal from looking like one tint). */
  tint: Vec3;
}

export const LOOK_ENVIRONMENT = {
  /** Radiance of the sky at the horizon and straight above, and of the floor at the horizon and straight below. */
  sky: { horizon: 0.85, zenith: 1.5, tint: [0.96, 0.99, 1.04] as Vec3 },
  floor: { horizon: 0.9, nadir: 0.35, tint: [1, 0.99, 0.97] as Vec3 },
  /** Width of the step from floor to sky at the horizon, in the tangent of the angle. */
  horizonWidth: 0.05,
  boxes: [
    // The big light above and in front.
    { centre: [0.25, 0.9, 0.35], across: [1, 0, -0.7], halfWidth: 0.5, halfHeight: 0.28, soft: 0.25, radiance: 3.0, tint: [1, 1, 1] },
    // Tall strips left and right, the long edges of a body catch them.
    { centre: [-0.85, 0.35, 0.25], across: [0.25, 0, 1], halfWidth: 0.14, halfHeight: 0.55, soft: 0.1, radiance: 4.2, tint: [1, 0.97, 0.92] },
    { centre: [0.9, 0.3, 0.2], across: [-0.2, 0, 1], halfWidth: 0.12, halfHeight: 0.5, soft: 0.1, radiance: 3.0, tint: [0.94, 0.98, 1] },
    // A low strip behind, so a surface turned away still shows an edge of light.
    { centre: [-0.1, 0.28, -1], across: [1, 0, 0.1], halfWidth: 0.6, halfHeight: 0.12, radiance: 2.6, tint: [1, 1, 1] },
    // A broad light card below the horizon (the floor of the studio is lit unevenly), so the side faces of a body differ from each other.
    { centre: [0.7, -0.45, 0.45], across: [0.5, 0, 1], halfWidth: 1.3, halfHeight: 0.6, soft: 1.4, radiance: 1.1, tint: [1, 1, 1] },
    // A low bright strip in front, in the floor's direction of travel: the light a tilted face picks up.
    { centre: [0.3, 0.18, 1], across: [1, 0, -0.3], halfWidth: 0.9, halfHeight: 0.1, radiance: 1.6, tint: [1, 1, 1] },
  ] as readonly SoftBox[],
};

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v: Vec3): Vec3 => {
  const n = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / n, v[1] / n, v[2] / n];
};
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const smooth = (t: number): number => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

interface Frame {
  centre: Vec3;
  across: Vec3;
  up: Vec3;
}

// The frames of the soft boxes, made once.
const FRAMES: readonly Frame[] = LOOK_ENVIRONMENT.boxes.map((box) => {
  const centre = unit(box.centre);
  const along = dot(box.across, centre);
  const across = unit([box.across[0] - centre[0] * along, box.across[1] - centre[1] * along, box.across[2] - centre[2] * along]);
  return { centre, across, up: cross(centre, across) };
});

/**
 * The light that arrives from `direction` (it need not be a unit vector), blurred by `blur`: 0 is the sharp studio, larger values are what a rougher
 * surface sees (edges soften and a panel gets dimmer as it spreads, so the light of a box stays the same). `blur` is about the tangent of the angle
 * the light spreads over. `floorScale` dims or lifts the floor only (the picture of a ball shows it on a light and on a dark ground).
 */
export function lookRadiance(direction: Vec3, blur = 0, floorScale = 1): Vec3 {
  const d = unit(direction);
  const e = LOOK_ENVIRONMENT;
  const width = Math.max(e.horizonWidth, blur * 1.2);
  // The sky and the floor, with a soft step at the horizon.
  const above = smooth(0.5 + d[1] / (2 * width));
  const skyLevel = mix(e.sky.horizon, e.sky.zenith, smooth(d[1] / 0.9));
  const floorLevel = mix(e.floor.nadir, e.floor.horizon, Math.pow(1 - clamp01(-d[1]), 1.8)) * floorScale;
  const out: [number, number, number] = [0, 0, 0];
  for (let k = 0; k < 3; k++) out[k] = mix(floorLevel * e.floor.tint[k]!, skyLevel * e.sky.tint[k]!, above);
  for (let i = 0; i < FRAMES.length; i++) {
    const box = e.boxes[i]!;
    const f = FRAMES[i]!;
    const forward = dot(d, f.centre);
    if (forward <= 0.05) continue;
    const x = Math.abs(dot(d, f.across)) / forward;
    const y = Math.abs(dot(d, f.up)) / forward;
    const edge = Math.max(0.012, blur) + (box.soft ?? 0);
    const hx = box.halfWidth + edge / 2;
    const hy = box.halfHeight + edge / 2;
    const mask = clamp01((hx - x) / edge + 0.5) * clamp01((hy - y) / edge + 0.5);
    if (mask <= 0) continue;
    // A blurred panel is wider and so dimmer by the same factor, which keeps what it gives to a rough surface.
    const spread = (box.halfWidth * box.halfHeight) / (hx * hy);
    for (let k = 0; k < 3; k++) out[k] = out[k]! + box.radiance * box.tint[k]! * mask * spread;
  }
  return out;
}

/** The studio as an equirectangular picture of RGBA floats, `width` x `height` (rows from the bottom, the way three.js reads a texture); `width` is twice `height`. */
export function lookEnvironmentPixels(width: number, height: number): Float32Array {
  const data = new Float32Array(width * height * 4);
  for (let j = 0; j < height; j++) {
    const lat = ((j + 0.5) / height - 0.5) * Math.PI;
    const y = Math.sin(lat);
    const ring = Math.cos(lat);
    for (let i = 0; i < width; i++) {
      // three.js maps u = atan(z, x) / 2pi + 0.5.
      const lon = ((i + 0.5) / width - 0.5) * 2 * Math.PI;
      const rgb = lookRadiance([ring * Math.cos(lon), y, ring * Math.sin(lon)]);
      const o = (j * width + i) * 4;
      data[o] = rgb[0];
      data[o + 1] = rgb[1];
      data[o + 2] = rgb[2];
      data[o + 3] = 1;
    }
  }
  return data;
}
