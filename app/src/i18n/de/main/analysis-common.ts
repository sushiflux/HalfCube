// German texts the analysis kinds share beyond the first three (zebra, curvature map, curvature comb, whose texts are in de.ts); put into main.analysis of the
// catalogue (core.ts). English has to match this shape exactly (en/main/analysis-common.ts is typed against it).
const texts = {
  analysis: {
    // The headings of the "Analyse" menu.
    group: {
      faces: "Flächen",
      bodies: "Körper",
      curves: "Kurven",
    },
    cutAddedHiding: "{name} angelegt · {hidden} ausgeblendet, denn es ist immer nur ein Schnitt zu sehen",
    cutShownHiding: "{name} eingeblendet · {hidden} ausgeblendet, denn es ist immer nur ein Schnitt zu sehen",
    detail: {
      bodies: "Körper: {count}",
    },
    target: {
      body: "Körper",
      noBodies: "Es gibt noch keinen Körper.",
    },
    pick: {
      bodies: "Körper wählen",
      noPlane: "Das ist keine Ebene. Wähle eine Ursprungsebene, eine Konstruktionsebene oder eine ebene Fläche.",
      noDirection: "Das hat keine Richtung. Wähle eine Achse, eine gerade Kante, eine Skizzenlinie, eine Ebene oder eine ebene Fläche.",
      noMeshFace: "Das ist ein Netzkörper. Diese Analyse braucht exakte Flächen, und ein Netz hat nur Dreiecke.",
      last: "Etwas muss gewählt bleiben. Klicke erst etwas anderes an, dann lässt sich dies abwählen.",
      leastTwo: "Mindestens zwei Körper müssen gewählt bleiben. Klicke erst einen weiteren an, dann lässt sich dieser abwählen.",
      geom: "Wählen",
    },
    hint: {
      pickBodies: "Klicke Körper im Bild an, um sie dem Ziel hinzuzufügen oder daraus zu nehmen. Esc beendet die Wahl.",
      pickPlane: "Klicke eine Ebene oder eine ebene Fläche im Bild an. Esc beendet die Wahl.",
      pickDirection: "Klicke eine Achse, eine gerade Kante, eine Skizzenlinie oder eine ebene Fläche im Bild an. Esc beendet die Wahl.",
      unsupported: "Diese Version von {product} zeigt diese Art von Analyse noch nicht. Der Eintrag bleibt im Dokument erhalten.",
    },
    // What stands in the field of a plane or a direction the current model does not have.
    geomMissing: "fehlt im Modell",
    notWhole: "Keine ganze Zahl: bitte eine Zahl wie 12 eingeben.",
    flip: "Richtung umkehren",
    // The button after a check that was cancelled.
    recompute: "Neu berechnen",
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    "analysis-common": typeof texts;
  }
}

export default texts;
