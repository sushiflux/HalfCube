// German texts of the step kind "constructionAxis" (steps.constructionAxis.*): its tools, its dialog, its hints and refusals. English has to
// match this shape exactly (en/constructionAxis.ts is typed against it).

const constructionAxis = {
  title: "Konstruktionsachse",
  defaultName: "Achse{n}",
  toolFaceAxis: "Achse durch Zylinder/Kegel",
  toolFaceAxisTip: "Die Drehachse einer runden Körperfläche",
  toolEdge: "Achse durch Kante",
  toolEdgeTip: "Die Gerade einer geraden Körperkante",
  toolTwoPoints: "Achse durch zwei Punkte",
  toolTwoPointsTip: "Eine Gerade durch zwei Ecken, Konstruktionspunkte oder den Ursprung, vom ersten zum zweiten Punkt gerichtet",
  close: "Fenster „{title}“ schließen",
  face: "Fläche",
  edge: "Kante",
  noFace: "Keine Fläche gewählt",
  noEdge: "Keine Kante gewählt",
  point1: "Erster Punkt",
  point2: "Zweiter Punkt",
  noPoint: "Kein Punkt gewählt",
  pointTip: "Eine Ecke oder einen Konstruktionspunkt in der Ansicht anklicken. Sind beide Punkte gewählt, ersetzt der nächste Klick den zweiten.",
  originPoint: "Ursprungspunkt",
  faceTip: "Eine andere runde Fläche in der Ansicht anklicken wechselt sie.",
  edgeTip: "Eine andere gerade Kante in der Ansicht anklicken wechselt sie.",
  hintFaceAxis: "Klicke eine runde Fläche an, etwa einen Zylinder oder Kegel.",
  hintEdge: "Klicke eine gerade Kante an.",
  hintTwoPoints: "Klicke zwei Ecken oder Konstruktionspunkte an, oder nimm den Ursprung. Die Achse zeigt vom ersten zum zweiten Punkt.",
  ready: "Die Achse ist berechnet. Mit OK legst du sie an.",
  pending: "Die Achse wird berechnet …",
  notBefore: "Die gewählte Fläche oder Kante entsteht erst in diesem oder einem späteren Schritt. Wähle eine aus einem früheren Schritt.",
  faceNotRound: "Diese Fläche ist nicht rund um eine Achse. Wähle einen Zylinder, Kegel oder Torus.",
  edgeNotStraight: "Diese Kante ist nicht gerade. Nur eine gerade Kante kann Achse sein.",
  wrongKind: "Das lässt sich für diese Achse nicht als Bezug wählen.",
  notAPoint: "Das ist kein Punkt. Wähle eine Ecke eines Körpers oder einen Konstruktionspunkt.",
  noBody: "Es gibt noch keinen Körper, dessen Fläche, Kante oder Ecke eine Achse geben könnte.",
  failedTitle: "Achse nicht angelegt",
  failedEditTitle: "Achse nicht geändert",
  warnedTitle: "Achse mit Hinweis gebaut",
  engineText: "Die Engine hat nicht geantwortet. Deine Eingaben bleiben erhalten, die Vorschau kommt nach dem Neustart von selbst.",
  // ---- Block 6: the axes normal to a face and through two planes
  toolNormalToFace: "Achse lotrecht zur Fläche",
  toolNormalToFaceTip: "Eine Gerade, die an der Stelle einer Fläche, die einem gewählten Punkt am nächsten liegt, senkrecht auf ihr steht und aus dem Körper zeigt",
  toolTwoPlanes: "Achse durch zwei Ebenen",
  toolTwoPlanesTip: "Die Schnittgerade zweier Ebenen oder ebener Flächen, gerichtet nach der Reihenfolge der beiden",
  faceAnyTip: "Eine andere Fläche in der Ansicht anklicken wechselt sie.",
  point: "Punkt",
  pointOneTip: "Eine Ecke, einen Konstruktionspunkt, einen Skizzenpunkt oder einen Kreis in der Ansicht anklicken. Ein weiterer Klick ersetzt den Punkt.",
  plane1: "Erste Ebene",
  plane2: "Zweite Ebene",
  noPlane: "Keine Ebene gewählt",
  planeTip: "Eine Ebene oder ebene Fläche in der Ansicht anklicken. Sind beide Ebenen gewählt, ersetzt der nächste Klick die zweite.",
  hintNormalToFace: "Klicke eine Körperfläche an und einen Punkt. Die Achse steht an der Stelle der Fläche, die dem Punkt am nächsten liegt, senkrecht auf ihr und zeigt aus dem Körper heraus. Ein Punkt auf der Achse einer runden Fläche hat keine solche Stelle.",
  hintTwoPlanes: "Klicke zwei Ebenen oder ebene Flächen an, die sich schneiden. Parallele Ebenen haben keine Schnittgerade.",
} as const;

export default constructionAxis;

declare module "../types.ts" {
  interface StepMessages {
    constructionAxis: typeof constructionAxis;
  }
}
