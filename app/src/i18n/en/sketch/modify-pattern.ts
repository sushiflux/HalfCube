// English texts of the tool that edits a pattern after it was made (typed against de/sketch/modify-pattern.ts).
import type { SketchTexts } from "../../types.ts";

const texts: SketchTexts<"modify-pattern"> = {
  tools: {
    patternEdit: "Edit pattern",
  },
  prompt: {
    patternEditChoose: "Edit pattern: click an element of the pattern.",
    patternEditValues: "Type values, switch places off or on by clicking their dot; Enter applies, Esc discards.",
  },
  reject: {
    patternEditTitle: "Pattern not changed",
    patternEditLead: "The changed pattern was not applied, the sketch stays as it was.",
  },
};

export default texts;
