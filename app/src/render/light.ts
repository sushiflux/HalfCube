// The light of a picture: four moods and what is set on top of them, as plain numbers. Lamps are flat rectangles that stand in the room around the
// bodies, with nothing to place by hand. A picture of the user (RenderSetup.surroundings) takes the place of the mood; it is only turned and made brighter or
// darker as a whole. The 3D view and the picture program both read what lightOf returns.
import type { RenderMood } from "../document/render-setup.ts";
import type { RenderSetup } from "../document/types.ts";
import { add, cross, scale, type Vec3 } from "../viewport/math.ts";
import type { RenderColor, RenderGround, RenderLamp, RenderLight, RenderRadiance } from "./generated/protocol.ts";

interface Lamp {
  /** Degrees: 0 in front (-Y), positive to the right; and above the ground. */
  azimuth: number;
  elevation: number;
  /** Distance, width and height for bodies of 200 mm around their middle; everything grows with them. */
  distance: number;
  width: number;
  height: number;
  color: string;
  power: number;
  /** Beside its middle, along its own width and height. */
  beside?: readonly [number, number];
}

interface Mood {
  background: string;
  ground: string;
  zenith: string;
  horizon: string;
  /** Strength of the sky. */
  sky: number;
  exposure: number;
  groundRoughness: number;
  lamps: readonly Lamp[];
}

/** A window with a cross: four panes. width and height are those of the whole window. */
function panes(w: { azimuth: number; elevation: number; distance: number; width: number; height: number; bar: number; color: string; power: number }): Lamp[] {
  const { width, height, bar, ...rest } = w;
  return [-1, 1].flatMap((up) =>
    [-1, 1].map((right): Lamp => ({ ...rest, width: (width - bar) / 2, height: (height - bar) / 2, beside: [(right * (width + bar)) / 4, (up * (height + bar)) / 4] })),
  );
}

const MOODS: Readonly<Record<RenderMood, Mood>> = {
  studio: {
    background: "#e2e5e8", ground: "#e2e4e5", zenith: "#f4f7fa", horizon: "#dfe3e6", sky: 0.62, exposure: 1, groundRoughness: 0.32,
    lamps: [
      { azimuth: -58, elevation: 38, distance: 1500, width: 1240, height: 1240, color: "#ffffff", power: 3.4 },
      { azimuth: 70, elevation: 24, distance: 1700, width: 760, height: 1600, color: "#eef4ff", power: 1.5 },
      { azimuth: 10, elevation: 86, distance: 1500, width: 1600, height: 1000, color: "#ffffff", power: 1.5 },
    ],
  },
  window: {
    background: "#dcd7ce", ground: "#dad6cf", zenith: "#eeeae3", horizon: "#dcd6cc", sky: 0.5, exposure: 1.05, groundRoughness: 0.4,
    lamps: panes({ azimuth: -62, elevation: 30, distance: 1500, width: 630, height: 830, bar: 90, color: "#fff3e0", power: 21 }),
  },
  evening: {
    background: "#e9c4a4", ground: "#dccfc4", zenith: "#d3c3c6", horizon: "#f0cdb0", sky: 0.56, exposure: 1, groundRoughness: 0.42,
    lamps: [{ azimuth: -48, elevation: 20, distance: 2600, width: 260, height: 260, color: "#ffc694", power: 330 }],
  },
  dark: {
    background: "#14181d", ground: "#3a4149", zenith: "#232b35", horizon: "#12161b", sky: 0.6, exposure: 1.25, groundRoughness: 0.55,
    lamps: [
      { azimuth: -104, elevation: 24, distance: 1200, width: 340, height: 1520, color: "#eaf3ff", power: 10 },
      { azimuth: 104, elevation: 26, distance: 1200, width: 340, height: 1520, color: "#ffe9d2", power: 9 },
      { azimuth: -20, elevation: 48, distance: 1500, width: 920, height: 600, color: "#ffffff", power: 4.2 },
    ],
  },
};

/** The size of the bodies the lamps are described for (mm). */
const DESCRIBED_RADIUS = 200;
/** A little rough: the mirror image is sharp where a body stands and gets softer away from it. */
const MIRROR_ROUGHNESS = 0.15;

/** sRGB "#rrggbb" as linear light, 0 to 1. */
export function linearColor(hex: string): RenderColor {
  const at = (i: number): number => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return { r: at(1), g: at(3), b: at(5) };
}

const RAD = Math.PI / 180;

/** How the picture of the user is turned (degrees, counter-clockwise seen from above, as the lamps of a mood) and how bright it is; null: the mood gives the light. */
export const surroundingsLightOf = (setup: Readonly<RenderSetup>): { rotation: number; strength: number } | null =>
  setup.surroundings ? { rotation: setup.direction, strength: photoStrengthOf(setup) } : null;

const strengthOf = ({ brightness }: Pick<RenderSetup, "brightness">): number => 2 ** (brightness / 60);
/**
 * The factor on the light of a picture of the user, 1/32 to 32. The moods are made to look right at 0; photographs are as bright as they were taken, some many times
 * too bright or too dark, so the ends of the same slider reach much further. Around the middle a step does what it does with a mood.
 */
export const photoStrengthOf = ({ brightness }: Pick<RenderSetup, "brightness">): number => 2 ** (brightness / 60 + brightness ** 3 / 300_000);
const NO_LIGHT: RenderRadiance = { r: 0, g: 0, b: 0 };

/** radius: of the bodies around the middle of the scene; groundZ: their lowest point. Both in metres, as everything returned. */
export function lightOf(setup: Readonly<RenderSetup>, radius: number, groundZ: number): { light: RenderLight; ground: RenderGround } {
  const mood = MOODS[setup.mood];
  if (setup.surroundings) {
    return {
      light: { zenith: NO_LIGHT, horizon: NO_LIGHT, lamps: [], exposure: 1 },
      // It only takes the shadow: the ground that is seen is the one in the picture.
      ground: { z: groundZ, color: linearColor(mood.ground), roughness: mood.groundRoughness, mirror: false, background: NO_LIGHT, transparent: setup.transparent },
    };
  }
  const strength = strengthOf(setup);
  const softness = 2 ** ((setup.shadow - 50) / 32);
  const warm = setup.warmth / 100;
  const colored = (hex: string, factor: number): RenderRadiance => {
    const c = linearColor(hex);
    return { r: c.r * factor * (1 + 0.22 * warm), g: c.g * factor, b: c.b * factor * (1 - 0.3 * warm) };
  };
  const unit = radius / DESCRIBED_RADIUS;
  const lamps = mood.lamps.map((lamp): RenderLamp => {
    const a = (lamp.azimuth + setup.direction) * RAD, e = lamp.elevation * RAD;
    const outwards: Vec3 = [Math.sin(a) * Math.cos(e), -Math.cos(a) * Math.cos(e), Math.sin(e)];
    // right x up points outwards, so the lamp shines the other way: at the bodies.
    const right: Vec3 = [Math.cos(a), Math.sin(a), 0];
    const up = cross(outwards, right);
    // A larger lamp gives a softer shadow and, so much weaker per area, the same light.
    const size = unit * softness;
    const [x, y] = lamp.beside ?? [0, 0];
    const center = add(scale(outwards, lamp.distance * unit), add(scale(right, x * size), scale(up, y * size)));
    return {
      // Never below the ground: a very large lamp near it would shine through.
      center: { x: center[0], y: center[1], z: Math.max(center[2], groundZ + 20 * unit) },
      right: { x: right[0], y: right[1], z: right[2] },
      up: { x: up[0], y: up[1], z: up[2] },
      width: lamp.width * size,
      height: lamp.height * size,
      radiance: colored(lamp.color, (lamp.power / softness ** 2) * strength),
    };
  });
  return {
    light: { zenith: colored(mood.zenith, mood.sky * strength), horizon: colored(mood.horizon, mood.sky * strength), lamps, exposure: mood.exposure },
    ground: {
      z: groundZ,
      color: linearColor(mood.ground),
      roughness: setup.mirror ? MIRROR_ROUGHNESS : mood.groundRoughness,
      // Without a background there is no ground to mirror in.
      mirror: setup.mirror && !setup.transparent,
      background: colored(mood.background, strength),
      transparent: setup.transparent,
    },
  };
}
