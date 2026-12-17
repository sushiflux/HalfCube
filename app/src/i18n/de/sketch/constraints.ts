// German hints of the constraint tools of the group "Abhängigkeiten" (what the hint line asks for at each step of a tool, and why a pick does not
// fit), put into sketch.prompt and sketch.notice of the catalogue (i18n/core.ts, mergeTexts). English has to match this shape exactly
// (en/sketch/constraints.ts is typed against it). The sentences of the five curvature notices say the same as the refusals of the codes of the same
// name (reject.invalidCode.*): a tool does not let the user pick what a script would be refused, and says the same words.
const texts = {
  prompt: {
    coincidentFirst: "Koinzident: einen Punkt wählen (der Ursprung zählt auch), dann einen zweiten Punkt oder eine Kurve.",
    coincidentAfterPoint: "Zweiten Punkt wählen, oder eine Kurve, auf der der Punkt liegen soll.",
    coincidentAfterCurve: "Den Punkt wählen, der auf der Kurve liegen soll.",
    pointOnCurveFirst: "Punkt auf Kurve: einen Punkt und eine Kurve wählen, in beliebiger Reihenfolge.",
    pointOnCurveAfterPoint: "Die Kurve wählen: Linie, Kreis, Bogen, Ellipse, Ellipsenbogen, Spline oder Kegelschnitt.",
    pointOnCurveAfterCurve: "Den Punkt wählen, der auf der Kurve liegen soll.",
    parallelSecond: "Zweite Linie wählen (eine Achse geht auch).",
    perpendicularSecond: "Zweite Linie wählen (eine Achse geht auch).",
    equalFirst: "Gleich: zwei Linien, zwei Kreise oder Bögen, oder zwei Ellipsen wählen.",
    equalSecondLine: "Zweite Linie wählen.",
    equalSecondRound: "Zweiten Kreis oder Bogen wählen.",
    equalSecondEllipse: "Zweite Ellipse oder zweiten Ellipsenbogen wählen.",
    fixFirst: "Fest: einen Punkt oder eine Kurve wählen. Was schon fest ist, wird wieder gelöst.",
    tangentFirst: "Tangential: eine Kurve wählen.",
    tangentSecond: "Zweite Kurve wählen. Eine Linie und ein Kreis, Bogen oder eine Ellipse gehen überall, andere nur an einem gemeinsamen Endpunkt.",
    midpointFirst: "Mittelpunkt: einen Punkt und eine Linie oder einen Bogen wählen.",
    midpointAfterPoint: "Die Linie oder den Bogen wählen, deren Mitte der Punkt sein soll.",
    midpointAfterCurve: "Den Punkt wählen, der die Mitte sein soll.",
    concentricFirst: "Konzentrisch: Kreis, Bogen, Ellipse oder Ellipsenbogen wählen.",
    concentricSecond: "Zweiten Kreis, Bogen, Ellipse oder Ellipsenbogen wählen.",
    collinearFirst: "Kollinear: eine Linie wählen (eine Achse geht auch).",
    collinearSecond: "Zweite Linie wählen (eine Achse geht auch).",
    symmetricFirst: "Symmetrie: einen Punkt oder eine Kurve wählen. Die Spiegellinie kommt zuletzt.",
    symmetricSecondPoint: "Zweiten Punkt wählen.",
    symmetricSecondCurve: "Zweite Kurve gleicher Art wählen.",
    symmetricMirrorPoints: "Spiegellinie wählen: eine Linie, Mittellinie oder Achse, oder einen Punkt als Spiegelpunkt.",
    symmetricMirrorCurves: "Spiegellinie wählen: eine Linie, Mittellinie oder Achse.",
    curvatureFirst: "Krümmung: eine Kurve mit Endpunkt wählen (Linie, Bogen, Ellipsenbogen, Spline oder Kegelschnitt).",
    curvatureSecond: "Die zweite Kurve wählen, die am selben Endpunkt anschließt.",
  },
  notice: {
    fixReleased: "Fixierung gelöst.",
    curvatureReplacesTangent: "Tangential durch Krümmung ersetzt.",
    tangentTwoLines: "Zwei Linien können nicht tangential sein. Sollen sie in einer Flucht weiterlaufen, nimm „Kollinear“.",
    tangentNoJoint: "Diese beiden Kurven sind nur an einem gemeinsamen Endpunkt tangential. Wähle eine zweite Kurve, die dort endet.",
    tangentClosedSpline: "Ein geschlossener Spline hat keine Enden, an denen eine andere Kurve tangential anschließen könnte.",
    tangentEllipse: "Eine Ellipse kann nur zu einer Linie tangential sein.",
    curvatureNoJoint: "Krümmung geht nur zwischen zwei Kurven, die an einem gemeinsamen Endpunkt zusammentreffen.",
    curvatureNoEnds: "Ein Kreis, eine Ellipse und ein geschlossener Spline haben keine Enden; Krümmung braucht einen gemeinsamen Endpunkt.",
    curvatureTwoLines: "Zwei Linien haben keine Krümmung. Sollen sie in einer Flucht weiterlaufen, nimm „Kollinear“.",
    curvatureLineCurved: "Eine Linie hat keine Krümmung, ein Bogen, Ellipsenbogen oder Kegelschnitt dagegen an jeder Stelle. An der Stoßstelle können sie nicht gleich gekrümmt sein.",
    curvatureSelf: "Eine Kurve kann nicht mit sich selbst krümmungsstetig verbunden werden.",
    concentricSameCentre: "Beide haben schon denselben Mittelpunkt.",
  },
};

export default texts;

declare module "../../types.ts" {
  interface SketchMessages {
    constraints: typeof texts;
  }
}
