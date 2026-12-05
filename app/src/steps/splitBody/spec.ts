// What the split body step is made of, as data: the values of its dialog, the rows a click in the view can be for, its icon. The
// dialog, the command and the scripted commands read it from here.
import type { SplitBodyFeature, SplitTool } from "../../document/types.ts";
import type { GlyphName } from "../../ui/glyph-data.ts";

/** The icon of the step in the tree, the timeline and the toolbar. */
export const SPLIT_BODY_GLYPH: GlyphName = "fnSplitBody";

/**
 * What a click on a face is as a tool: the face itself (or a plane: an origin plane, a construction plane) or the whole body the face belongs to. Only
 * what the next click means; the tools chosen so far stay, whatever their kind.
 */
export type SplitBodyToolKind = "surface" | "body";

export const SPLIT_BODY_TOOL_KINDS: readonly SplitBodyToolKind[] = ["surface", "body"];

/** The row of the dialog the next click in the view is for. */
export type SplitBodyTarget = "body" | "tools";

/** The values of the dialog. */
export interface SplitBodyDraft {
  /** The body that is split; null while none is chosen. */
  body: string | null;
  /** The tools, in the order of the clicks (planes, faces, bodies). */
  tools: readonly SplitTool[];
  /** A face tool that does not reach across the body is extended along its own surface. */
  extendTool: boolean;
  /** What the next click on a face is as a tool. */
  toolKind: SplitBodyToolKind;
}

export const isSplitBodyFeature = (feature: { type: string }): feature is SplitBodyFeature => feature.type === "splitBody";
