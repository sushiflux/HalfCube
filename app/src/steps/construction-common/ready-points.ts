// THE SWITCH: the extended points whose engine side is built. Add a method's name here in the same change that makes the
// engine answer it (construction_def_<name>.cpp builds instead of unsupported_feature); the tool then appears in the toolbar menu and the
// method opens its dialog. Nothing else has to change: methods, fields, texts and symbols are in place (texts and tests are written along with the engine side).
// A method that is not listed is hidden from the toolbar and refuses to start (ready.ts). The basic ways are always ready.
import type { BLOCK6_POINT_METHODS } from "./methods.ts";

export const READY_POINT_METHODS: readonly (typeof BLOCK6_POINT_METHODS)[number][] = ["at", "twoCurves", "threePlanes", "curvePlane", "pointAlongPath"];
