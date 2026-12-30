// English titles of the commands of the rendered pictures (typed against de/commands/render.ts).
import type { CommandTexts } from "../../types.ts";

const texts: CommandTexts<"render"> = {
  render: {
    start: "Render a picture",
    cancel: "Stop rendering",
    setLight: "Change the light of pictures",
    loadLight: "Load your own light",
    removeLight: "Remove your own light",
    setGround: "Change the ground of pictures",
    setCamera: "Change shape and lens",
    image: {
      list: "List the rendered pictures",
      delete: "Delete a rendered picture",
    },
  },
};

export default texts;
