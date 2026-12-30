// The slider of the brightness of a light: steps that grow with the value, so a weak light can be set as finely as a strong one. Pure.
import { GLOW_MAX_STRENGTH, GLOW_MIN_STRENGTH } from "../../../materials/glow.ts";
import type { SliderScale } from "../render/SetupSlider.tsx";

/** The values the brightness slider holds. */
export const GLOW_STEPS: readonly number[] = [GLOW_MIN_STRENGTH, 1, 1.5, 2, 3, 4, 5, 7, 10, 15, 20, 25, 30, 40, 50, 60, 70, 80, 90, GLOW_MAX_STRENGTH];

/** A slider that holds these values, each as far from the next as any other: for a value that is felt in ratios. */
export function steppedScale(steps: readonly number[]): SliderScale {
  const last = steps.length - 1;
  const nearest = (value: number): number => steps.reduce((best, v, i) => (Math.abs(Math.log(v / value)) < Math.abs(Math.log(steps[best]! / value)) ? i : best), 0);
  return {
    min: steps[0]!,
    max: steps[last]!,
    share: (value) => nearest(value) / last,
    at: (share) => steps[Math.round(Math.min(1, Math.max(0, share)) * last)]!,
    key: (key, value) => {
      const at = nearest(value);
      const to = key === "ArrowRight" || key === "ArrowUp" ? at + 1 : key === "ArrowLeft" || key === "ArrowDown" ? at - 1 : key === "PageUp" ? at + 3 : key === "PageDown" ? at - 3 : key === "Home" ? 0 : key === "End" ? last : null;
      return to === null ? null : steps[Math.min(last, Math.max(0, to))]!;
    },
  };
}

export const glowScale: SliderScale = steppedScale(GLOW_STEPS);
