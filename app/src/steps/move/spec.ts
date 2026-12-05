// What the move step is made of, as data: the kinds of motion the dialog offers, the start values, the symbol. The dialog, the command
// and the scripted commands read it from here; the align step shares the objects, the copy and the preview with it (steps/move/editor.ts).
import type { AlignFeature, MoveFeature } from "../../document/types.ts";
import type { GlyphName } from "../../ui/glyph-data.ts";

export type MoveTransform = MoveFeature["transform"];

/** The four ways a move step moves its bodies (the protocol's MoveTransform tags). */
export type MoveKind = MoveTransform["kind"];

/** The kinds the dialog lets the user choose, in the order of its bar; a free motion (the handles in the view) is only there once it was made. */
export const MOVE_KINDS: readonly MoveKind[] = ["translate", "rotate", "pointToPoint"];

/** The icon of the steps in the tree, the timeline and the toolbar. */
export const MOVE_GLYPH: GlyphName = "fnMove";
export const ALIGN_GLYPH: GlyphName = "fnAlign";

/** The angle a new rotation starts with (a quarter turn: a first preview that shows a turn without needing a typed value). */
export const MOVE_DEFAULT_ANGLE = 90;

/** The three directions of a translation, in the order of the dialog's rows. */
export const MOVE_AXES = ["x", "y", "z"] as const;
export type MoveAxis = (typeof MOVE_AXES)[number];

export const isMoveFeature = (feature: { type: string }): feature is MoveFeature => feature.type === "move";
export const isAlignFeature = (feature: { type: string }): feature is AlignFeature => feature.type === "align";
