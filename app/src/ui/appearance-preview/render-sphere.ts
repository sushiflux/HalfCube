// A small lit sphere drawn in software: what an appearance looks like, as a picture of a ball in a soft room. Pure and deterministic (the same values
// give the same pixels), so it runs in Node tests and needs no renderer, no GPU context and no scene per row: a list of fifty appearances is fifty
// images made once and kept (sphere-cache.ts), not fifty live views.
//
// The ball is lit by a sky above and a ground below (the ground is light or dark, which is the point of showing it on both) and one key light from the
// upper left. A metal reflects the studio the 3D view gives a metallic look (materials/look-environment.ts, the very same values), a rough surface
// blurs it; anything else keeps a faint copy of the sky and the ground. The picture is a guide to how the values read, not a copy of the view's own
// pipeline.
import { lookRadiance } from "../../materials/look-environment.ts";
import { parseHex } from "../../theme/contrast.ts";

/** What the picture shows: the values of an appearance (sRGB colour, metalness and roughness from 0 to 1). */
export interface SphereLook {
  color: string;
  metalness: number;
  roughness: number;
}

/** The ground the ball stands on: it lights the ball from below and shows in its reflection. */
export type SphereGround = "light" | "dark";

/** The pixels of a picture: RGBA, straight (not premultiplied) alpha, rows from the top. */
export interface SpherePixels {
  width: number;
  height: number;
  data: Uint8ClampedArray<ArrayBuffer>;
}

type Vec3 = readonly [number, number, number];

const GROUND_RGB: Record<SphereGround, Vec3> = { light: [0.62, 0.64, 0.67], dark: [0.035, 0.04, 0.05] };
const SKY_RGB: Vec3 = [0.88, 0.92, 1];
const KEY_DIRECTION: Vec3 = normalize([-0.45, 0.62, 0.64]);
/** The turn of the studio about the vertical (radians) that puts the ball where the 3D view's camera usually stands, and how much the floor shows on a dark ground. */
const STUDIO_YAW = 0;
const DARK_FLOOR = 0.12;

function normalize(v: Vec3): Vec3 {
  const length = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / length, v[1] / length, v[2] / length];
}

const srgbToLinear = (v: number): number => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const linearToSrgb = (v: number): number => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
};

/** The light the ball receives in a direction: the sky above, the ground below, the blur of a rough surface (`spread`, from 0.05 sharp to 1 wide). */
function room(up: number, spread: number, ground: Vec3): Vec3 {
  const t = smoothstep(-spread, spread, up);
  const skyShare = 0.55 + 0.45 * Math.max(0, up);
  return [0, 1, 2].map((k) => mix(ground[k]!, SKY_RGB[k]! * skyShare, t)) as unknown as Vec3;
}

/** One ball on a transparent ground, `size` pixels across (the edge is anti-aliased). */
export function renderSphere(look: SphereLook, size: number, ground: SphereGround): SpherePixels {
  const n = Math.max(2, Math.round(size));
  const data = new Uint8ClampedArray(n * n * 4);
  const rgb = parseHex(look.color).map((v) => srgbToLinear(v / 255)) as unknown as Vec3;
  const metal = clamp01(look.metalness);
  const rough = clamp01(look.roughness);
  const groundRgb = GROUND_RGB[ground];
  // Surface: a metal has no diffuse part and reflects with its colour; anything else reflects about 4 % white and has the colour as its body.
  const f0: Vec3 = [mix(0.04, rgb[0], metal), mix(0.04, rgb[1], metal), mix(0.04, rgb[2], metal)];
  const spread = 0.06 + 0.9 * rough * rough;
  // How far the reflected light spreads for this roughness (the width of the specular lobe of the view's filtered environment, in the tangent of the angle).
  const blur = 2 * rough * rough;
  const floorScale = ground === "dark" ? DARK_FLOOR : 1;
  const yawSin = Math.sin(STUDIO_YAW);
  const yawCos = Math.cos(STUDIO_YAW);
  const shine = 6 + Math.pow(1 - rough, 2) * 380;
  const keyStrength = 0.35 + (1 - rough) * 1.1;
  const radius = n / 2 - 0.75;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const nx = (x + 0.5 - n / 2) / radius;
      const ny = -(y + 0.5 - n / 2) / radius;
      const r2 = nx * nx + ny * ny;
      const edge = (1 - Math.sqrt(r2)) * radius;
      if (edge < -0.5) continue;
      const alpha = clamp01(edge + 0.5);
      const nz = Math.sqrt(Math.max(0, 1 - r2));
      // The normal and the mirror direction of the eye ray (the eye looks along -z).
      const normal: Vec3 = [nx, ny, nz];
      const facing = nz;
      const mirror: Vec3 = [2 * facing * nx, 2 * facing * ny, 2 * facing * nz - 1];
      const keyDiffuse = Math.max(0, normal[0] * KEY_DIRECTION[0] + normal[1] * KEY_DIRECTION[1] + normal[2] * KEY_DIRECTION[2]);
      const keyMirror = Math.max(0, mirror[0] * KEY_DIRECTION[0] + mirror[1] * KEY_DIRECTION[1] + mirror[2] * KEY_DIRECTION[2]);
      const irradiance = room(ny, 0.9, groundRgb);
      const roomLight = room(mirror[1], spread, groundRgb);
      const studio = lookRadiance([mirror[0] * yawCos + mirror[2] * yawSin, mirror[1], -mirror[0] * yawSin + mirror[2] * yawCos], blur, floorScale);
      const fresnel = Math.pow(1 - facing, 5) * (1 - rough * 0.7);
      const i = (y * n + x) * 4;
      for (let k = 0; k < 3; k++) {
        const base = rgb[k]!;
        const diffuse = base * (1 - metal) * (0.55 * irradiance[k]! + 0.85 * keyDiffuse);
        const f = f0[k]! + (1 - f0[k]!) * fresnel;
        const reflected = mix(roomLight[k]! * (1 - rough * 0.55), studio[k]!, metal);
        const spec = f * reflected + keyStrength * Math.pow(keyMirror, shine) * (0.25 + 0.75 * f0[k]!);
        const lit = diffuse + spec;
        // A gentle shoulder so highlights do not clip to flat white.
        const toned = (lit * (1 + lit / 6)) / (1 + lit);
        data[i + k] = Math.round(255 * linearToSrgb(clamp01(toned)));
      }
      data[i + 3] = Math.round(255 * alpha);
    }
  }
  return { width: n, height: n, data };
}
