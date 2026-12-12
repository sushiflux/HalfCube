// The running app's line styles (Konzept 2.6.1, E140): the store on the app's preferences, the React hooks that read the line styles of the active
// theme and mode, and the custom properties the HTML on top of the 3D view reads. Changed line styles are written onto <html> as custom
// properties (CSSOM, allowed by the strict style policy), so the dimension texts, the constraint symbols, the measure layer and the palette's
// state samples follow them with no code of their own. The error colour is the one exception: it is also the colour of error texts in panels and
// dialogs, so a changed error line colour is applied only to the 3D view's area (useViewAreaLineVars), never to the rest of the window.
import { useMemo, useSyncExternalStore, type CSSProperties } from "react";
import { preferences } from "../prefs/preferences.ts";
import { createLineStylesStore, type LineStylesStore } from "../prefs/line-styles-store.ts";
import type { LineOverrides } from "../prefs/line-styles-schema.ts";
import { lineCssVars, themeLook } from "./line-styles.ts";
import { colourVar, dashVar, weightVar } from "./css.ts";
import { themeStore, useTheme } from "./runtime.ts";
import type { ColourTokens, Mode, ThemeKey } from "./themes.ts";

export const lineStylesStore: LineStylesStore = createLineStylesStore({ preferences });

/** The custom properties of the error line type: applied to the view's area only (see above). */
const VIEW_ONLY_VARS: ReadonlySet<string> = new Set([colourVar("error"), weightVar("error"), dashVar("error")]);

const subscribeLines = (listener: () => void) => lineStylesStore.subscribe(listener);

/** The user's line styles of a theme and mode. */
export function useLineOverrides(theme: ThemeKey, mode: Mode): LineOverrides {
  return useSyncExternalStore(
    subscribeLines,
    () => lineStylesStore.get(theme, mode),
    () => lineStylesStore.get(theme, mode),
  );
}

/** The colour tokens of the active theme and mode with the user's line colours in them: for the HTML in the view that colours itself (navigator, labels). */
export function useViewTokens(): ColourTokens {
  const { theme, mode } = useTheme();
  const overrides = useLineOverrides(theme, mode);
  return useMemo(() => themeLook(theme, mode, overrides).tokens, [theme, mode, overrides]);
}

/** The custom properties only the 3D view's area takes (the changed error line style), as a style object for the element around the view. */
export function useViewAreaLineVars(): CSSProperties {
  const { theme, mode } = useTheme();
  const overrides = useLineOverrides(theme, mode);
  return useMemo(() => {
    const out: Record<string, string> = {};
    for (const [name, value] of Object.entries(lineCssVars(theme, mode, overrides))) if (VIEW_ONLY_VARS.has(name)) out[name] = value;
    return out;
  }, [theme, mode, overrides]);
}

/** Writes the custom properties of the changed line styles (all but the view-only ones) onto <html>, and takes back those that are no longer changed. */
function applyToDocument(): () => void {
  let written: string[] = [];
  const apply = () => {
    const { theme, mode } = themeStore.getState();
    const root = document.documentElement;
    const vars = Object.entries(lineCssVars(theme, mode, lineStylesStore.get(theme, mode))).filter(([name]) => !VIEW_ONLY_VARS.has(name));
    const now = new Set(vars.map(([name]) => name));
    for (const name of written) if (!now.has(name)) root.style.removeProperty(name);
    for (const [name, value] of vars) root.style.setProperty(name, value);
    written = [...now];
  };
  apply();
  const offTheme = themeStore.subscribe(apply);
  const offLines = lineStylesStore.subscribe(apply);
  return () => {
    offTheme();
    offLines();
  };
}

// Without a page (the tests in Node) there is nothing to write to.
if (typeof document !== "undefined") applyToDocument();
// Whatever waits is written before the page goes away.
if (typeof window !== "undefined") window.addEventListener("pagehide", () => lineStylesStore.flush());
