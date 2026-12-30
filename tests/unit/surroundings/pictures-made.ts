// Pictures of surroundings made by script: every direction in a colour of its own, an even light, and a small sun in an even sky.
import type { Vec3 } from "../../../app/src/viewport/math.ts";
import { LIGHT_OF, putLight } from "../../../app/src/surroundings/rgbe.ts";

export interface MadePicture {
  width: number;
  height: number;
  rgbe: Uint8Array<ArrayBuffer>;
}
export type Direction = "back" | "right" | "front" | "left" | "up" | "down";

/** Light of each direction; back is the middle of the picture (+Y), right is to the right of it (+X). */
export const COLORS: Readonly<Record<Direction, readonly [number, number, number]>> = {
  back: [0.02, 0.4, 0.02],
  right: [0.5, 0.02, 0.02],
  front: [0.02, 0.05, 0.6],
  left: [0.45, 0.4, 0.02],
  up: [0.4, 0.4, 0.4],
  down: [0.4, 0.02, 0.4],
};

export function madePicture(width: number, light: (direction: Vec3, x: number, y: number) => readonly number[]): MadePicture {
  const height = width / 2, rgbe = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [r, g, b] = light(directionAt(width, x, y), x, y);
      putLight(rgbe, (y * width + x) * 4, r!, g!, b!);
    }
  return { width, height, rgbe };
}

/** Where a pixel lies in the document: the middle of the picture at +Y, its right half at +X. */
export function directionAt(width: number, x: number, y: number): Vec3 {
  const around = ((x + 0.5) / width - 0.5) * 2 * Math.PI, down = ((y + 0.5) / (width / 2)) * Math.PI;
  return [Math.sin(around) * Math.sin(down), Math.cos(around) * Math.sin(down), Math.cos(down)];
}

export function directionName([x, y, z]: Vec3): Direction {
  if (Math.abs(z) > Math.SQRT1_2) return z > 0 ? "up" : "down";
  if (Math.abs(x) > Math.abs(y)) return x > 0 ? "right" : "left";
  return y > 0 ? "back" : "front";
}

export const directionsPicture = (width: number): MadePicture => madePicture(width, (d) => COLORS[directionName(d)]);
export const evenPicture = (width: number, light: readonly number[]): MadePicture => madePicture(width, () => light);

/** azimuth: degrees from +Y towards +X; radius of the sun in pixels. */
export function sunPicture(width: number, { azimuth, elevation, radius, light, sky }: { azimuth: number; elevation: number; radius: number; light: number; sky: number }): MadePicture {
  const cx = (azimuth / 360 + 0.5) * width, cy = ((90 - elevation) / 180) * (width / 2);
  return madePicture(width, (_, x, y) => {
    const v = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= radius ? light : sky;
    return [v, v, v];
  });
}

/** What a face that looks into this direction gets of all of it, divided by pi. */
export function irradiance({ width, height, rgbe }: MadePicture, normal: Vec3): number[] {
  const out = [0, 0, 0];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const d = directionAt(width, x, y), facing = d[0] * normal[0] + d[1] * normal[1] + d[2] * normal[2];
      if (facing <= 0) continue;
      const share = (facing * Math.sin(((y + 0.5) / height) * Math.PI) * ((2 * Math.PI) / width) * (Math.PI / height)) / Math.PI;
      const at = (y * width + x) * 4, by = LIGHT_OF[rgbe[at + 3]!]!;
      for (let c = 0; c < 3; c++) out[c]! += rgbe[at + c]! * by * share;
    }
  return out;
}
