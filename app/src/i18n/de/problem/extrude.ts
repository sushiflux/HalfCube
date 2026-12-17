// German problem texts of the step kind extrude. Put into model.problem of the catalogue (core.ts). English has to match this
// shape exactly (en/problem/extrude.ts is typed against it).
const texts = {
  extrude_too_many_touching:
    "{regions} der gewählten Flächen hängen zusammen; eine Extrusion verbindet höchstens {allowed} aneinandergrenzende Flächen. Verteile sie auf mehrere Extrusionen, oder entferne die Linien dazwischen. Flächen, die sich nicht berühren, zählen dabei nicht.",
};

declare module "../../types.ts" {
  interface ProblemMessages {
    extrude: typeof texts;
  }
}

export default texts;
