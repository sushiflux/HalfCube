// German texts of the step kind "coordinateSystem" (steps.coordinateSystem.*): its tool, its dialog, its hints and refusals. English has to match
// this shape exactly (en/coordinateSystem.ts is typed against it).

const coordinateSystem = {
  title: "Koordinatensystem",
  defaultName: "Koordinatensystem{n}",
  toolTip: "Ein Ursprung mit drei Achsen und drei Ebenen, auf denen du skizzieren und weiterbauen kannst",
  close: "Fenster „Koordinatensystem“ schließen",
  way: "Festlegen durch",
  wayAxes: "Zwei Achsen",
  wayAxesTip: "Ein Punkt als Ursprung und zwei Achsen als Richtungen",
  wayPoints: "Drei Punkte",
  wayPointsTip: "Ein Punkt als Ursprung, einer auf der X-Achse und einer in der XY-Ebene",
  origin: "Ursprung",
  originTip: "Eine Ecke, ein Kreismittelpunkt, ein Skizzenpunkt, ein Konstruktionspunkt oder der Ursprung des Modells.",
  xAxis: "X-Achse",
  yAxis: "Y-Achse",
  zAxis: "Z-Achse",
  axisTip: "Eine gerade Kante, eine runde Fläche, eine Skizzenlinie oder eine Achse. Nur ihre Richtung zählt, sie muss nicht durch den Ursprung gehen.",
  second: "Zweite Achse",
  secondTip: "Welche Achse du als zweite wählst. Die dritte ergibt sich daraus.",
  direction: "Richtung",
  flip: "{axis} umkehren",
  flipTip: "Dreht die Richtung von {axis} um.",
  xPoint: "Punkt auf X",
  xPointTip: "Die X-Achse läuft vom Ursprung durch diesen Punkt.",
  planePoint: "Punkt in XY",
  planePointTip: "Dieser Punkt legt die XY-Ebene fest und die Seite, auf die Y zeigt.",
  noPoint: "Kein Punkt gewählt",
  noAxis: "Keine Achse gewählt",
  hintOrigin: "Klicke den Punkt an, in dem der Ursprung liegen soll.",
  hintXAxis: "Klicke an, wohin X zeigen soll: eine gerade Kante, eine runde Fläche, eine Skizzenlinie oder eine Achse.",
  hintSecondAxis: "Klicke an, wohin die zweite Achse zeigen soll. Steht sie schräg zu X, wird sie rechtwinklig ausgerichtet; X bleibt genau.",
  hintXPoint: "Klicke einen Punkt an, durch den die X-Achse laufen soll.",
  hintPlanePoint: "Klicke einen Punkt der XY-Ebene an. Y zeigt auf seine Seite.",
  ready: "Das Koordinatensystem ist berechnet. Mit OK übernimmst du es.",
  pending: "Das Koordinatensystem wird berechnet …",
  notBefore: "Ein gewählter Bezug entsteht erst in diesem oder einem späteren Schritt. Wähle etwas aus einem früheren Schritt.",
  referenceLost: "Dieser Bezug ist nicht mehr da. Wähle ihn neu.",
  referenceAmbiguous: "Dieser Bezug ist in mehrere Stücke geteilt. Wähle das gemeinte Stück neu.",
  notAPoint: "Das ist kein Punkt. Wähle eine Ecke, einen Kreismittelpunkt, einen Skizzenpunkt oder einen Konstruktionspunkt.",
  notAnAxis: "Das gibt keine Richtung. Wähle eine gerade Kante, eine runde Fläche, eine Skizzenlinie oder eine Achse.",
  partName: "{system}, {part}",
  partPlaneXy: "XY-Ebene",
  partPlaneXz: "XZ-Ebene",
  partPlaneYz: "YZ-Ebene",
  partAxisX: "X-Achse",
  partAxisY: "Y-Achse",
  partAxisZ: "Z-Achse",
  partOrigin: "Ursprung",
  failedTitle: "Koordinatensystem nicht angelegt",
  failedEditTitle: "Koordinatensystem nicht geändert",
  engineText: "Die Engine hat nicht geantwortet. Deine Eingaben bleiben erhalten, die Vorschau kommt nach dem Neustart von selbst.",
};

declare module "../types.ts" {
  interface StepMessages {
    coordinateSystem: typeof coordinateSystem;
  }
}

export default coordinateSystem;
