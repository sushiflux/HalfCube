// German texts of the step kind "constructionPlane" (steps.constructionPlane.*): its tools, its dialog, its hints and refusals. English has to
// match this shape exactly (en/constructionPlane.ts is typed against it).

const constructionPlane = {
  title: "Konstruktionsebene",
  defaultName: "Ebene{n}",
  toolOffset: "Ebene versetzt",
  toolOffsetTip: "Ebene versetzt: eine Ebene im Abstand zu einer Ebene oder ebenen Körperfläche",
  toolAngle: "Ebene im Winkel",
  toolAngleTip: "Ebene im Winkel: eine Ebene durch eine Achse, um einen Winkel gegen eine Ebene gedreht",
  toolMidplane: "Mittelebene",
  toolMidplaneTip: "Mittelebene: die Ebene mitten zwischen zwei Ebenen; schneiden sie sich, halbiert sie ihren Winkel",
  toolThreePoints: "Ebene durch drei Punkte",
  toolThreePointsTip: "Ebene durch drei Punkte: die Ebene durch drei Ecken, Konstruktionspunkte oder den Ursprung",
  close: "Fenster „{title}“ schließen",
  plane: "Ebene",
  axis: "Achse",
  originAxis: "Ursprungsachse",
  plane1: "Erste Ebene",
  plane2: "Zweite Ebene",
  noPlane: "Keine Ebene gewählt",
  noAxis: "Keine Achse gewählt",
  point1: "Erster Punkt",
  point2: "Zweiter Punkt",
  point3: "Dritter Punkt",
  noPoint: "Kein Punkt gewählt",
  pointTip: "Eine Ecke oder einen Konstruktionspunkt in der Ansicht anklicken. Sind alle Punkte gewählt, ersetzt der nächste Klick den letzten.",
  originPoint: "Ursprungspunkt",
  planeTip: "Eine andere Ebene oder ebene Fläche in der Ansicht anklicken wechselt sie.",
  axisTip: "Eine andere gerade Kante, Skizzenlinie oder Konstruktionsachse in der Ansicht anklicken wechselt sie.",
  distance: "Abstand",
  distanceLabel: "Abstand (Einheit: {unit})",
  angle: "Winkel",
  angleLabel: "Winkel in Grad",
  hintOffset: "Klicke eine Ebene oder ebene Fläche an. Ein negativer Abstand geht zur anderen Seite.",
  hintAngle: "Klicke eine Achse an (gerade Kante, Skizzenlinie, Konstruktionsachse) und eine Ebene, in der sie liegt.",
  hintMidplane: "Klicke zwei Ebenen oder ebene Flächen an.",
  hintThreePoints: "Klicke drei Ecken oder Konstruktionspunkte an, oder nimm den Ursprung. Die Reihenfolge bestimmt, wohin die Ebene zeigt.",
  ready: "Die Ebene ist berechnet. Mit OK legst du sie an.",
  pending: "Die Ebene wird berechnet …",
  notBefore: "Ein gewählter Bezug entsteht erst in diesem oder einem späteren Schritt. Wähle etwas aus einem früheren Schritt.",
  faceUnsuitable: "Diese Fläche ist weder eben noch rund um eine Achse. Wähle eine ebene Fläche als Ebene.",
  edgeNotStraight: "Diese Kante ist nicht gerade. Nur eine gerade Kante kann Achse sein.",
  wrongKind: "Das lässt sich für diese Ebene nicht als Bezug wählen.",
  notAPoint: "Das ist kein Punkt. Wähle eine Ecke eines Körpers oder einen Konstruktionspunkt.",
  noBody: "Es gibt noch keinen Körper, dessen Ecken Punkte für die Ebene geben könnten.",
  failedTitle: "Ebene nicht angelegt",
  failedEditTitle: "Ebene nicht geändert",
  engineText: "Die Engine hat nicht geantwortet. Deine Eingaben bleiben erhalten, die Vorschau kommt nach dem Neustart von selbst.",
  pickHint: "Klicke in der Ansicht an, worauf die Ebene aufbaut",
} as const;

export default constructionPlane;

declare module "../types.ts" {
  interface StepMessages {
    constructionPlane: typeof constructionPlane;
  }
}
