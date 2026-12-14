// What the scale step is made of, as data: the two ways to say the factor, the factor a new step starts with, the smallest factor.
// The dialog, the command and the scripted commands read it from here.
import type { ScaleFeature } from "../../document/types.ts";
import type { GlyphName } from "../../ui/glyph-data.ts";

/** One factor for all three axes, or one per model axis. */
export type ScaleMode = "uniform" | "axes";

/** The modes in the order the dialog lists them. */
export const SCALE_MODES: readonly ScaleMode[] = ["uniform", "axes"];

/** The axes of a per-axis scaling, in the order of the fields. */
export const SCALE_AXES = ["x", "y", "z"] as const;
export type ScaleAxis = (typeof SCALE_AXES)[number];

/** The icon of the step in the tree, the timeline and the toolbar. */
export const SCALE_GLYPH: GlyphName = "fnScale";

/**
 * The factor a new step starts with. A factor is a plain number and no length, so the 10 mm start length of the other functions does not apply; 2 makes the preview show
 * a change at once (a start of 1 would change nothing), and like every start value it is selected when the dialog opens, so typing replaces it.
 */
export const DEFAULT_SCALE_FACTOR = 2;

/** The smallest factor the engine takes; the rule lives in the document layer (document/kinds/scale.ts). */
export { MIN_SCALE_FACTOR } from "../../document/kinds/scale.ts";

export const isScaleFeature = (feature: { type: string }): feature is ScaleFeature => feature.type === "scale";
