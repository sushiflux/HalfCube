// English texts of the parts that come from a file; typed against the German file of the same name.
import type { MainTexts } from "../../types.ts";

const texts: MainTexts<"linked"> = {
  linked: {
    content: "“{part}” comes from a file. Change it there or detach it from the file.",
    into: "“{part}” comes from a file. You cannot put anything into it.",
    order: "“{part}” comes from a file. Its steps stay together and in their order.",
    marker: "“{part}” comes from a file. Move the marker before or after it.",
    formula: "“{used}” belongs to “{part}” from a file. Use a parameter of your own.",
    look: "The material belongs to “{part}” from a file. Use one of your own.",
    link: "“{part}” comes from a file. You can only keep or delete it as a whole.",
  },
};

export default texts;
