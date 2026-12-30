// English titles of the commands of the rendered films (typed against de/commands/film.ts).
import type { CommandTexts } from "../../types.ts";

const texts: CommandTexts<"film"> = {
  film: {
    start: "Render a film",
    pause: "Pause the film",
    resume: "Resume the film",
  },
};

export default texts;
