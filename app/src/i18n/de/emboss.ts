// German texts of the step kind "emboss" (steps.emboss.*): its tool, dialog, hints and the words of a refused preview. English has to match this
// shape exactly (en/emboss.ts is typed against it).

const emboss = {
  title: "Prägen",
  toolLabel: "Prägen",
  toolTip: "Prägen: geschlossene Flächen einer Skizze, auch Text, erhaben auf Flächen eines Körpers setzen oder in sie gravieren",
  dialogLabel: "Prägen",
  close: "Fenster „Prägen“ schließen",
  stepName: "Prägung{n}",
  // A soft hyphen (\u00AD) marks where the name may break in the 78 px column of the row names; it shows only when the word breaks.
  profiles: "Skizzen\u00ADflächen",
  profilesNone: "Keine Fläche gewählt",
  profileChosen: "Fläche {n} · {sketch}",
  profilesTip:
    "Geschlossene Flächen einer Skizze anklicken, auch die Buchstaben eines Texts. Weitere Flächen derselben Skizze fügt ein Klick hinzu; ein Klick auf eine gewählte Fläche nimmt sie wieder heraus.",
  profileLost: "Eine gewählte Fläche gibt es in der Skizze nicht mehr. Wähle die Flächen neu.",
  faces: "Auf Flächen",
  facesNone: "Keine Körperfläche gewählt",
  faceChosen: "Fläche · {body}",
  facesTip:
    "Die Flächen des Körpers anklicken, auf die geprägt wird; alle von einem Körper. Was über ihren Rand hinausragt, wird am Rand abgeschnitten.",
  facesLost: "Eine gewählte Körperfläche gibt es an dieser Stelle der Zeitleiste nicht mehr. Wähle die Flächen neu.",
  facesAmbiguous: "Ein früherer Schritt hat eine gewählte Körperfläche in Stücke zerlegt. Wähle die Flächen neu.",
  facesUnsuitable: "Eine gewählte Körperfläche taugt an dieser Stelle der Zeitleiste nicht zum Prägen. Wähle die Flächen neu.",
  depth: "Tiefe",
  fieldLabel: "{name} (Einheit: {unit})",
  mode: "Art",
  modeEmboss: "Erhaben",
  modeEngrave: "Vertieft",
  direction: "Richtung",
  directionNormal: "Senkrecht zur Skizze",
  directionTip:
    "Ohne Wahl kommen die Flächen senkrecht zur Skizze auf den Körper. Eine Linie der Skizze, eine gerade Kante oder eine Konstruktionsachse anklicken gibt eine andere Richtung.",
  directionLost: "Die gewählte Richtung gibt es an dieser Stelle der Zeitleiste nicht mehr. Wähle eine andere Richtung.",
  directionAmbiguous: "Ein früherer Schritt hat den Bezug der Richtung in Stücke zerlegt. Wähle die Richtung neu.",
  directionInPlane:
    "Die gewählte Richtung liegt in der Ebene der Skizze, so lassen sich die Flächen nicht entlang ihr auf den Körper bringen. Wähle eine Richtung quer zur Skizze.",
  directionUnsuitable: "Der gewählte Bezug taugt nicht als Richtung. Wähle eine Linie der Skizze, eine gerade Kante oder eine Konstruktionsachse.",
  directionWrongKind: "Das ist keine Richtung. Wähle eine Linie der Skizze, eine gerade Kante oder eine Konstruktionsachse.",
  originAxis: "Ursprungsachse",
  hint: "Die Flächen stehen um die Tiefe aus den Körperflächen heraus und folgen ihrer Form.",
  hintEngrave: "Die Flächen werden um die Tiefe in die Körperflächen vertieft und folgen ihrer Form.",
  errorPositive: "{name} muss größer als 0 sein.",
  pickHint: "Wähle die Skizzenflächen und die Körperflächen, auf die geprägt wird",
  pickHintKey: "Esc",
  otherSketch: "Diese Fläche gehört zu einer anderen Skizze. Eine Prägung nimmt Flächen einer Skizze.",
  otherBody: "Diese Fläche gehört zu einem anderen Körper. Eine Prägung wirkt auf Flächen eines Körpers.",
  faceNotNamed: "Diese Fläche hat noch keinen Namen, weil sie zur Vorschau gehört. Warte, bis die Vorschau fertig ist.",
  noBody: "Es gibt noch keinen Körper, auf dessen Flächen sich prägen lässt.",
  invalidNoProfile: "Wähle zuerst die Flächen der Skizze, die geprägt werden.",
  invalidNoFaces: "Wähle zuerst die Körperflächen, auf die geprägt wird.",
  previewFailedTitle: "Vorschau nicht möglich",
  commitFailedTitle: "Prägung nicht übernommen",
  previewFailedLead: "Mit diesen Werten gibt es keine Prägung. Ändere die Tiefe, die Skizzen- oder Körperflächen oder die Richtung.",
  commitFailedLead: "Die Prägung wurde nicht übernommen, das Dokument bleibt unverändert.",
  engineTitle: "Die Engine hat die Vorschau nicht berechnet",
  engineText: "Die Engine ist abgestürzt oder hat nicht geantwortet. Sie wird neu gestartet, die Vorschau kommt danach von selbst zurück. Deine Eingaben bleiben erhalten.",
  invalidTitle: "Diese Prägung ist nicht möglich",
} as const;

export default emboss;

declare module "../types.ts" {
  interface StepMessages {
    emboss: typeof emboss;
  }
}
