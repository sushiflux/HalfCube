// German texts of the step kind "constructionPoint" (steps.constructionPoint.*): its tool, its dialog, its hints and refusals. English has to
// match this shape exactly (en/constructionPoint.ts is typed against it).

const constructionPoint = {
  title: "Konstruktionspunkt",
  defaultName: "Punkt{n}",
  toolVertex: "Punkt an Ecke",
  toolVertexTip: "Punkt an Ecke: ein Konstruktionspunkt an der Ecke eines Körpers",
  close: "Fenster „{title}“ schließen",
  vertex: "Ecke",
  noVertex: "Keine Ecke gewählt",
  vertexTip: "Eine andere Ecke in der Ansicht anklicken wechselt sie.",
  hintVertex: "Klicke die Ecke eines Körpers an.",
  ready: "Der Punkt ist berechnet. Mit OK legst du ihn an.",
  pending: "Der Punkt wird berechnet …",
  notBefore: "Die gewählte Ecke entsteht erst in diesem oder einem späteren Schritt. Wähle eine aus einem früheren Schritt.",
  wrongKind: "Das ist keine Ecke. Wähle die Ecke eines Körpers.",
  noBody: "Es gibt noch keinen Körper, dessen Ecke ein Punkt werden könnte.",
  failedTitle: "Punkt nicht angelegt",
  failedEditTitle: "Punkt nicht geändert",
  engineText: "Die Engine hat nicht geantwortet. Deine Eingaben bleiben erhalten, die Vorschau kommt nach dem Neustart von selbst.",
} as const;

export default constructionPoint;

declare module "../types.ts" {
  interface StepMessages {
    constructionPoint: typeof constructionPoint;
  }
}
