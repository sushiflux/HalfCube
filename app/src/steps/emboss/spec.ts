// The constants of the emboss step: its icon in the toolbar, the tree and the timeline, and its two modes.
import type { EmbossFeature } from "../../document/types.ts";
import type { GlyphName } from "../../ui/glyph-data.ts";

/** The icon of the step in the tree, the timeline and the toolbar. */
export const EMBOSS_GLYPH: GlyphName = "fnEmboss";

/** The toolbar rank in the group "Erstellen" (after the web at 81, before thickening at 90). */
export const EMBOSS_RANK = 85;

export type EmbossMode = EmbossFeature["mode"];

/** emboss: the regions stand out of the faces (joined to the body); engrave: they are sunk into them (cut from the body). */
export const EMBOSS_MODES: readonly EmbossMode[] = ["emboss", "engrave"];

export const isEmbossFeature = (feature: { type: string }): feature is EmbossFeature => feature.type === "emboss";
