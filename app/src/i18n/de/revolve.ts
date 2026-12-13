// German texts of the step kind "revolve" (steps.revolve.*): its tool, dialog, hints and the words of a refused preview. English has to match
// this shape exactly (en/revolve.ts is typed against it).

const revolve = {
  title: "Drehen",
  toolLabel: "Drehen",
  toolTip: "Drehen: geschlossene Flächen einer Skizze um eine Achse zu einem Körper drehen",
  dialogLabel: "Drehen",
  close: "Fenster „Drehen“ schließen",
  stepName: "Drehung{n}",
  profiles: "Flächen",
  profilesNone: "Keine Fläche gewählt",
  profileChosen: "Fläche {n} · {sketch}",
  profilesTip: "Weitere Flächen derselben Skizze anklicken fügt sie hinzu; ein Klick auf eine gewählte Fläche nimmt sie wieder heraus.",
  profileLost: "Eine gewählte Fläche gibt es in der Skizze nicht mehr. Wähle die Flächen neu.",
  axis: "Achse",
  axisNone: "Keine Achse gewählt",
  axisTip: "Eine Linie der Skizze, eine gerade Kante oder eine Konstruktionsachse in der Ansicht anklicken. Die Achse liegt in der Ebene der Skizze oder verläuft parallel zu ihr.",
  axisLost: "Die gewählte Achse gibt es im Modell nicht mehr. Wähle die Achse neu.",
  axisAmbiguous: "Die gewählte Achse ist im Modell nicht mehr eindeutig. Wähle die Achse neu.",
  axisNotInPlane:
    "Die Achse muss in der Ebene der Flächen liegen oder parallel zu ihr verlaufen. Wähle eine Linie der Skizze oder eine gerade Kante oder Achse in dieser Ebene oder parallel dazu.",
  axisUnsuitable: "Die gewählte Achse taugt nicht als Drehachse. Wähle eine Linie der Skizze, eine gerade Kante oder eine Konstruktionsachse.",
  originAxis: "Ursprungsachse",
  extent: "Drehung",
  extentAngle: "Winkel",
  extentFull: "Voll",
  extentSymmetric: "Symmetrisch",
  extentTwoSides: "Zwei Seiten",
  angle: "Winkel",
  angleTotal: "Gesamtwinkel",
  angle2: "Winkel zurück",
  angleLabel: "{name} (Einheit: Grad)",
  hint: "Die Flächen drehen sich um die Achse. Das Vorzeichen des Winkels gibt die Richtung (Rechte-Hand-Regel um die Achse).",
  hintFull: "Eine volle Drehung um 360°.",
  hintSymmetric: "Der Gesamtwinkel geht je zur Hälfte auf beide Seiten der Skizzenebene.",
  hintTwoSides: "Der Winkel geht in die eine Richtung, der zweite Winkel in die andere; zusammen höchstens 360°.",
  errorZero: "{name} darf nicht 0 sein.",
  errorPositive: "{name} muss größer als 0 sein.",
  errorSum: "Beide Winkel zusammen dürfen höchstens 360° sein.",
  pickHint: "Wähle die Flächen, die sich drehen sollen, und die Achse",
  pickHintKey: "Esc",
  otherSketch: "Diese Fläche gehört zu einer anderen Skizze. Eine Drehung dreht Flächen einer Skizze.",
  axisWrongKind: "Das ist keine Achse. Wähle eine Linie der Skizze, eine gerade Kante oder eine Konstruktionsachse.",
  axisEdgeNotStraight: "Diese Kante ist nicht gerade und kann keine Achse sein.",
  axisFaceUnsuitable: "Diese Fläche hat keine Drehachse. Wähle eine Linie der Skizze, eine gerade Kante oder eine Konstruktionsachse.",
  invalidNoProfile: "Wähle zuerst die Flächen, die sich drehen sollen.",
  invalidNoAxis: "Wähle zuerst die Achse, um die sich die Flächen drehen.",
  invalidNoTarget: "Wähle den Körper, auf den das wirkt.",
  invalidInUse: "Der Körper „{body}“ wird von {steps} gebraucht. Dieser Schritt kann ihn nicht mehr herstellen.",
  newBodyTip: "Die Drehung wird ein eigener, neuer Körper.",
  joinTip: "Die Drehung wird mit einem Körper verbunden.",
  cutTip: "Die Drehung wird von den gewählten Körpern abgezogen.",
  intersectTip: "Von den gewählten Körpern bleibt nur, was in der Drehung liegt.",
  previewFailedTitle: "Vorschau nicht möglich",
  commitFailedTitle: "Drehung nicht übernommen",
  previewFailedLead: "Mit diesen Werten gibt es keinen Körper. Ändere die Werte, die Flächen oder die Achse.",
  commitFailedLead: "Die Drehung wurde nicht übernommen, das Dokument bleibt unverändert.",
  engineTitle: "Die Engine hat die Vorschau nicht berechnet",
  engineText: "Die Engine ist abgestürzt oder hat nicht geantwortet. Sie wird neu gestartet, die Vorschau kommt danach von selbst zurück. Deine Eingaben bleiben erhalten.",
  invalidTitle: "Diese Drehung ist nicht möglich",
} as const;

export default revolve;

declare module "../types.ts" {
  interface StepMessages {
    revolve: typeof revolve;
  }
}
