// English texts of the command "Add constraints automatically" in the sketch (typed against de/sketch/auto-constrain.ts).
import type { SketchTexts } from "../../types.ts";

const texts: SketchTexts<"auto-constrain"> = {
  tools: {
    auto: "Add constraints automatically",
  },
  notice: {
    autoNone: "No matching constraints found.",
    autoSetOne: "One constraint added.",
    autoSetMany: "{count} constraints added.",
    autoCut: "Not all checked, run the command again.",
    autoUnavailable: "This sketch cannot add constraints automatically.",
  },
};

export default texts;
