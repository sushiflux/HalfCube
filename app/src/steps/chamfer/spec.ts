// What the chamfer step is made of, as data: the kinds of chamfer it offers, the start values of a new set, its place in the toolbar.
// The dialog, the command and the scripted commands read it from here.
import type { ChamferFeature } from "../../document/types.ts";
import type { GlyphName } from "../../ui/glyph-data.ts";

export type ChamferKind = ChamferFeature["sets"][number]["kind"];

/** The kinds in the order the dialog lists them: the same distance on both faces, two distances, a distance and an angle. */
export const CHAMFER_KINDS: readonly ChamferKind[] = ["equal", "twoDistances", "distanceAngle"];

/** The icon of the step in the tree, the timeline and the toolbar. */
export const CHAMFER_GLYPH: GlyphName = "fnChamfer";

/** The toolbar rank in the group "Ändern" (after the fillet at 10). */
export const CHAMFER_RANK = 20;

/** The angle (degrees) a new set of the kind "distanceAngle" starts with: its distance and second distance start at 10 mm (E106), like every length. */
export const CHAMFER_START_ANGLE_DEG = 45;

/** The shortest distance (mm) and the open range of the angle (degrees) the engine chamfers; the rules live in the document layer (document/kinds/chamfer.ts). */
export { MAX_CHAMFER_ANGLE_DEG, MIN_CHAMFER_MM } from "../../document/kinds/chamfer.ts";

export const isChamferFeature = (feature: { type: string }): feature is ChamferFeature => feature.type === "chamfer";
