// German problem texts of the step kind draft. Put into model.problem of the catalogue (core.ts). English has to match
// this shape exactly (en/problem/draft.ts is typed against it). No face list: a problem of this step names faces by their stored names, which
// no text could show as the user knows them; the dialog marks the faces and says what is wrong.
const texts = {
  draft_failed:
    "Die Formschräge ist mit diesen Werten nicht möglich: Eine geneigte Fläche träfe ihre Nachbarn nicht mehr, die neutrale Ebene liegt parallel zu einer gewählten Fläche oder die Zugrichtung passt nicht zu ihr. Wähle einen kleineren Winkel, eine andere neutrale Ebene oder eine andere Zugrichtung.",
  draft_unsupported:
    "Diese Flächen lassen sich nicht neigen, weil ihre Form das nicht zulässt, etwa eine Freiformfläche oder eine Kugel. Das gilt auch für Flächen, die glatt an eine gewählte anschließen und deshalb mitgeneigt würden. Wähle andere Flächen.",
};

declare module "../../types.ts" {
  interface ProblemMessages {
    draft: typeof texts;
  }
}

export default texts;
