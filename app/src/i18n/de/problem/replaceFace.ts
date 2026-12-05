// German problem texts of the step kind replaceFace. Put into model.problem of the catalogue (core.ts). English has to match this shape exactly (en/problem/replaceFace.ts is typed against it).
// The refs of these problems are the body and persistent face names, which no text can show by name; the texts therefore say what is wrong
// without listing them (the dialog marks the chosen faces in the view).
const texts = {
  replace_face_misses:
    "Die Zielfläche liegt nicht überall vor oder hinter den gewählten Flächen, in Richtung ihrer Normalen gesehen, oder sie verläuft entlang dieser Richtung. Der Körper bliebe dort offen. Wähle eine Zielfläche, die die Flächen ganz überdeckt.",
  replace_face_unsupported: "Nur ebene Flächen lassen sich ersetzen. Wähle ebene Flächen.",
};

declare module "../../types.ts" {
  interface ProblemMessages {
    replaceFace: typeof texts;
  }
}

export default texts;
