// What the fillet step is made of, as data: how the radius of a set runs along its chain, the limits of the dialog, its place in
// the toolbar. The dialog, the command and the scripted commands read it from here.
import type { FilletFeature } from "../../document/types.ts";
import type { GlyphName } from "../../ui/glyph-data.ts";

/** The icon of the step in the tree, the timeline and the toolbar. */
export const FILLET_GLYPH: GlyphName = "fnFillet";

/** The toolbar rank in the group "Ändern" (the first button after Drücken/Ziehen; the chamfer follows at 20). */
export const FILLET_RANK = 10;

/**
 * How the radius of a set runs along its chain: the same radius everywhere, a straight change from the start of the chain to its end, or support
 * points (a place along the chain with its radius). The stored set has no field for "constant": it is a set without `variable`.
 */
export type RadiusMode = "constant" | "linear" | "points";

/** The modes in the order the dialog lists them. */
export const RADIUS_MODES: readonly RadiusMode[] = ["constant", "linear", "points"];

/**
 * The most support points the dialog offers for a set: enough for a radius that swells and shrinks twice along a chain, few enough for the rows of
 * a dialog. A stored step with more (a script may write them) keeps them all; the dialog then offers up to its count.
 */
export const MAX_DIALOG_POINTS = 5;

/** The place of a support point in the dialog is a percentage of the chain's length (the step stores it as 0 to 1). */
export const PERCENT_PER_UNIT = 100;

/** The smallest radius (mm) the engine rounds with; the rule lives in the document layer (document/kinds/fillet.ts). */
export { MIN_FILLET_RADIUS_MM } from "../../document/kinds/fillet.ts";

export const isFilletFeature = (feature: { type: string }): feature is FilletFeature => feature.type === "fillet";

/** The prefix of the name of every face the step makes from an edge (`<step>:fillet:<edge name>`). */
export const filletFacePrefix = (featureId: string): string => `${featureId}:fillet:`;

/** The prefix of the name of every face the step makes at a corner (`<step>:corner:<vertex name>`). */
export const cornerFacePrefix = (featureId: string): string => `${featureId}:corner:`;
