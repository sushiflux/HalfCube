// German texts of the step kind "offsetFace" (steps.offsetFace.*): its tool, dialog, hints and the words of a refused preview. English has to match
// this shape exactly (en/offsetFace.ts is typed against it).

const offsetFace = {
  title: "Fläche versetzen",
  // A step written by "Drücken/Ziehen" (OffsetFaceFeature.tool) keeps that name when it is opened in this dialog.
  titlePressPull: "Drücken/Ziehen",
  toolLabel: "Fläche versetzen",
  toolTip: "Fläche versetzen: Flächen eines Körpers entlang ihrer Normalen verschieben",
  close: "Fenster „{title}“ schließen",
  stepName: "Fläche versetzen{n}",
  faces: "Flächen",
  facesNone: "Keine Fläche gewählt",
  facesTip: "Weitere Flächen desselben Körpers anklicken fügt sie hinzu; ein Klick auf eine gewählte Fläche nimmt sie wieder heraus. Alle gewählten Flächen wandern um denselben Abstand.",
  faceChosen: "Fläche · {body}",
  facesLost: "Eine gewählte Fläche gibt es am Körper an dieser Stelle der Zeitleiste nicht mehr. Wähle die Flächen neu.",
  facesAmbiguous: "Ein früherer Schritt hat eine gewählte Fläche in Stücke zerlegt. Wähle die Flächen neu.",
  facesUnsuitable: "Eine gewählte Fläche lässt sich an dieser Stelle der Zeitleiste nicht versetzen. Wähle die Flächen neu.",
  noBody: "Es gibt noch keinen Körper, dessen Flächen sich versetzen lassen.",
  distance: "Abstand",
  fieldLabel: "{name} (Einheit: {unit})",
  distanceTip: "Ein positiver Abstand schiebt die Flächen aus dem Körper heraus, ein negativer in ihn hinein. Die Nachbarflächen wachsen oder schrumpfen mit.",
  errorZero: "Ein Abstand von 0 verschiebt nichts. Gib einen Abstand ein, der nicht 0 ist.",
  pickHint: "Wähle die Flächen, die du versetzen willst",
  pickHintKey: "Esc",
  otherBody: "Diese Fläche gehört zu einem anderen Körper. Versetzt werden Flächen eines Körpers.",
  faceNotNamed: "Diese Fläche hat noch keinen Namen, weil sie zur Vorschau gehört. Warte, bis die Vorschau fertig ist.",
  invalidNoFaces: "Wähle zuerst die Flächen, die du versetzen willst.",
  invalidDocument: "Diese Auswahl lässt sich so nicht versetzen. Wähle die Flächen eines Körpers neu.",
  previewFailedTitle: "Vorschau nicht möglich",
  commitFailedTitle: "Versetzen nicht übernommen",
  previewFailedLead: "Mit diesen Werten lässt sich der Körper nicht ändern. Ändere den Abstand oder die Flächen.",
  commitFailedLead: "Das Versetzen wurde nicht übernommen, das Dokument bleibt unverändert.",
  engineTitle: "Die Engine hat die Vorschau nicht berechnet",
  engineText: "Die Engine ist abgestürzt oder hat nicht geantwortet. Sie wird neu gestartet, die Vorschau kommt danach von selbst zurück. Deine Eingaben bleiben erhalten.",
  invalidTitle: "Dieses Versetzen ist nicht möglich",
} as const;

export default offsetFace;

declare module "../types.ts" {
  interface StepMessages {
    offsetFace: typeof offsetFace;
  }
}
