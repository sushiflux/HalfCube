// German texts of the analysis kind "isocurves"; put into main.analysis of the catalogue (core.ts): its name and sentence in the menu (kind, kindHint), the
// sentence under its properties (hint) and, under its own name, the words of its properties. English has to match this shape exactly
// (en/main/analysis-isocurves.ts is typed against it).
const texts = {
  analysis: {
    kind: { isocurves: "Isokurven" },
    kindHint: { isocurves: "Linien in den beiden Richtungen einer Fläche: zeigen, wie gleichmäßig sie verläuft und wo Löcher und Kanten sie begrenzen" },
    hint: {
      isocurves:
        "Die Linien folgen der Fläche in zwei Richtungen, wie ein aufgelegtes Gitter. Rücken sie zusammen oder auseinander, ist die Fläche dort gestaucht oder gedehnt. An Löchern und Kanten enden sie genau.",
    },
    isocurve: {
      count: "Linien je Richtung",
      colours: "Richtungen",
      alongU: "Erste",
      alongV: "Zweite",
      // Lines the geometry kernel could not compute.
      failedOne: "Eine Linie fehlt ganz oder zum Teil, weil sie sich nicht berechnen ließ. Die übrigen stimmen.",
      failedMany: "{count} Linien fehlen ganz oder zum Teil, weil sie sich nicht berechnen ließen. Die übrigen stimmen.",
    },
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    "analysis-isocurves": typeof texts;
  }
}

export default texts;
