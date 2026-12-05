// What the remove step is made of, as data: its symbol and its place in the toolbar. The dialog, the command and the scripted
// commands read it from here.
import type { RemoveFeature } from "../../document/types.ts";
import type { GlyphName } from "../../ui/glyph-data.ts";

/** The icon of the step in the tree, the timeline and the toolbar. */
export const REMOVE_GLYPH: GlyphName = "fnRemove";

/** The toolbar rank in the group "Ändern" (the tools "Löschen" at 150 and "Alle berechnen" at 160 follow it). */
export const REMOVE_RANK = 140;

export const isRemoveFeature = (feature: { type: string }): feature is RemoveFeature => feature.type === "remove";
