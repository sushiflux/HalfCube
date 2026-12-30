// The rules of the render workspace that need no window: where the frame of the picture lies, how long the rest takes, the words of the sliders and the lens. Pure.
import { ASPECT_RATIO, DEFAULT_RENDER_SETUP, type RenderAspect } from "../../../document/render-setup.ts";
import type { RenderSetup } from "../../../document/types.ts";
import type { Translate } from "../../../i18n/core.ts";
import { photoStrengthOf } from "../../../render/light.ts";
import type { RenderJob, RenderPhase } from "../../../render/session.ts";

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** Room the frame leaves to the edges of the view: at the sides, and above and below for the badge and the bar. It lies in the middle, where the camera looks. */
const FRAME_SIDE = 24;
const FRAME_ENDS = 66;

const fitted = (width: number, height: number, ratio: number): { width: number; height: number } => {
  const w = Math.max(40, Math.min(width, height * ratio));
  return { width: w, height: w / ratio };
};

export const ratioOf = (aspect: RenderAspect): number => ASPECT_RATIO[aspect][0] / ASPECT_RATIO[aspect][1];

/** "16 : 9". */
export const ratioText = (aspect: RenderAspect): string => ASPECT_RATIO[aspect].join(" : ");

/** Where something of this shape lies in a view of this size. A picture lies exactly where its frame was, so the model does not jump when one takes the place of the other. */
export function boxOfRatio(view: { width: number; height: number }, ratio: number): Box {
  const size = fitted(view.width - 2 * FRAME_SIDE, view.height - 2 * FRAME_ENDS, ratio);
  return { left: (view.width - size.width) / 2, top: (view.height - size.height) / 2, ...size };
}

/** Where the frame lies in a view of this size. */
export const frameBox = (view: { width: number; height: number }, aspect: RenderAspect): Box => boxOfRatio(view, ratioOf(aspect));

// ---- time ------------------------------------------------------------------------------------------------------------------------------

export function timeText(t: Translate, ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 60) return t("main.render.seconds", { n: s < 10 ? s : Math.round(s / 5) * 5 });
  const min = Math.round(s / 60);
  return min < 60 ? t("main.render.minutes", { n: min }) : t("main.render.hours", { h: Math.floor(min / 60), n: min % 60 });
}

/** The words behind the bar while a picture is made. rest: see RestTime (ms), null while it cannot be said. */
export function progressText(t: Translate, phase: RenderPhase, rest: number | null): string {
  if (phase === "stopping") return t("main.render.stopping");
  if (phase === "finishing") return t("main.render.finishing");
  if (phase !== "rendering") return t("main.render.preparing");
  return rest === null ? t("main.render.restSoon") : t("main.render.rest", { time: timeText(t, rest) });
}

/** How far the picture is: the preparation counts as nothing yet, 100 % is only the finished one. */
export function percentOf(phase: RenderPhase, { part }: Pick<RenderJob, "part">): number {
  if (phase === "finishing") return 99;
  return phase === "rendering" || phase === "stopping" ? Math.min(99, Math.floor(part * 100)) : 0;
}

export const percentText = (percent: number, language: string): string => (percent / 100).toLocaleString(language, { style: "percent" });

// ---- light and lens --------------------------------------------------------------------------------------------------------------------

export type LightKey = "direction" | "brightness" | "shadow" | "warmth";

export interface LightSlider {
  readonly key: LightKey;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  /** The value the bar is filled from. */
  readonly from: number;
}

export const LIGHT_SLIDERS: readonly LightSlider[] = [
  { key: "direction", min: -180, max: 180, step: 5, from: 0 },
  { key: "brightness", min: -100, max: 100, step: 5, from: 0 },
  { key: "shadow", min: 0, max: 100, step: 5, from: 0 },
  { key: "warmth", min: -100, max: 100, step: 5, from: 0 },
];

/** A picture of the user brings its own shadows, colours and ground: these values wait until a mood gives the light again. */
export const waitsForMood = ({ surroundings }: Readonly<RenderSetup>, key: LightKey | "mirror"): boolean => surroundings !== undefined && (key === "shadow" || key === "warmth" || key === "mirror");

/** The light differs from what its mood or picture has by itself. Values without effect do not count. */
export const lightChanged = (setup: Readonly<RenderSetup>): boolean =>
  LIGHT_SLIDERS.some(({ key }) => !waitsForMood(setup, key) && setup[key] !== DEFAULT_RENDER_SETUP[key]) || (setup.mirror && !waitsForMood(setup, "mirror")) || setup.transparent;

/** What "Zurücksetzen" of the light sets; the mood or the picture stays. */
export const LIGHT_RESET: Readonly<Pick<RenderSetup, LightKey>> = { direction: 0, brightness: 0, shadow: 50, warmth: 0 };

/** The brightness of a picture of the user: how many times its own light. The ends of the slider reach much further than with a mood, so percent would mislead. */
export const photoBrightnessText = (language: string, brightness: number): string => `× ${photoStrengthOf({ brightness }).toLocaleString(language, { maximumSignificantDigits: 2 })}`;

/** The value in words: degrees and percent with their sign, hard to soft and cool to warm in three words. */
export function lightText(t: Translate, language: string, key: LightKey, value: number): string {
  if (key === "direction") return `${value.toLocaleString(language).replace("-", "−")}°`;
  if (key === "brightness") return `${value > 0 ? "+" : value < 0 ? "−" : ""}${percentText(Math.abs(value), language)}`;
  const share = key === "shadow" ? value / 100 : (value + 100) / 200;
  return t(`main.render.${key}Words.${share < 0.34 ? "low" : share > 0.66 ? "high" : "middle"}`);
}

/** The value a pointer means at this share of the track: whole steps, and near the middle the middle itself. */
export function valueAt({ min, max, step }: Pick<LightSlider, "min" | "max" | "step">, share: number): number {
  const raw = min + Math.min(1, Math.max(0, share)) * (max - min);
  if (min < 0 && Math.abs(raw) <= 1.5 * step) return 0;
  return Math.min(max, Math.max(min, Math.round(raw / step) * step));
}

/** The value a key leads to; null for a key that is not the slider's. */
export function valueOfKey({ min, max, step }: Pick<LightSlider, "min" | "max" | "step">, key: string, value: number): number | null {
  const to = { ArrowLeft: value - step, ArrowDown: value - step, ArrowRight: value + step, ArrowUp: value + step, PageDown: value - 5 * step, PageUp: value + 5 * step, Home: min, End: max }[key];
  return to === undefined ? null : Math.min(max, Math.max(min, to));
}

/** A lens of its own and the blur exist only in a perspective view; without them the view stays in the projection it has. */
export const needsPerspective = ({ focalLength, blur }: Pick<RenderSetup, "focalLength" | "blur">): boolean => focalLength !== undefined || blur > 0;

export const LENSES = ["wide", "normal", "tele"] as const;
export type Lens = (typeof LENSES)[number];
/** Focal lengths; null: the one of the 3D view, so nothing changes in it. */
export const FOCAL_LENGTH: Readonly<Record<Lens, number | null>> = { wide: 24, normal: null, tele: 100 };

/** The nearest of the three for any focal length (a command can set others). */
export const lensOf = (focalLength: number | undefined): Lens => (focalLength === undefined ? "normal" : focalLength < 32 ? "wide" : focalLength > 60 ? "tele" : "normal");

