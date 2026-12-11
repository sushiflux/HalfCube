// The colours of the draft angle and the minimum radius displays, the same in every theme (like the other analysis colours in analysis-colours.ts): what
// an analysis measures must read the same wherever it is looked at. Both scales rise in lightness from the bad end to the good one, so they stay readable in
// greyscale, for every kind of colour blindness and on the light and the dark themes; the hue only adds to that.

/**
 * The draft angle: three bands from the darkest (the wall leans against the pull direction: the part cannot come out) over a middle one (less draft than
 * wanted, or none) to the lightest (enough draft). Relative luminance 0.04, 0.25 and 0.93, so each step is at least 3.2:1 from the one before.
 */
export const DRAFT_COLOURS = { against: "#6b1d12", short: "#c97420", enough: "#f2f8f5" } as const;

/**
 * The minimum radius: from the tightest places (value 0, deep violet) over crimson and orange to the neutral light grey of every place that is not tighter
 * than the limit. Relative luminance rises from 0.02 to 0.83 along the stops.
 */
export const RADIUS_STOPS: readonly { at: number; colour: string }[] = [
  { at: 0, colour: "#3b0a45" },
  { at: 0.35, colour: "#a3202f" },
  { at: 0.7, colour: "#f08a3c" },
  { at: 1, colour: "#e9ecec" },
];
