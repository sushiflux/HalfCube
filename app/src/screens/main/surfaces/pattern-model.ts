// The three values of a pattern (size, rotation, strength) as sliders and as fields: the steps of the sliders, the texts, and what a typed text means. Pure.
import type { DocumentSettings } from "../../../document/types.ts";
import { angleNumberText, lengthNumberText } from "../../../document/display.ts";
import { lengthUnitOf, mmToUnit, unitToMm } from "../../../document/units.ts";
import { DEFAULT_TILE_MM } from "../../../materials/own-surface.ts";
import { SHIPPED_SURFACE_PREFIX, shippedSurface } from "../../../materials/shipped-surfaces.ts";
import { netOriginOf } from "../../../net-surfaces/origin.ts";
import { settingsOf, type SurfaceSettings } from "../../../materials/surface-edit.ts";
import type { Appearance } from "../../../document/types.ts";
import { parseNumber } from "../../../ui/rules.ts";
import type { SliderScale } from "../render/SetupSlider.tsx";

export type PatternKey = "size" | "rotation" | "strength";
/** The settings of a target; undefined: they differ within it. */
export type SharedSettings = { readonly [K in keyof SurfaceSettings]: SurfaceSettings[K] | undefined };

/** The sizes the slider reaches (mm); a field takes every size there can be. */
const SLIDER_MM = { min: 5, max: 10_000 } as const;
const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));
const tidy = (v: number): number => Number(v.toPrecision(6));

/** A round step for a number of this height: a twentieth to a fiftieth of it. */
export function stepAt(v: number): number {
  const power = 10 ** Math.floor(Math.log10(v) + 1e-9), first = v / power;
  return first < 2 - 1e-9 ? power / 20 : first < 5 - 1e-9 ? power / 10 : power / 2;
}
export const nice = (v: number): number => tidy(Math.round(v / stepAt(v)) * stepAt(v));

/** The slider of the size runs in equal ratios and holds at round numbers of the document's unit. */
export function sizeScale(settings: Pick<DocumentSettings, "lengthUnit">, range: { min: number; max: number }): SliderScale {
  const unit = lengthUnitOf(settings), min = Math.max(SLIDER_MM.min, range.min), max = Math.min(SLIDER_MM.max, range.max);
  const round = (mm: number): number => clamp(unitToMm(nice(mmToUnit(mm, unit)), unit), min, max);
  const step = (mm: number, by: number): number => {
    let shown = mmToUnit(mm, unit);
    for (let i = Math.abs(by); i > 0; i--) {
      const s = stepAt(by > 0 ? shown : shown * 0.999);
      shown = tidy((by > 0 ? Math.floor(shown / s + 1e-6) + 1 : Math.ceil(shown / s - 1e-6) - 1) * s);
    }
    return clamp(unitToMm(shown, unit), min, max);
  };
  return {
    min,
    max,
    share: (mm) => clamp(Math.log(mm / min) / Math.log(max / min), 0, 1),
    at: (share) => (share <= 0 ? min : share >= 1 ? max : round(min * (max / min) ** share)),
    key: (key, mm) => {
      const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -5, PageUp: 5 }[key];
      return key === "Home" ? min : key === "End" ? max : by === undefined ? null : step(mm, by);
    },
  };
}

/** An angle as -180 < a <= 180. */
export const turned = (deg: number): number => {
  const a = ((deg % 360) + 360) % 360;
  return tidy(a > 180 ? a - 360 : a);
};

/** The value as the field shows it, without its unit. */
export function patternText(key: PatternKey, value: number, settings: DocumentSettings, decimalComma: boolean): string {
  if (key === "size") {
    // A pattern may be finer than the decimals of the document: it never reads as 0.
    const text = lengthNumberText(value, settings, decimalComma);
    return parseNumber(text) === 0 ? String(tidy(mmToUnit(value, lengthUnitOf(settings)))).replace(".", decimalComma ? "," : ".") : text;
  }
  if (key === "rotation") return angleNumberText(value, settings, decimalComma);
  return String(tidy(Math.round(value * 1000) / 10)).replace(".", decimalComma ? "," : ".");
}

export interface PatternRange {
  readonly min: number;
  readonly max: number;
}
export const PATTERN_RANGE: Readonly<Record<"rotation" | "strength", PatternRange>> = { rotation: { min: -360, max: 360 }, strength: { min: 0, max: 1 } };

/** A typed text as a value of the document; null: no number, or outside the range. */
export function readPattern(key: PatternKey, text: string, settings: Pick<DocumentSettings, "lengthUnit">, range: PatternRange): number | null {
  const n = parseNumber(text.replace("−", "-"));
  if (n === undefined) return null;
  const value = key === "size" ? unitToMm(n, lengthUnitOf(settings)) : key === "strength" ? tidy(n / 100) : n;
  return value >= range.min - 1e-9 && value <= range.max + 1e-9 ? clamp(value, range.min, range.max) : null;
}

/** How the surface lay when it was new; null for one that has no pictures. */
export function startSettings(a: Pick<Appearance, "texture" | "libraryId">): SurfaceSettings | null {
  if (!a.texture) return null;
  const shipped = a.libraryId?.startsWith(SHIPPED_SURFACE_PREFIX) ? shippedSurface(a.libraryId.slice(SHIPPED_SURFACE_PREFIX.length)) : undefined;
  if (shipped) return settingsOf({ tileWidth: shipped.texture.tileWidth, tileHeight: shipped.texture.tileHeight, rotation: shipped.texture.rotation, ...(shipped.texture.strength === undefined ? {} : { strength: shipped.texture.strength }), ...(shipped.texture.seamless === undefined ? {} : { seamless: shipped.texture.seamless }) });
  // One from the net has its real size, which is noted with where it came from; without the note the size stays.
  const net = netOriginOf(a);
  if (net) return { size: net.width ?? a.texture.tileWidth, rotation: 0, strength: 1, seamless: false };
  return { size: DEFAULT_TILE_MM, rotation: 0, strength: 1, seamless: false };
}

export const sameSettings = (a: SharedSettings, b: SharedSettings): boolean => a.size === b.size && a.rotation === b.rotation && a.strength === b.strength && a.seamless === b.seamless;
