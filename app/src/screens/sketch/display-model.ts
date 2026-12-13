// The display checkboxes of the sketch palette: which of them there are, in which order, and how they map onto the options of the sketch
// layer. They are work switches of the open window, never a setting of the document: switching one changes only what the view draws, picks
// and snaps to (see viewport/sketch/display.ts), makes no undo step and writes nothing into the document. All are on at the start.
import type { GlyphName } from "../../ui/glyph-data.ts";
import type { SketchLayerOptions } from "../../viewport/sketch/types.ts";

export type SketchShownKey = "constraints" | "dimensions" | "profile" | "points" | "helpers" | "projected";
export type SketchShown = Readonly<Record<SketchShownKey, boolean>>;

export const SHOWN_ALL: SketchShown = { constraints: true, dimensions: true, profile: true, points: true, helpers: true, projected: true };

/** One checkbox row of the palette: the key, the text key of its label, its row icon and its test id. In display order. */
export interface ShownRow {
  key: SketchShownKey;
  label: `sketch.palette.${SketchShownKey}`;
  glyph: GlyphName;
  testId: `show-${SketchShownKey}`;
}

export const SHOWN_ROWS: readonly ShownRow[] = [
  { key: "constraints", label: "sketch.palette.constraints", glyph: "constraintsShown", testId: "show-constraints" },
  { key: "dimensions", label: "sketch.palette.dimensions", glyph: "dimensionsShown", testId: "show-dimensions" },
  { key: "profile", label: "sketch.palette.profile", glyph: "profileShown", testId: "show-profile" },
  { key: "points", label: "sketch.palette.points", glyph: "pointsShown", testId: "show-points" },
  { key: "helpers", label: "sketch.palette.helpers", glyph: "helpersShown", testId: "show-helpers" },
  { key: "projected", label: "sketch.palette.projected", glyph: "projectedShown", testId: "show-projected" },
];

/** The same choice with one checkbox changed (the same object when nothing changes, so a state hook does not render again). */
export function withShown(shown: SketchShown, key: SketchShownKey, on: boolean): SketchShown {
  return shown[key] === on ? shown : { ...shown, [key]: on };
}

/** The display members of the sketch layer's options for the choice. */
export function layerDisplayOf(shown: SketchShown): Pick<SketchLayerOptions, "showConstraints" | "showDimensions" | "showProfile" | "showPoints" | "showHelpers" | "showProjected"> {
  return {
    showConstraints: shown.constraints,
    showDimensions: shown.dimensions,
    showProfile: shown.profile,
    showPoints: shown.points,
    showHelpers: shown.helpers,
    showProjected: shown.projected,
  };
}

/** The choice that belongs to the layer's options (a missing member means shown). */
export function shownOf(options: SketchLayerOptions): SketchShown {
  return {
    constraints: options.showConstraints,
    dimensions: options.showDimensions,
    profile: options.showProfile !== false,
    points: options.showPoints !== false,
    helpers: options.showHelpers !== false,
    projected: options.showProjected !== false,
  };
}
