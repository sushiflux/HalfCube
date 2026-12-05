// German problem texts of the step kind chamfer. Put into model.problem of the catalogue (core.ts). English has to match this shape exactly (en/problem/chamfer.ts is typed against it).
const texts = {
  chamfer_failed: "Die Kanten lassen sich mit dem Abstand {distance} nicht fasen, etwa weil er für eine angrenzende Fläche zu groß ist oder weil die Fasen benachbarter Kanten ineinanderlaufen. Wähle einen kleineren Abstand.",
  chamfer_chain_shared:
    "Satz {set} und Satz {otherSet} erreichen dieselbe Kette glatt anschließender Kanten. Eine Fase läuft immer über die ganze Kette, und eine Kette hat einen Satz Werte: lege die Kanten der Kette in einen Satz.",
};

declare module "../../types.ts" {
  interface ProblemMessages {
    chamfer: typeof texts;
  }
}

export default texts;
