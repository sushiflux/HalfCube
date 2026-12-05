// German problem texts of the step kind align. Put into model.problem of the catalogue (core.ts). English has to match this shape exactly (en/problem/align.ts is typed against it).
const texts = {
  align_degenerate: "„Von“ und „Nach“ passen nicht zusammen oder ergeben an dieser Stelle der Zeitleiste weder eine Ebene noch eine Achse noch einen Punkt. Wähle zwei gleichartige Bezüge.",
};

declare module "../../types.ts" {
  interface ProblemMessages {
    align: typeof texts;
  }
}

export default texts;
