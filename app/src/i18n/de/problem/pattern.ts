// German problem texts of the pattern step that came with its progression; put into model.problem of the catalogue (core.ts).
// The older pattern texts are in de.ts. English has to match this shape exactly (en/problem/pattern.ts is typed against it).
const texts = {
  pattern_centre_on_axis:
    "Die Mitte dessen, was das Muster kopiert, liegt auf der Achse, so gibt es keine Richtung, in der sich die Kopien von ihr entfernen könnten. Lass die Radien leer oder wähle eine Achse neben den Objekten.",
};

declare module "../../types.ts" {
  interface ProblemMessages {
    pattern: typeof texts;
  }
}

export default texts;
