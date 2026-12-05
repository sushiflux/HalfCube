// What the split face step is made of, as data: the values of its dialog, the rows a click in the view can be for, its icon. The
// dialog, the command and the scripted commands read it from here.
import type { BodyFaceRef, GeomRef, SplitFaceFeature, SplitTool } from "../../document/types.ts";
import type { SplitCurvesTool } from "../split-common/tools.ts";
import type { GlyphName } from "../../ui/glyph-data.ts";

/** The icon of the step in the tree, the timeline and the toolbar. */
export const SPLIT_FACE_GLYPH: GlyphName = "fnSplitFace";

/** The tool is a plane or a face, or curves of a sketch projected onto the faces. */
export type SplitFaceToolKind = "surface" | "curves";

export const SPLIT_FACE_TOOL_KINDS: readonly SplitFaceToolKind[] = ["surface", "curves"];

/** How curves reach the faces: at right angles onto each face, or along a chosen direction. */
export type SplitProjection = SplitCurvesTool["project"];

export const SPLIT_PROJECTIONS: readonly SplitProjection[] = ["normal", "along"];

/** The row of the dialog the next click in the view is for. */
export type SplitFaceTarget = "faces" | "tool" | "direction";

/**
 * The values of the dialog. A plane or face tool and the curves are kept side by side, so switching the kind of tool and back keeps what was chosen;
 * the step takes the one of `toolKind`.
 */
export interface SplitFaceDraft {
  /** The faces that are split, all of one body. */
  faces: readonly BodyFaceRef[];
  toolKind: SplitFaceToolKind;
  /** A plane or face tool; null while none is chosen. */
  surface: Extract<SplitTool, { kind: "plane" | "face" }> | null;
  /** The sketch and its curves; null while none is chosen. */
  curves: { sketch: string; curves: readonly string[] } | null;
  project: SplitProjection;
  /** The direction of a projection along a direction; null while none is chosen. */
  direction: GeomRef | null;
}

export const isSplitFaceFeature = (feature: { type: string }): feature is SplitFaceFeature => feature.type === "splitFace";
