// The look of a sketch on a drawing sheet. The paper is white in every theme, so the sketch always takes the light colours of the
// theme, with the line colours, widths and dashes the user has set for the light look; the paper takes the place of the view colour.
import type { CSSProperties } from "react";
import type { LineOverrides } from "../../prefs/line-styles-schema.ts";
import { colourVar, lookVars } from "../../theme/css.ts";
import { themeLook } from "../../theme/line-styles.ts";
import { paperColour, symbolColourNames, symbolColours, type ThemeKey } from "../../theme/themes.ts";
import { styleFromTheme, type ViewportStyle } from "../style.ts";

/** What the lines of a sketch on a sheet are drawn with. `overrides` are the user's line styles of the LIGHT look of this theme. */
export function sheetSketchStyle(theme: ThemeKey, overrides?: LineOverrides): ViewportStyle {
  return { ...styleFromTheme(theme, "light", overrides), background: paperColour };
}

/**
 * The style of the element around the HTML that lies on a sketch on a sheet (dimension texts, constraint symbols, value fields):
 * the light colours of the theme as custom properties, whatever the window shows.
 */
export function sheetSketchVars(theme: ThemeKey, overrides?: LineOverrides): CSSProperties {
  const vars: Record<string, string> = {};
  for (const [name, value] of lookVars(themeLook(theme, "light", overrides))) vars[name] = value;
  for (const name of symbolColourNames) vars[colourVar(name)] = symbolColours.light[name];
  vars[colourVar("viewport")] = paperColour;
  // The tints of the value fields are mixed at the root of the page, from the colours of the window; here from the ones above, as index.css does it.
  vars["--c-field-tint"] = `color-mix(in srgb, var(${colourVar("primary")}) 18%, var(${colourVar("surface")}))`;
  vars["--c-field-tint-error"] = `color-mix(in srgb, var(${colourVar("error")}) 12%, var(${colourVar("surface")}))`;
  return { ...vars, colorScheme: "light", color: `var(${colourVar("text")})` };
}
