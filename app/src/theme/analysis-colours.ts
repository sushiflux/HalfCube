// The colours of the analysis displays. They live with the theme module (the renderer owns no colour literal) and are the same in every
// theme: they are what an analysis measures and must read the same wherever it is looked at. The zebra's two stripe colours, the two
// colour scales of the curvature map (own scales, not borrowed from any CAD program) and the candidates for the comb lines, from which
// viewport/analysis-style.ts picks per theme and mode the first one that is readable on every background.

/** Colours of the two stripe kinds, "#rrggbb": the same in every theme. */
export const ZEBRA_LIGHT = "#f4f7fa";
export const ZEBRA_DARK = "#121c26";

export interface ColourStop {
  at: number;
  /** "#rrggbb" */
  colour: string;
}

/**
 * Diverging, for signed values: concave warm, flat neutral, convex cool. Sequential, for the maximum curvature: flat neutral up to
 * strongly curved deep indigo. The stops are in sRGB and are blended in sRGB, like a CSS gradient.
 */
export const COLOUR_SCALES: Readonly<Record<"diverging" | "sequential", readonly ColourStop[]>> = {
  diverging: [
    { at: 0, colour: "#8f3305" },
    { at: 0.2, colour: "#d9772a" },
    { at: 0.38, colour: "#f0b878" },
    { at: 0.5, colour: "#eef0ee" },
    { at: 0.62, colour: "#8fc3e3" },
    { at: 0.8, colour: "#2f84bf" },
    { at: 1, colour: "#0a3d73" },
  ],
  sequential: [
    { at: 0, colour: "#eaf0f2" },
    { at: 0.28, colour: "#a6d7cc" },
    { at: 0.55, colour: "#3f9ab8" },
    { at: 0.8, colour: "#2d55a3" },
    { at: 1, colour: "#2a1260" },
  ],
};

/** Candidates for the comb lines in order of preference. Light mode: deep magentas; dark mode: light pinks. */
export const COMB_CANDIDATES: Readonly<Record<"light" | "dark", readonly string[]>> = {
  light: ["#b3157d", "#9c0f6b", "#850c5a", "#6d0a49", "#4f0735", "#2a031c", "#000000"],
  dark: ["#ff7ac8", "#ff94d3", "#ffadde", "#ffc7ea", "#ffe0f4", "#ffffff"],
};

/**
 * The two colours of the accessibility display, the same in every theme: what a straight tool can reach is a light blue, what is covered a dark brown-orange.
 * They differ in lightness (at least 3:1, so also in greyscale and for every kind of colour blindness) as well as in hue (blue against orange, the pair that
 * stays apart for red-green colour blindness), and each keeps at least 1.5:1 against the surface, the view and the background of all seven themes in light
 * and dark (no pair of fixed colours does more: a colour that is 3:1 clear of a white background is not clear of a black one).
 */
export const ACCESSIBILITY_COLOURS = { free: "#52b1e0", covered: "#8f3008" } as const;

/**
 * The look of a section as shares: how much of the tint of a body is at most in the colour of its closed cut (the rest is the colour of a face), how far the two tints are apart at least (distance of their sRGB values), how strongly the
 * edge colour of the theme shows in the hatching on it, and the light fill of the plane in its frame.
 */
export const SECTION_SHARES = { capTint: 0.5, apart: 30, hatch: 0.38, plane: 0.07 } as const;
