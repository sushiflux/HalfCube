// What the replace face step is made of, as data: its icon, its place in the toolbar, the two things the dialog chooses. The dialog,
// the command and the scripted commands read it from here.
import type { ReplaceFaceFeature } from "../../document/types.ts";
import type { GlyphName } from "../../ui/glyph-data.ts";

/** The icon of the step and of the tool in the toolbar. */
export const REPLACE_FACE_GLYPH: GlyphName = "fnReplaceFace";

/** The toolbar rank in the group "Ändern" (in its menu, after "Fläche versetzen"). */
export const REPLACE_FACE_RANK = 80;

/** What the next click in the view is for: the faces to replace, or the target that replaces them. */
export type ReplaceFaceAim = "faces" | "target";

export const isReplaceFaceFeature = (feature: { type: string }): feature is ReplaceFaceFeature => feature.type === "replaceFace";
