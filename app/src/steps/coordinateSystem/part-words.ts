// How the parts of a coordinate system are named in words: by the system and the part ("Koordinatensystem1, XY-Ebene"), never by the origin planes'
// words ("Oben (XY)"), which would be wrong for a system that is turned. One place for the field of a dialog and the label of a sketch on its plane.
import type { Translate } from "../../i18n/core.ts";
import type { MessageKey } from "../../i18n/types.ts";

/** The part of a coordinate system a reference or a sketch plane names: a plane, an axis or the origin. */
export type SystemPart = "xy" | "xz" | "yz" | "x" | "y" | "z" | "origin";

const PART_KEY = {
  xy: "steps.coordinateSystem.partPlaneXy",
  xz: "steps.coordinateSystem.partPlaneXz",
  yz: "steps.coordinateSystem.partPlaneYz",
  x: "steps.coordinateSystem.partAxisX",
  y: "steps.coordinateSystem.partAxisY",
  z: "steps.coordinateSystem.partAxisZ",
  origin: "steps.coordinateSystem.partOrigin",
} as const satisfies Readonly<Record<SystemPart, MessageKey>>;

/** The name of a part alone: "XY-Ebene", "X-Achse", "Ursprung". */
export const systemPartWord = (t: Translate, part: SystemPart): string => t(PART_KEY[part]);

/** The name of a part of the system called `system`: "Koordinatensystem1, XY-Ebene". */
export const systemPartName = (t: Translate, system: string, part: SystemPart): string => t("steps.coordinateSystem.partName", { system, part: systemPartWord(t, part) });
