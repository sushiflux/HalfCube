// German texts of the analysis kind "meshFaceGroups"; put into main.analysis of the catalogue (core.ts): its name and sentence in the menu (kind, kindHint), the
// sentence under its properties (hint) and, under its own name, the words of its properties. English has to match this shape exactly
// (en/main/analysis-meshFaceGroups.ts is typed against it).
const texts = {
  analysis: {
    kind: { meshFaceGroups: "Netzflächengruppen" },
    kindHint: { meshFaceGroups: "Färbt die Flächen von Netzkörpern, die ein Knick voneinander trennt" },
    hint: { meshFaceGroups: "Dreiecke ohne Knick dazwischen bilden eine Gruppe. Weiche Übergänge trennen nicht. Andere Körper bleiben, wie sie sind." },
    meshFaceGroups: {
      crease: "Knickwinkel",
      list: "Gruppen",
      countOf: "{shown} größte von {n}",
      noMesh: "Es gibt keinen Netzkörper. Füge zuerst mit „Netz einfügen“ eine STL- oder OBJ-Datei ein.",
      noMeshBody: "Das ist kein Netzkörper. Nur Netzkörper haben Flächengruppen.",
    },
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    "analysis-meshFaceGroups": typeof texts;
  }
}

export default texts;
