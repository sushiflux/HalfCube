// German texts of the analysis kind "minRadius"; put into main.analysis of the catalogue (core.ts): its name and sentence in the menu (kind, kindHint), the
// sentence under its properties (hint) and, under its own name, the words of its properties and of its colour bar. English has to match this shape exactly
// (en/main/analysis-minRadius.ts is typed against it).
const texts = {
  analysis: {
    kind: { minRadius: "Mindestradius" },
    kindHint: { minRadius: "Zeigt, ob ein Werkzeug oder eine Düse in eine Rundung passt" },
    hint: {
      minRadius:
        "Zeigt, wo eine Rundung so eng ist, dass ein Fräser oder eine Düse nicht hineinpasst: Gefärbt ist, was enger gerundet ist als die Grenze. Den kleinsten Radius liest die Engine an der Fläche selbst, auch zwischen den Netzpunkten.",
    },
    minRadius: {
      side: "Rundung",
      sideBoth: "Beide",
      sideConvex: "Gewölbt",
      sideConcave: "Hohl",
      convexWord: "gewölbt",
      concaveWord: "hohl",
      limit: "Grenze",
      smallest: "Kleinster Radius",
      smallestShort: "Kleinster Radius {radius} ({side})",
      none: "Auf der gewählten Seite gibt es hier keine Rundung.",
      below: "Das ist enger als die Grenze von {limit}.",
      notBelow: "Nichts ist enger als die Grenze von {limit}.",
      exact: "Aus der Fläche berechnet.",
      refined: "Auf der Freiformfläche zwischen den Netzpunkten gesucht und verfeinert.",
      showPlace: "Stelle zeigen",
      tight: "enger",
      wide: "weit genug",
      legendLabel: "{name}: Radien unter {limit} sind gefärbt",
      note: "Gefärbt ist, was enger gerundet ist als die Grenze. Der Ring im Bild liegt am kleinsten Radius.",
    },
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    "analysis-minRadius": typeof texts;
  }
}

export default texts;
