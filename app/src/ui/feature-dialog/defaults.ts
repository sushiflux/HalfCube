// The start values every function dialog shares. A length starts at 10 mm everywhere (the dialog, the commands, the scripts), so the value
// is named once here.
import type { Quantity } from "../../document/types.ts";

export const FEATURE_START_LENGTH_MM = 10;

/** The length of a new step, as a document quantity. */
export const FEATURE_START_LENGTH: Quantity = { value: FEATURE_START_LENGTH_MM, unit: "mm" };
