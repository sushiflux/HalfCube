// What the draft step is made of, as data: the angle a new step starts with, the limit of the angle, its place in the toolbar. The
// dialog, the command and the scripted commands read it from here.
import type { DraftFeature } from "../../document/types.ts";
import type { GlyphName } from "../../ui/glyph-data.ts";

/** The icon of the step in the tree, the timeline and the toolbar. */
export const DRAFT_GLYPH: GlyphName = "fnDraft";

/** The toolbar rank in the group "Ändern" (after Abrunden, Fase and Schale, before Skalieren). */
export const DRAFT_RANK = 40;

/**
 * The angle (deg) a new step starts with: a draft that a mould part usually has. A draft angle is no length, so the 10 mm start length of the other functions does not apply; like
 * every start value it is selected when the dialog opens, so typing replaces it.
 */
export const DEFAULT_DRAFT_ANGLE = 3;

/** The limit of a draft angle (deg), excluded; the rule lives in the document layer (document/kinds/draft.ts). */
export { DRAFT_ANGLE_LIMIT_DEG } from "../../document/kinds/draft.ts";

/** The thing the next click in the view is for: the faces to tilt, the neutral plane or the pull direction. */
export type DraftTarget = "faces" | "neutral" | "pull";

/** The targets in the order of the dialog's rows. */
export const DRAFT_TARGETS: readonly DraftTarget[] = ["faces", "neutral", "pull"];

export const isDraftFeature = (feature: { type: string }): feature is DraftFeature => feature.type === "draft";
