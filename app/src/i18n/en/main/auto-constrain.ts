// English texts of the setting "Add constraints automatically when finishing" (typed against de/main/auto-constrain.ts).
import type { MainTexts } from "../../types.ts";

const texts: MainTexts<"auto-constrain"> = {
  settings: {
    sketchAutoOnFinish: "Add constraints automatically when finishing",
    sketchAutoOnFinishHelp:
      "On: fitting constraints (for example horizontal, perpendicular) are added when you finish, as an undo step of their own. Off: you add them yourself, for example with “Add constraints automatically”.",
  },
  sketch: {
    autoFinishedOne: "Sketch finished. One constraint added automatically.",
    autoFinishedMany: "Sketch finished. {count} constraints added automatically.",
  },
};

export default texts;
