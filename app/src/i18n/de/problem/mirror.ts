// German problem texts of the mirror step; put into model.problem of the catalogue (core.ts). English has to match this shape exactly
// (en/problem/mirror.ts is typed against it).
const texts = {
  mirror_overlap_none: "Das Spiegelbild von „{refs}“ berührt weder den Zielkörper noch ein Spiegelbild davor, das Verbinden bliebe in getrennten Teilen. Lege die Spiegelebene an den Körper oder wähle als Ergebnis neue Körper.",
};

declare module "../../types.ts" {
  interface ProblemMessages {
    mirror: typeof texts;
  }
}

export default texts;
