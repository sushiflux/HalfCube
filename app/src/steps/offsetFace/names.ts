// The default names of the steps the offset face dialog writes, in the language at the moment a step is made: "Fläche versetzen1" for the command of
// that name and "Drücken/Ziehen1" for the step "Drücken/Ziehen" writes through the same dialog. Both commands hand this to hostOf (start.ts).
import { i18n } from "../../i18n/runtime.ts";
import type { OffsetFaceHost } from "./start.ts";

export const offsetFaceNames: OffsetFaceHost["names"] = {
  step: (n, tool) => i18n.getState().t(tool === "pressPull" ? "steps.pressPull.stepName" : "steps.offsetFace.stepName", { n }),
};
