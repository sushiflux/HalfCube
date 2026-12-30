// The lamps of a document as the 3D view draws them: every light one entry of a short list, without shadows and without mirror images of the lamp itself. A
// rendered picture always has all lamps, with both; the view has the brightest ones when there are more than it draws fluently. Pure.
import { add, dot, scale, sub, type Vec3 } from "./math.ts";
import type { Rgb } from "./types.ts";

/**
 * How many lights the 3D view draws at once: a bulb, a spotlight or a panel is one, a strip three or as many as its edge has pieces. Every one is worked out for every
 * pixel of a body.
 */
export const MAX_VIEW_LIGHTS = 32;

export interface ViewLight {
  /** Where it stands (mm) and the unit vector its light goes along. */
  readonly position: Vec3;
  readonly direction: Vec3;
  /** ball: the same in every direction; cone: inside its cone; flat: like a glowing sheet, less and less to its sides. */
  readonly shape: "ball" | "cone" | "flat";
  /** Of a cone: the cosine at its edge, where the light ends, and the one from which on it is whole. */
  readonly edge: number;
  readonly whole: number;
  /** The square of the radius of a round light of the same area (mm²): near a large light it does not get brighter without end. */
  readonly spread: number;
  /** Straight ahead: linear light times mm². */
  readonly intensity: Rgb;
}

/** A light in the world as lights/world-lights.ts makes them; repeated here as far as it is read, so the view depends on nothing else. */
interface Light {
  readonly lamp: string;
  readonly kind: "spot" | "bulb" | "panel" | "strip";
  readonly position: Vec3;
  readonly direction: Vec3;
  readonly radius?: number;
  readonly cone?: number;
  readonly intensity?: Rgb;
  readonly right?: Vec3;
  readonly width?: number;
  readonly height?: number;
  readonly radiance?: Rgb;
}

/** How far the light of a spot fades towards the edge of its cone, as in the picture (render/src/cycles_renderer.cpp, kSpotFade). */
const SPOT_FADE = 0.35;
/** A strip without bends is drawn as so many pieces. */
const STRIP_PARTS = 3;

const strength = ([r, g, b]: Rgb): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const times = (c: Rgb, f: number): Rgb => [c[0] * f, c[1] * f, c[2] * f];

function drawn(light: Light, pieces: number): ViewLight[] {
  const { position, direction } = light;
  if (light.radiance) {
    const width = light.width!, area = width * light.height!, parts = light.kind === "strip" && pieces === 1 ? STRIP_PARTS : 1;
    return Array.from({ length: parts }, (_, i): ViewLight => ({ position: add(position, scale(light.right!, width * ((i + 0.5) / parts - 0.5))), direction, shape: "flat", edge: 0, whole: 0, spread: area / parts / Math.PI, intensity: times(light.radiance!, area / parts) }));
  }
  const edge = light.cone === undefined ? -1 : Math.cos(light.cone / 2);
  return [{ position, direction, shape: light.cone === undefined ? "ball" : "cone", edge, whole: edge + (1 - edge) * SPOT_FADE, spread: light.radius! ** 2, intensity: light.intensity! }];
}

export interface LitView {
  readonly lights: readonly ViewLight[];
  /** The ids of the lamps that shine but are not drawn in the view, or not at all their places. */
  readonly left: readonly string[];
}

const DARK: LitView = { lights: [], left: [] };

/**
 * What the view draws of the lights: whole lamps, the ones first that light the middle of the scene the most. The order of the lights stays, so nothing jumps while a
 * value is dragged that does not change which ones are drawn.
 */
export function litView(lights: readonly Light[], center: Vec3, limit = MAX_VIEW_LIGHTS): LitView {
  if (lights.length === 0) return DARK;
  // The pieces of a lamp at one place follow each other.
  const lamps: { lamp: string; entries: ViewLight[]; weight: number; order: number }[] = [];
  let run: Light[] = [];
  const close = (): void => {
    const first = run[0];
    if (!first) return;
    const entries = run.flatMap((l) => drawn(l, run.length));
    const weight = entries.reduce((sum, e) => sum + (strength(e.intensity) / Math.max(dot(sub(center, e.position), sub(center, e.position)) + e.spread, 1e-9)) * share(e, center), 0);
    lamps.push({ lamp: first.lamp, entries, weight, order: lamps.length });
    run = [];
  };
  for (const light of lights) {
    const last = run.at(-1);
    if (last && (last.lamp !== light.lamp || (last as { place?: number }).place !== (light as { place?: number }).place)) close();
    run.push(light);
  }
  close();
  const chosen: typeof lamps = [], left = new Set<string>();
  let used = 0;
  for (const lamp of [...lamps].sort((a, b) => b.weight - a.weight || a.order - b.order)) {
    if (used + lamp.entries.length > limit) left.add(lamp.lamp);
    else {
      used += lamp.entries.length;
      chosen.push(lamp);
    }
  }
  return { lights: chosen.sort((a, b) => a.order - b.order).flatMap((l) => l.entries), left: [...left] };
}

/** How much of the light goes roughly towards the middle; one that looks away still counts a little, it lights what it hangs on. */
function share(light: ViewLight, center: Vec3): number {
  if (light.shape === "ball") return 1;
  const to = sub(center, light.position), size = Math.sqrt(dot(to, to));
  return size === 0 ? 1 : Math.max(0.2, dot(to, light.direction) / size);
}
