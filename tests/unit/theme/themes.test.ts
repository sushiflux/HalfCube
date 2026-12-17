import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { repoRoot } from "../../../config/build-info.ts";
import { FIELD_TINT_ERROR_SHARE, FIELD_TINT_SHARE, contrastRatio, evaluatePairs, mixOverSurface, parseHex } from "../../../app/src/theme/contrast.ts";
import { buildThemeCss, kebab } from "../../../app/src/theme/css.ts";
import { createThemeStore, themePreferenceKeys, type ThemeState } from "../../../app/src/theme/store.ts";
import {
  colourTokenNames,
  defaultThemeKey,
  getTheme,
  isMode,
  isThemeKey,
  modes,
  themeKeys,
  themes,
} from "../../../app/src/theme/themes.ts";

const hex = /^#[0-9a-f]{6}$/;

describe("theme data", () => {
  it("has the seven themes, Präzision is the default", () => {
    expect(themeKeys).toHaveLength(7);
    expect(defaultThemeKey).toBe("praezision");
    expect(themes.filter((t) => t.isDefault).map((t) => t.key)).toEqual(["praezision"]);
  });

  it.each(themes.map((t) => t.key))("%s has every token in light and dark as #rrggbb", (key) => {
    const theme = getTheme(key);
    for (const mode of modes) {
      for (const name of colourTokenNames) expect(theme.tokens[mode][name], `${key}.${mode}.${name}`).toMatch(hex);
    }
  });

  it("recognises keys and modes", () => {
    expect(isThemeKey("graphit")).toBe(true);
    expect(isThemeKey("unknown")).toBe(false);
    expect(isMode("dark")).toBe(true);
    expect(isMode("system")).toBe(false);
  });
});

describe("contrast maths", () => {
  it("matches the WCAG reference values", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
    // #767676 on white is the classic 4.54:1 case.
    expect(contrastRatio("#767676", "#ffffff")).toBeCloseTo(4.54, 2);
  });
});

/**
 * Accepted exceptions:
 * in High contrast light the wordmark's "Cube" reaches only 4.98:1 instead of 7:1.
 * Function icon accent: in High contrast dark the accent #4d70ff reaches 3.07:1 on the selected
 * surface; the accent is chosen for 3:1, the stricter 4.5:1 of this theme is not met there.
 * Corner tab in two dark themes: a light symbol on the red and the red on the dark window share the span between the lightest symbol (white) and the
 * window, since ratio(white, red) times ratio(red, window) is ratio(white, window). Blaupause dark has 12.68 to share (4.5 times 3 is 13.5): the tab
 * keeps 3:1 against the window, the symbol reaches 4.12 at rest and 3.59 under the pointer. High contrast dark has 19.03 (7 times 4.5 is 31.5): the
 * symbol keeps 4.5:1, the tab 3.79 at rest and 4.20 under the pointer. The test below holds the reason.
 * The other two accepted points are not contrast numbers (Farbsicher toggles are blue/orange; the sharpened line colours
 * of the first two themes are their defaults).
 */
const accepted: Record<string, { atLeast: number }> = {
  "kontrast/light/m2": { atLeast: 4.5 },
  "kontrast/dark/u6": { atLeast: 3 },
  "blaupause/dark/t30": { atLeast: 3.5 },
  "kontrast/dark/t30": { atLeast: 4.5 },
  "kontrast/dark/u26": { atLeast: 3.75 },
  "kontrast/dark/u27": { atLeast: 4 },
};

describe("the accepted contrast of the corner tab", () => {
  it.each(themes.flatMap((t) => modes.map((m) => [t.key, m] as const)))("%s %s: an exception stands only where a white symbol and the window leave no room for both targets", (key, mode) => {
    const theme = getTheme(key);
    const { surface, cornerTab, cornerTabHover } = theme.tokens[mode];
    const need = theme.highContrast ? 7 * 4.5 : 4.5 * 3;
    const excepted = ["t30", "u26", "u27"].some((id) => accepted[`${key}/${mode}/${id}`] !== undefined);
    expect(!excepted || contrastRatio("#ffffff", surface) < need).toBe(true);
    // Under the pointer the fill is another one: darker in light mode, lighter in dark mode.
    const change = contrastRatio(cornerTabHover, "#000000") - contrastRatio(cornerTab, "#000000");
    expect(mode === "dark" ? change : -change).toBeGreaterThan(0.2);
  });
});

describe("contrast of every theme in both modes", () => {
  for (const theme of themes) {
    for (const mode of modes) {
      it(`${theme.key} ${mode}: text 4.5:1, UI and lines 3:1 (High contrast: 7:1 and 4.5:1)`, () => {
        const failures: string[] = [];
        for (const result of evaluatePairs(theme, mode)) {
          const exception = accepted[`${theme.key}/${mode}/${result.pair.id}`];
          const need = exception ? exception.atLeast : result.target;
          if (result.ratio < need) {
            failures.push(
              `${result.pair.id} ${result.pair.label}: ${result.ratio.toFixed(2)} on ${result.worstBg}, needs ${need}`,
            );
          }
        }
        expect(failures).toEqual([]);
      });
    }
  }

  it("the tints behind the active and the wrong value field use the shares of the stylesheet, and the field pairs are in the list", () => {
    const css = readFileSync(join(repoRoot, "app/src/index.css"), "utf8");
    expect(css).toContain(`--c-field-tint: color-mix(in srgb, var(--c-primary) ${Math.round(FIELD_TINT_SHARE * 100)}%, var(--c-surface));`);
    expect(css).toContain(`--c-field-tint-error: color-mix(in srgb, var(--c-error) ${Math.round(FIELD_TINT_ERROR_SHARE * 100)}%, var(--c-surface));`);
    const ids = evaluatePairs(getTheme(defaultThemeKey), "light").map((r) => r.pair.id);
    for (const id of ["t24", "t25", "u9", "u10"]) expect(ids).toContain(id);
  });

  it("the active field's tint is visibly bluish: it differs from the surface in every theme and mode", () => {
    for (const theme of themes) {
      for (const mode of modes) {
        const t = theme.tokens[mode];
        expect(mixOverSurface(t.primary, t.surface, FIELD_TINT_SHARE), `${theme.key} ${mode}`).not.toBe(t.surface);
        expect(contrastRatio(mixOverSurface(t.primary, t.surface, FIELD_TINT_SHARE), t.surface), `${theme.key} ${mode}`).toBeGreaterThan(1.05);
      }
    }
  });

  it("the accepted exception really is one (so it disappears from the list when fixed)", () => {
    const m2 = evaluatePairs(getTheme("kontrast"), "light").find((r) => r.pair.id === "m2");
    expect(m2?.ratio).toBeGreaterThanOrEqual(4.5);
    expect(m2?.ratio).toBeLessThan(7);
    expect(m2?.ratio.toFixed(2)).toBe("4.98");
  });

  it("the toggle tokens differ clearly from each other in every theme (not by colour alone: the toggle also shows a symbol)", () => {
    for (const theme of themes) {
      for (const mode of modes) {
        const t = theme.tokens[mode];
        expect(t.toggleOn).not.toBe(t.toggleOff);
      }
    }
  });
});

describe("generated stylesheet", () => {
  it("kebab-cases token names", () => {
    expect(kebab("surface2")).toBe("surface-2");
    expect(kebab("primarySoft")).toBe("primary-soft");
    expect(kebab("accent1")).toBe("accent-1");
    expect(kebab("sketchUnder")).toBe("sketch-under");
  });

  it("is up to date (run `npm run make:theme-css` after changing the theme data)", () => {
    const file = readFileSync(join(repoRoot, "app", "src", "theme", "themes.generated.css"), "utf8").replace(/\r\n/g, "\n");
    expect(file).toBe(buildThemeCss());
  });

  it("has one block per theme and mode and every colour token in it", () => {
    const css = buildThemeCss();
    for (const theme of themes) {
      for (const mode of modes) {
        const start = css.indexOf(`:root[data-theme="${theme.key}"][data-mode="${mode}"] {`);
        expect(start, `${theme.key} ${mode}`).toBeGreaterThan(-1);
        const body = css.slice(start, css.indexOf("\n}\n", start));
        for (const name of colourTokenNames) {
          expect(body).toContain(`--c-${kebab(name)}: ${theme.tokens[mode][name]};`);
        }
      }
    }
  });

  it("keeps the wordmark colours out of the theme blocks (fixed per mode)", () => {
    const css = buildThemeCss();
    const start = css.indexOf(':root[data-theme="graphit"][data-mode="dark"] {');
    const body = css.slice(start, css.indexOf("\n}\n", start));
    expect(body).not.toContain("--wm-");
    expect(css).toContain(':root[data-mode="dark"] {\n  --wm-half: #ffffff;\n  --wm-cube: #4cd1e0;');
  });
});

describe("Tailwind wiring", () => {
  const indexCss = readFileSync(join(repoRoot, "app", "src", "index.css"), "utf8");

  it("maps every colour token to a Tailwind colour (text is called fg)", () => {
    const missing = colourTokenNames.filter((name) => {
      const tw = name === "text" ? "fg" : kebab(name);
      return !indexCss.includes(`--color-${tw}: var(--c-${kebab(name)});`);
    });
    expect(missing).toEqual([]);
  });

  it("removes the default palette so components cannot hard-code colours", () => {
    expect(indexCss).toContain("--color-*: initial;");
  });
});

function memoryPrefs(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    get: (k: string) => data.get(k),
    set: (k: string, v: string) => {
      data.set(k, v);
    },
  };
}

describe("theme store", () => {
  it("starts from the system once, stores it, and then ignores the system", () => {
    const prefs = memoryPrefs();
    const first = createThemeStore({ preferences: prefs, prefersDark: () => true });
    expect(first.getState()).toEqual({ theme: "praezision", mode: "dark" });
    expect(prefs.data.get(themePreferenceKeys.mode)).toBe("dark");
    const second = createThemeStore({ preferences: prefs, prefersDark: () => false });
    expect(second.getState().mode).toBe("dark");
  });

  it("falls back to light and the default theme for unusable stored values", () => {
    const prefs = memoryPrefs({ [themePreferenceKeys.theme]: "nope", [themePreferenceKeys.mode]: "system" });
    const store = createThemeStore({ preferences: prefs, prefersDark: () => false });
    expect(store.getState()).toEqual({ theme: "praezision", mode: "light" });
  });

  it("stores the choice, notifies listeners and applies it", () => {
    const prefs = memoryPrefs();
    const applied: ThemeState[] = [];
    const store = createThemeStore({ preferences: prefs, prefersDark: () => false, apply: (s) => applied.push(s) });
    let calls = 0;
    const off = store.subscribe(() => calls++);
    store.setTheme("graphit");
    store.setMode("dark");
    store.setMode("dark");
    expect(store.getState()).toEqual({ theme: "graphit", mode: "dark" });
    expect(prefs.data.get(themePreferenceKeys.theme)).toBe("graphit");
    expect(calls).toBe(2);
    expect(applied.at(-1)).toEqual({ theme: "graphit", mode: "dark" });
    off();
    store.setMode("light");
    expect(calls).toBe(2);
  });

  it("an override changes the state without storing it", () => {
    const prefs = memoryPrefs({ [themePreferenceKeys.mode]: "light" });
    const store = createThemeStore({ preferences: prefs, prefersDark: () => false, override: { theme: "blaupause", mode: "dark" } });
    expect(store.getState()).toEqual({ theme: "blaupause", mode: "dark" });
    expect(prefs.data.get(themePreferenceKeys.mode)).toBe("light");
    expect(prefs.data.has(themePreferenceKeys.theme)).toBe(false);
  });
});

describe("pairs of the shared components that are not in the pair table", () => {
  const blend = (fg: string, bg: string, alpha: number): string => {
    const f = parseHex(fg);
    const b = parseHex(bg);
    const c = f.map((v, i) => Math.round(v * alpha + (b[i] ?? 0) * (1 - alpha)));
    return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
  };

  it("the overlay scroll thumb (muted at 70 % opacity) stays at 3:1 on the surfaces it sits on", () => {
    const failures: string[] = [];
    for (const theme of themes) {
      for (const mode of modes) {
        const t = theme.tokens[mode];
        for (const bg of ["surface", "surface2"] as const) {
          const ratio = contrastRatio(blend(t.muted, t[bg], 0.7), t[bg]);
          if (ratio < 3) failures.push(`${theme.key} ${mode} on ${bg}: ${ratio.toFixed(2)}`);
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it("the warning colour (the hover amber) stays at 3:1 on surface as an icon", () => {
    const failures: string[] = [];
    for (const theme of themes) {
      for (const mode of modes) {
        const t = theme.tokens[mode];
        const ratio = contrastRatio(t.hover, t.surface);
        if (ratio < 3) failures.push(`${theme.key} ${mode}: ${ratio.toFixed(2)}`);
      }
    }
    expect(failures).toEqual([]);
  });
});
