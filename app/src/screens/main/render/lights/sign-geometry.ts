// What is drawn on the model of a lamp: plain lines at the size the lamp really has, and the point it shines at. Points in the coordinates of the document. Pure.
import type { AreaWorldLight, LampSign, PointWorldLight } from "../../../../lights/index.ts";
import { add, cross, distance, dot, length, normalize, scale, sub, type Vec3 } from "../../../../viewport/math.ts";

/** A lamp without a target shows its ring this far ahead (of the radius of the scene), ready to be pulled somewhere. */
const AHEAD = 0.55;

export type Line = readonly [Vec3, Vec3];

/** Where the sign of the lamp stands: at the lamp; of a strip at the middle of its middle piece. */
export const signPoint = ({ lights }: LampSign): Vec3 => lights[Math.floor(lights.length / 2)]!.position;

/** The point the ring stands at; null: a kind that shines at nothing. */
export function ringPoint(sign: LampSign, radius: number): Vec3 | null {
  if (sign.kind !== "spot" && sign.kind !== "panel") return null;
  const from = signPoint(sign);
  return sign.target ?? add(from, scale(sign.lights[0]!.direction, AHEAD * radius));
}

/** The two edges of the cone of a spotlight as they are seen from this direction, as long as the way to its ring. */
export function coneLines(sign: LampSign, ring: Vec3, toEye: Vec3): Line[] {
  const light = sign.lights[0] as PointWorldLight;
  if (sign.kind !== "spot" || light.cone === undefined) return [];
  const at = light.position, reach = distance(at, ring), across = cross(light.direction, toEye);
  if (length(across) < 1e-6 || reach === 0) return [];
  const side = normalize(across), half = light.cone / 2;
  return [1, -1].map((s): Line => [at, add(at, add(scale(light.direction, reach * Math.cos(half)), scale(side, s * reach * Math.sin(half))))]);
}

/** The outline of a panel, or the line of a strip. */
export function bodyLines({ kind, lights }: LampSign): Line[] {
  if (kind !== "panel" && kind !== "strip") return [];
  return (lights as readonly AreaWorldLight[]).flatMap(({ position, right, direction, width, height }): Line[] => {
    const w = scale(right, width / 2), h = scale(cross(direction, right), height / 2);
    if (kind === "strip") return [[sub(position, w), add(position, w)]];
    const corners = [sub(sub(position, w), h), sub(add(position, w), h), add(add(position, w), h), add(sub(position, w), h)];
    return corners.map((c, i): Line => [c, corners[(i + 1) % 4]!]);
  });
}

/** The plane through a point that faces the viewer, for a pull that meets no part. */
export function facingFrame(point: Vec3, toEye: Vec3, up: Vec3): { origin: Vec3; xAxis: Vec3; yAxis: Vec3 } {
  const yAxis = normalize(sub(up, scale(toEye, dot(up, toEye))));
  return { origin: point, xAxis: cross(yAxis, toEye), yAxis };
}
