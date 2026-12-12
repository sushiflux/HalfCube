// The colour a theme shows for the state "fully constrained" while the user has not chosen one (setting "Farbe für vollständig bestimmt").
// Almost every theme starts with green. The light mode of "Farbsicher" starts with blue: there the area fill and the band of a green
// "fully constrained" loop cannot be told from the red-ish "under-constrained" one with a red-green colour vision deficiency (colour
// difference below 10 whatever the green), while blue stays apart (intern/recherche/farbsicher-simulation.md). A choice the user made wins.
import type { Mode, ThemeKey } from "./themes.ts";

/** The two colours the state can be drawn in (tokens sketchFull and sketchFullBlue). */
export type SketchFullColour = "green" | "blue";

/** Themes and modes whose start colour is blue; every other combination starts green. */
const BLUE_BY_DEFAULT: Readonly<Partial<Record<ThemeKey, readonly Mode[]>>> = {
  farbsicher: ["light"],
};

/** The start colour of fully constrained geometry in this theme and mode. */
export function defaultSketchColour(theme: ThemeKey, mode: Mode): SketchFullColour {
  return BLUE_BY_DEFAULT[theme]?.includes(mode) ? "blue" : "green";
}
