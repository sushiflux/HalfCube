// German texts of the step kind "pipe" (steps.pipe.*): its tool, the dialog with its fields, hints and the words of a refused preview.
// English has to match this shape exactly (en/pipe.ts is typed against it).

const pipe = {
  title: "Leitung",
  toolLabel: "Leitung",
  toolTip: "Leitung: ein runder, quadratischer oder dreieckiger Querschnitt entlang eines Pfads, massiv oder hohl",
  dialogLabel: "Leitung",
  close: "Fenster „Leitung“ schließen",
  defaultName: "Leitung{n}",
  path: "Pfad",
  pathNone: "Kein Pfad gewählt",
  pathTip:
    "Kurven der Skizze oder Kanten eines Körpers der Reihe nach anklicken: jede muss an einem Ende an die nächste anschließen. Ein Klick auf ein gewähltes Stück nimmt es wieder heraus. Der Querschnitt sitzt mittig auf dem Anfang des Pfads.",
  pathLost: "Ein Stück des Pfads gibt es an dieser Stelle der Zeitleiste nicht mehr. Wähle den Pfad neu.",
  pathAmbiguous: "Ein früherer Schritt hat eine Kante des Pfads in Stücke zerlegt. Wähle den Pfad neu.",
  pathUnsuitable:
    "Der gewählte Pfad taugt nicht für die Leitung. Seine Stücke müssen eine einzige Kette ohne Lücke und ohne Verzweigung bilden, und der Pfad muss überall eine Richtung haben. Wähle den Pfad neu.",
  pathNotUsable: "Das ist kein Stück eines Pfads. Wähle eine Kurve einer Skizze, eine Kante eines Körpers oder eine 3D-Kurve.",
  pathAfterClosed: "Ein geschlossener Pfad ist schon gewählt. An einen Kreis schließt nichts mehr an; nimm ihn zuerst wieder heraus.",
  pathClosedWithOthers: "Ein geschlossener Pfad (Kreis, Ellipse) steht für sich allein und lässt sich nicht an andere Stücke anschließen.",
  pickHint: "Wähle den Pfad, dem die Leitung folgen soll",
  pickHintKey: "Esc",
  fieldLabel: "{name} (Einheit: {unit})",
  section: "Querschnitt",
  sectionCircular: "Kreis",
  sectionSquare: "Quadrat",
  sectionTriangular: "Dreieck",
  diameter: "Durchmesser",
  side: "Seitenlänge",
  hollowLabel: "Innenraum",
  hollow: "Hohl",
  wall: "Wandstärke",
  hint: "Der Querschnitt wird entlang des Pfads gezogen und folgt ihm um die Ecken. Er sitzt mittig auf dem Pfad.",
  hintHollow: "Die Leitung ist innen hohl und durchgehend offen. Die Wandstärke gilt an allen Seiten.",
  errorPositive: "{name} muss größer als 0 sein.",
  errorZero: "{name} darf nicht 0 sein.",
  wallLimit: "Die Wandstärke muss kleiner als {max} {unit} sein, sonst bleibt innen kein Hohlraum.",
  invalidNoTarget: "Wähle den Körper, auf den das wirkt.",
  invalidNotBefore: "Der Körper „{body}“ wird erst von diesem oder einem späteren Schritt hergestellt. Wähle einen Körper aus einem früheren Schritt.",
  invalidInUse: "Der Körper „{body}“ wird von {steps} gebraucht. Dieser Schritt kann ihn nicht mehr herstellen.",
  newBodyTip: "Die Leitung wird ein eigener, neuer Körper.",
  joinTip: "Die Leitung wird mit einem Körper verbunden.",
  cutTip: "Die Leitung wird von den gewählten Körpern abgezogen.",
  intersectTip: "Von den gewählten Körpern bleibt nur, was in der Leitung liegt.",
  previewFailedTitle: "Vorschau nicht möglich",
  commitFailedTitle: "Leitung nicht übernommen",
  previewFailedLead: "Mit diesen Werten gibt es keine Leitung. Ändere die Werte oder den Pfad.",
  commitFailedLead: "Die Leitung wurde nicht übernommen, das Dokument bleibt unverändert.",
  engineTitle: "Die Engine hat die Vorschau nicht berechnet",
  engineText: "Die Engine ist abgestürzt oder hat nicht geantwortet. Sie wird neu gestartet, die Vorschau kommt danach von selbst zurück. Deine Eingaben bleiben erhalten.",
  invalidTitle: "Diese Leitung ist nicht möglich",
} as const;

export default pipe;

declare module "../types.ts" {
  interface StepMessages {
    pipe: typeof pipe;
  }
}
