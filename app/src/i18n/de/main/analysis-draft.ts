// German texts of the analysis kind "draft"; put into main.analysis of the catalogue (core.ts): its name and sentence in the menu (kind, kindHint), the
// sentence under its properties (hint) and, under its own name, the words of its properties and of its colour bar. English has to match this shape exactly
// (en/main/analysis-draft.ts is typed against it).
const texts = {
  analysis: {
    kind: { draft: "Formschräge" },
    kindHint: { draft: "Zeigt, ob sich ein Teil in einer Richtung aus seiner Form ziehen lässt" },
    hint: {
      draft:
        "Zeigt, ob sich das Teil in der Zugrichtung aus seiner Form ziehen lässt. Eine Wand genau in Zugrichtung hat 0° und klemmt leicht; je mehr Schräge sie hat, desto leichter löst sie sich. Ein negativer Winkel heißt: Die Wand hält das Teil in der Form fest.",
    },
    draft: {
      direction: "Zugrichtung",
      minAngle: "Kleinste Schräge",
      enough: "Genug Schräge",
      short: "Zu wenig Schräge",
      against: "Hinterschnitt",
      between: "{from} bis {to}",
      legendLabel: "{name}: Schräge ab {angle} reicht",
      note: "Gefärbt nach dem Winkel jeder Stelle zur Zugrichtung. Der Pfeil zeigt, wohin das Teil herausgezogen wird.",
    },
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    "analysis-draft": typeof texts;
  }
}

export default texts;
