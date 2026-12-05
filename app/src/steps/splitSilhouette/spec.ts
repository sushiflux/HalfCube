// What the silhouette split step is made of, as data: the values of its dialog, the rows a click in the view can be for, its icon.
// The dialog, the command and the scripted commands read it from here.
import type { BodyFaceRef, GeomRef, SplitSilhouetteFeature } from "../../document/types.ts";
import type { GlyphName } from "../../ui/glyph-data.ts";

/** The icon of the step in the tree, the timeline and the toolbar. */
export const SPLIT_SILHOUETTE_GLYPH: GlyphName = "fnSplitSilhouette";

/** Chosen faces of one body, or every face of a body. */
export type SilhouetteScope = "faces" | "body";

export const SILHOUETTE_SCOPES: readonly SilhouetteScope[] = ["faces", "body"];

/** The row of the dialog the next click in the view is for: the faces or the body (by the scope), or the direction. */
export type SplitSilhouetteTarget = "target" | "direction";

/** The values of the dialog. The faces and the body are kept side by side, so switching the scope and back keeps what was chosen. */
export interface SplitSilhouetteDraft {
  scope: SilhouetteScope;
  faces: readonly BodyFaceRef[];
  body: string | null;
  /** The view direction: a plane (its normal) or an axis; null while none is chosen. */
  direction: GeomRef | null;
}

export const isSplitSilhouetteFeature = (feature: { type: string }): feature is SplitSilhouetteFeature => feature.type === "splitSilhouette";
