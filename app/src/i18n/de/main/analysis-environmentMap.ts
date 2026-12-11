// German texts of the analysis kind "environmentMap"; put into main.analysis of the catalogue (core.ts): its name and sentence in the menu (kind, kindHint), the
// sentence under its properties (hint) and, under its own name, the words of its properties. English has to match this shape exactly
// (en/main/analysis-environmentMap.ts is typed against it).
const texts = {
  analysis: {
    kind: { environmentMap: "Umgebungskarte" },
    kindHint: { environmentMap: "Spiegelt einen Raum auf den Flächen: Dellen und Knicke verziehen das Spiegelbild" },
    hint: {
      environmentMap:
        "Die Flächen spiegeln einen Raum, der im Raum feststeht. Wo das Spiegelbild springt oder sich verzieht, hat die Fläche einen Knick oder eine Delle. Das Bild zeigt Gegenstände statt Streifen und eignet sich für den Gesamteindruck einer Form.",
    },
    envMap: {
      environment: "Umgebung",
      room: "Raum",
      roomNote: "Derselbe Raum wie beim Umgebungslicht der Grafik-Einstellungen",
    },
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    "analysis-environmentMap": typeof texts;
  }
}

export default texts;
