// German texts of the offset tool: its name, its prompts, the label of its field and the words of a refused offset. They are put into sketch.* of the
// catalogue (i18n/core.ts, mergeSketchTexts). English has to match this shape exactly (en/sketch/modify-offset.ts is typed against it).
const texts = {
  tools: {
    offset: "Versatz",
  },
  prompt: {
    offsetPick: "Versatz: Kurve anklicken. „Ganze Kette“ versetzt alles Verbundene mit, Umschalt kehrt das um.",
    offsetDistance: "Zeiger auf die Seite des Versatzes bewegen, Abstand tippen (Start 10 mm), mit Enter oder Klick bestätigen.",
    offsetApprox:
      "Die Kette enthält eine Ellipse, einen Spline oder einen Kegelschnitt: Der Versatz wird eine feste Näherung und ist nicht mit der Quelle verknüpft. Ein Spline mit Ecke oder ein sehr langer Spline lässt sich nicht versetzen.",
  },
  offset: {
    chain: "Ganze Kette",
  },
  typed: {
    offsetDistance: "Abstand",
  },
  reject: {
    offsetTitle: "Versatz nicht übernommen",
    offsetLead: "Der Versatz wurde nicht übernommen, die Skizze bleibt unverändert.",
  },
};

export default texts;

declare module "../../types.ts" {
  interface SketchMessages {
    "modify-offset": typeof texts;
  }
}
