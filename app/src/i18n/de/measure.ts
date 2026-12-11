// German texts of the command "Messen" (steps.measure.*). English has to match this shape exactly (en/measure.ts is typed against it).
// The tool only reads the model: nothing of what it shows is stored in the document, and it makes no undo step.

const measure = {
  title: "Messen",
  toolTip: "Misst Abstand, Winkel, Länge, Fläche und Volumen; am Modell ändert sich nichts",
  // What the next click does.
  hintFirst: "Wähle, was du messen willst: Fläche, Kante, Ecke, Skizze oder Ursprung. Mit Umschalt wählst du den ganzen Körper.",
  hintSecond: "Wähle ein zweites Objekt für Abstand und Winkel, oder miss das erste für sich.",
  hintDone: "Klicke ein Objekt, um neu zu messen. Rechtsklick löscht die Auswahl.",
  hintKey: "Esc",
  // The palette and the other two looks.
  subtitleNone: "Nichts gewählt",
  subtitleOne: "Ein Objekt",
  subtitleTwo: "Kürzester Abstand",
  firstPicked: "Erstes",
  secondPicked: "Zweites",
  again: "Neu wählen",
  waiting: "Wird gemessen …",
  failed: "Das ließ sich nicht messen: {message}",
  copyHeading: "Messen",
  // What a picked thing is.
  what: {
    body: "Körper {name}",
    face: "Fläche von {name}",
    edge: "Kante von {name}",
    vertex: "Ecke von {name}",
    sketchLine: "Linie in {name}",
    sketchCircle: "Kreis in {name}",
    sketchArc: "Bogen in {name}",
    sketchPoint: "Punkt in {name}",
    originPoint: "Ursprung",
    originAxis: "{axis}-Achse",
    originPlane: "{plane}-Ebene",
    datumPlane: "Konstruktionsebene {name}",
    datumAxis: "Konstruktionsachse {name}",
    datumPoint: "Konstruktionspunkt {name}",
    systemPart: "{name}: {part}",
  },
  part: {
    xy: "Ebene XY",
    xz: "Ebene XZ",
    yz: "Ebene YZ",
    x: "X-Achse",
    y: "Y-Achse",
    z: "Z-Achse",
    origin: "Ursprung",
  },
  // The values.
  row: {
    volume: "Volumen",
    surface: "Oberfläche",
    area: "Fläche",
    boundary: "Randlänge",
    length: "Länge",
    radius: "Radius",
    diameter: "Durchmesser",
    tubeRadius: "Rohrradius",
    semiMajor: "Große Halbachse",
    semiMinor: "Kleine Halbachse",
    circumference: "Umfang",
    arcLength: "Bogenlänge",
    centre: "Mittelpunkt",
    axisPoint: "Punkt auf der Achse",
    position: "Lage",
    direction: "Richtung",
    normal: "Normale",
    distance: "Abstand",
    distanceCentres: "Abstand der Mittelpunkte",
    centreDistance: "Abstand der Mittelpunkte",
    angle: "Winkel",
    supplement: "Ergänzung",
    sharedEdge: "Gemeinsame Kante",
  },
  coordinates: "X {x} · Y {y} · Z {z} {unit}",
  vector: "{x} · {y} · {z}",
  // Plain words for how two things lie to each other.
  note: {
    identical: "Das ist zweimal dasselbe Objekt: der Abstand ist 0, der Winkel ist 0°.",
    touching: "Die Objekte berühren oder schneiden sich: der Abstand ist 0. Ob sich Körper überlappen, zeigt „Überlappung finden“.",
    touchingEdge: "Die Flächen stoßen an einer gemeinsamen Kante zusammen: der Abstand ist 0.",
    parallel: "Die Objekte liegen parallel: der Winkel ist 0°, es gibt keinen Winkel zu zeichnen.",
    rightAngle: "Die Objekte stehen rechtwinklig zueinander.",
    centreOnly: "Kreise und Bögen einer Skizze werden über ihren Mittelpunkt gemessen.",
    lost: "„{what}“ gibt es nach der letzten Änderung nicht mehr.",
    ambiguous: "„{what}“ ist nach der letzten Änderung nicht mehr eindeutig: die Fläche, Kante oder Ecke wurde geteilt.",
    meshPair: "Ein Netzkörper hat keine genaue Form: einen Abstand gibt es dafür nicht. Einzeln lässt er sich messen.",
    kernelFailed: "Der Abstand ließ sich nicht berechnen. Die übrigen Werte stimmen.",
    pairProblem: "Die beiden Objekte ließen sich nicht zusammen messen.",
    dropped: "Eine Auswahl gibt es nach der letzten Änderung nicht mehr; sie ist aus der Messung genommen.",
    notMeasurable: "Das lässt sich nicht messen. Ellipsen, Splines, Kegelschnitte und Text haben keine Maße, die dieses Werkzeug kennt.",
    noLength: "Diese Linie hat keine Länge.",
    gone: "Das gibt es nicht mehr.",
    noFrame: "Diese Skizze liegt nicht im Modell.",
  },
} as const;

export default measure;

declare module "../types.ts" {
  interface StepMessages {
    measure: typeof measure;
  }
}
