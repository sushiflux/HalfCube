// German problem texts of the step kind offsetFace. Put into model.problem of the catalogue (core.ts). English has to match this shape exactly (en/problem/offsetFace.ts is typed against it).
// The refs of these problems are the body and persistent face names, which no text can show by name; the texts therefore say what is wrong
// without listing them (the dialog marks the chosen faces in the view).
const texts = {
  offset_face_failed: "Die Flächen lassen sich nicht um {distance} versetzen. Wähle einen anderen Abstand.",
  offset_face_through: "Bei diesem Abstand liefe eine Fläche bis an eine andere Stelle des Körpers oder durch sie hindurch. Möglich sind höchstens {allowed}.",
  offset_face_tangent: "Eine gewählte Fläche geht glatt in eine Nachbarfläche über, die nicht mitwandert, etwa eine Rundung. Wähle die Nachbarfläche mit oder ändere die Rundung selbst.",
};

declare module "../../types.ts" {
  interface ProblemMessages {
    offsetFace: typeof texts;
  }
}

export default texts;
