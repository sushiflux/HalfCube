// What the offset face step is made of, as data: its icons, its place in the toolbar, the two commands that write it. The dialog,
// the command and the scripted commands read it from here.
import type { OffsetFaceFeature } from "../../document/types.ts";
import type { GlyphName } from "../../ui/glyph-data.ts";

/** Which command made the step: only the name and the icon follow it (OffsetFaceFeature.tool), never the result. */
export type OffsetFaceTool = OffsetFaceFeature["tool"];

/** The icon of the step written by "Fläche versetzen", and of the tool in the toolbar. */
export const OFFSET_FACE_GLYPH: GlyphName = "fnOffsetFace";

/** The icon of the step written by "Drücken/Ziehen", in the timeline and the tree. */
export const PRESS_PULL_GLYPH: GlyphName = "fnPushPull";

/** The icon a step shows: the one of the command that made it. */
export const glyphOfTool = (tool: OffsetFaceTool): GlyphName => (tool === "pressPull" ? PRESS_PULL_GLYPH : OFFSET_FACE_GLYPH);

/** The toolbar rank in the group "Ändern" (in its menu). */
export const OFFSET_FACE_RANK = 70;

export const isOffsetFaceFeature = (feature: { type: string }): feature is OffsetFaceFeature => feature.type === "offsetFace";
