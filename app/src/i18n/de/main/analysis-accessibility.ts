// German texts of the analysis kind "accessibility"; put into main.analysis of the catalogue (core.ts): its name and sentence in the menu (kind, kindHint), the
// sentence under its properties (hint) and, under its own name, the words of its properties and of its colour bar. English has to match this shape exactly
// (en/main/analysis-accessibility.ts is typed against it).
const texts = {
  analysis: {
    kind: { accessibility: "Zugänglichkeit" },
    kindHint: { accessibility: "Zeigt, was ein gerades Werkzeug aus einer Richtung erreichen kann" },
    hint: {
      accessibility:
        "Zeigt, welche Stellen ein gerades Werkzeug, zum Beispiel ein Fräser oder ein Schraubendreher, aus der gewählten Richtung erreichen kann. Gerechnet sind nur gerade Linien, nicht die Dicke des Werkzeugs.",
    },
    access: {
      direction: "Richtung",
      free: "Erreichbar",
      covered: "Verdeckt",
      share: "Anteil der Fläche",
      note: "Aus der gewählten Richtung, nur gerade Linien. Die Dicke des Werkzeugs zählt nicht.",
      legendLabel: "{name}: {free} erreichbar, {covered} verdeckt",
      legendLabelPlain: "{name}: erreichbar und verdeckt",
    },
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    "analysis-accessibility": typeof texts;
  }
}

export default texts;
