// German texts of the analysis kind "section"; put into main.analysis of the catalogue (core.ts): its name and sentence in the menu (kind, kindHint), the
// sentence under its properties (hint) and, under its own name, the words of its properties. English has to match this shape exactly
// (en/main/analysis-section.ts is typed against it).
const texts = {
  analysis: {
    kind: { section: "Schnitt" },
    kindHint: { section: "Schneidet die Ansicht an einer Ebene auf und blendet eine Seite aus; am Modell ändert sich nichts" },
    hint: { section: "Die Ansicht ist an der Ebene aufgeschnitten, das Modell bleibt, wie es ist. Es ist immer nur ein Schnitt zu sehen." },
    section: {
      plane: "Ebene",
      freePlane: "Frei gewählt",
      offset: "Abstand",
      flip: "Andere Seite ausblenden",
      showCap: "Schnittflächen schließen",
      area: "Schnittfläche",
      areaTotal: "Zusammen",
      areaPieces: "{name} ({count} Stücke)",
      areaComputing: "Wird berechnet …",
      areaFailed: "Ließ sich nicht berechnen. Das Bild des Schnitts stimmt trotzdem.",
      areaPartly: "Für einen Körper ohne Zahl ließ sich die Fläche nicht berechnen.",
      areaMissed: "Die Ebene trifft keinen Körper.",
      areaNone: "Noch nichts zu schneiden.",
      viewSwitch: "Schnitt in dieser Ansicht",
      viewOff: "Schnitt in dieser Ansicht ausschalten",
      viewOn: "Schnitt in dieser Ansicht einschalten",
    },
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    "analysis-section": typeof texts;
  }
}

export default texts;
