// The start values of a new extrusion: the length every function dialog starts at (ui/feature-dialog/defaults.ts, 10 mm), named for this kind.
import type { Quantity } from "../../document/types.ts";
import { FEATURE_START_LENGTH, FEATURE_START_LENGTH_MM } from "../../ui/feature-dialog/defaults.ts";

export const EXTRUDE_START_LENGTH_MM = FEATURE_START_LENGTH_MM;

/** The length of a new extrusion, as a document quantity. */
export const EXTRUDE_DEFAULT_LENGTH: Quantity = FEATURE_START_LENGTH;

/** The key label shown in the tooltip of the toolbar button (the physical key is KeyE, see isExtrudeKey in extrude-key.ts). */
export const EXTRUDE_KEY_LABEL = "E";
