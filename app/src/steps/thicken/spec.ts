// What the thicken step is made of, as data: the sides it can grow to, the thinnest wall, its place in the toolbar. The dialog,
// the command and the scripted commands read it from here.
import type { ThickenFeature } from "../../document/types.ts";
import type { GlyphName } from "../../ui/glyph-data.ts";

export type ThickenSide = ThickenFeature["side"];

/** The sides in the order the dialog lists them: along the face normals, against them, half to each side. */
export const THICKEN_SIDES: readonly ThickenSide[] = ["outside", "inside", "both"];

/** The icon of the step in the tree, the timeline and the toolbar. */
export const THICKEN_GLYPH: GlyphName = "fnThicken";

/** The toolbar rank in the group "Erstellen" (after the thread at 90). */
export const THICKEN_RANK = 95;

/** The thinnest wall (mm) the engine builds; the rule lives in the document layer (document/kinds/thicken.ts). */
export { MIN_THICKEN_MM } from "../../document/kinds/thicken.ts";

export const isThickenFeature = (feature: { type: string }): feature is ThickenFeature => feature.type === "thicken";
