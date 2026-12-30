// The light of a picture as the 3D view shows it: read from the same lamps the picture program gets (light.ts), worked into what the view has, a light from all
// around and one lamp. Shadows of the lamps, mirroring and soft edges only show in the picture.
import type { RenderSetup } from "../document/types.ts";
import { add, cross, dot, length, normalize, scale, type Vec3 } from "../viewport/math.ts";
import type { PictureLook, PicturePhoto, Rgb } from "../viewport/types.ts";
import { fovOfFocalLength } from "./camera.ts";
import type { RenderColor, RenderRadiance } from "./generated/protocol.ts";
import { lightOf, surroundingsLightOf } from "./light.ts";
import { PLAIN_LOOK } from "./scene.ts";
import { cssOf, toned } from "./tone.ts";

export { cssOf, toned };

type Light = Pick<PictureLook, "sky" | "skyGround" | "lamp" | "surroundings" | "exposure" | "background" | "body" | "photo">;

const rgb = ({ r, g, b }: RenderRadiance | RenderColor): Rgb => [r, g, b];
const mix = (a: Rgb, b: Rgb, f: number, g = 1 - f): Rgb => [a[0] * f + b[0] * g, a[1] * f + b[1] * g, a[2] * f + b[2] * g];
const times = (a: Rgb, b: Rgb, f = 1): Rgb => [a[0] * b[0] * f, a[1] * b[1] * f, a[2] * b[2] * f];
const strength = ([r, g, b]: Rgb): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const NONE: Rgb = [0, 0, 0];

/** Lamps within this angle of the strongest one (cosine) are one light: the four panes of a window. */
const SAME_LIGHT = Math.cos((20 * Math.PI) / 180);

/** `photo`: the picture of setup.surroundings for the view; while it is not there the mood gives the light. */
export function viewLight({ surroundings, ...rest }: Readonly<RenderSetup>, photo?: Pick<PicturePhoto, "width" | "height" | "data"> | null): Light {
  const own = photo && surroundings && surroundingsLightOf({ ...rest, surroundings });
  if (own) {
    const { transparent } = rest;
    return {
      sky: NONE,
      skyGround: NONE,
      lamp: { direction: [0, 0, 1], light: NONE },
      surroundings: 0,
      exposure: 1,
      body: PLAIN_LOOK,
      // Behind the picture nothing is seen; the shadow on the ground is mixed from it.
      background: transparent ? null : "#000000",
      photo: { width: photo.width, height: photo.height, data: photo.data, rotation: (own.rotation * Math.PI) / 180, strength: own.strength, shown: !transparent },
    };
  }
  const setup = rest;
  // Everything about the light grows with the bodies, so any size gives the same.
  const { light, ground } = lightOf(setup, 1, -1);
  const lamps = light.lamps.map((lamp) => {
    const center: Vec3 = [lamp.center.x, lamp.center.y, lamp.center.z];
    const direction = normalize(center);
    const facing = Math.abs(dot(normalize(cross([lamp.right.x, lamp.right.y, lamp.right.z], [lamp.up.x, lamp.up.y, lamp.up.z])), direction));
    const share = (lamp.width * lamp.height * facing) / length(center) ** 2;
    return { direction, light: mix(rgb(lamp.radiance), NONE, share) };
  });
  const main = lamps.reduce((best, lamp) => (strength(lamp.light) > strength(best.light) ? lamp : best));
  const together = lamps.filter((lamp) => dot(lamp.direction, main.direction) >= SAME_LIGHT);
  const others = lamps.filter((lamp) => !together.includes(lamp));
  // The other lamps come from all around: a quarter of what a face gets that looks at one is the mean over all directions.
  const around = others.reduce<Rgb>((sum, lamp) => mix(sum, lamp.light, 1, 0.25), NONE);
  const zenith = rgb(light.zenith), horizon = rgb(light.horizon);
  const above = mix(mix(zenith, horizon, 2 / 3), NONE, Math.PI);
  const falling = lamps.reduce<Rgb>((sum, lamp) => mix(sum, lamp.light, 1, Math.max(0, lamp.direction[2])), above);
  const below = times(rgb(ground.color), falling, 0.5);
  return {
    sky: mix(above, around, 1, 1),
    skyGround: mix(below, around, 1, 1),
    lamp: {
      direction: normalize(together.reduce<Vec3>((sum, lamp) => add(sum, scale(lamp.direction, strength(lamp.light))), [0, 0, 0])),
      light: together.reduce<Rgb>((sum, lamp) => mix(sum, lamp.light, 1, 1), NONE),
    },
    surroundings: Math.min(1.5, strength(mix(zenith, horizon, 0.5)) + strength(falling) / (4 * Math.PI)),
    exposure: light.exposure,
    body: PLAIN_LOOK,
    background: ground.transparent ? null : cssOf(toned(mix(rgb(ground.background), NONE, light.exposure))),
  };
}

/** The lens of the whole view, so that the frame in its middle that takes `share` of its height sees what the picture sees; null: that of the view itself. */
export const viewFovOf = ({ focalLength }: Pick<RenderSetup, "focalLength">, share: number): number | null =>
  focalLength === undefined ? null : 2 * Math.atan(Math.tan(fovOfFocalLength(focalLength) / 2) / share);
