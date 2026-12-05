// What the combine step is made of, as data: the operations it offers, its icon and its place in the toolbar. The dialog, the
// command and the scripted commands read it from here.
import type { CombineFeature } from "../../document/types.ts";
import type { GlyphName } from "../../ui/glyph-data.ts";
import type { TargetOperation } from "../../ui/feature-dialog/index.ts";

/** The operations in the order the dialog lists them. A combine makes no body of its own, so newBody is no operation of it. */
export const COMBINE_OPERATIONS: readonly TargetOperation[] = ["join", "cut", "intersect"];

export type CombineOperation = CombineFeature["operation"];

/** The icon of the step in the tree, the timeline and the toolbar. */
export const COMBINE_GLYPH: GlyphName = "fnCombine";

export const isCombineFeature = (feature: { type: string }): feature is CombineFeature => feature.type === "combine";
