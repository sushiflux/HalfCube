// German texts of the step kind "thicken" (steps.thicken.*): its tool, dialog, hints and the words of a refused preview. English has to match this
// shape exactly (en/thicken.ts is typed against it).

const thicken = {
  title: "Verdicken",
  toolLabel: "Verdicken",
  toolTip: "Verdicken: Flächen eines Körpers zu einem Körper mit Dicke machen",
  dialogLabel: "Verdicken",
  close: "Fenster „Verdicken“ schließen",
  stepName: "Verdicken{n}",
  faces: "Flächen",
  facesNone: "Keine Fläche gewählt",
  facesTip: "Weitere Flächen desselben Körpers anklicken fügt sie hinzu; ein Klick auf eine gewählte Fläche nimmt sie wieder heraus. Flächen, die sich nicht berühren, ergeben getrennte Körper in einem Schritt.",
  faceChosen: "Fläche · {body}",
  facesLost: "Eine gewählte Fläche gibt es am Körper an dieser Stelle der Zeitleiste nicht mehr. Wähle die Flächen neu.",
  facesAmbiguous: "Ein früherer Schritt hat eine gewählte Fläche in Stücke zerlegt. Wähle die Flächen neu.",
  facesUnsuitable: "Eine gewählte Fläche lässt sich an dieser Stelle der Zeitleiste nicht aufdicken. Wähle die Flächen neu.",
  noBody: "Es gibt noch keinen Körper, dessen Flächen sich verdicken lassen.",
  thickness: "Dicke",
  thicknessTotal: "Gesamtdicke",
  fieldLabel: "{name} (Einheit: {unit})",
  side: "Seite",
  sideOutside: "Außen",
  sideInside: "Innen",
  sideBoth: "Beidseitig",
  sideOutsideTip: "Die Dicke wächst in Richtung der Flächennormalen, von der Fläche weg nach außen.",
  sideInsideTip: "Die Dicke wächst gegen die Flächennormale, in den Körper hinein.",
  sideBothTip: "Die Dicke geht je zur Hälfte auf beide Seiten der Fläche.",
  errorPositive: "{name} muss größer als 0 sein.",
  errorTooThin: "{name} muss mindestens {min} betragen.",
  pickHint: "Wähle die Flächen, die du verdicken willst",
  pickHintKey: "Esc",
  otherBody: "Diese Fläche gehört zu einem anderen Körper. Ein Verdicken nimmt Flächen eines Körpers.",
  faceNotNamed: "Diese Fläche hat noch keinen Namen, weil sie zur Vorschau gehört. Warte, bis die Vorschau fertig ist.",
  invalidNoFaces: "Wähle zuerst die Flächen, die du verdicken willst.",
  invalidNoTarget: "Wähle den Körper, auf den das wirkt.",
  invalidInUse: "Der Körper „{body}“ wird von {steps} gebraucht. Dieser Schritt kann ihn nicht mehr herstellen.",
  newBodyTip: "Die Verdickung wird ein eigener, neuer Körper.",
  joinTip: "Die Verdickung wird mit einem Körper verbunden.",
  cutTip: "Die Verdickung wird von den gewählten Körpern abgezogen.",
  intersectTip: "Von den gewählten Körpern bleibt nur, was in der Verdickung liegt.",
  previewFailedTitle: "Vorschau nicht möglich",
  commitFailedTitle: "Verdicken nicht übernommen",
  previewFailedLead: "Mit diesen Werten gibt es keinen Körper. Ändere die Dicke, die Seite oder die Flächen.",
  commitFailedLead: "Das Verdicken wurde nicht übernommen, das Dokument bleibt unverändert.",
  engineTitle: "Die Engine hat die Vorschau nicht berechnet",
  engineText: "Die Engine ist abgestürzt oder hat nicht geantwortet. Sie wird neu gestartet, die Vorschau kommt danach von selbst zurück. Deine Eingaben bleiben erhalten.",
  invalidTitle: "Dieses Verdicken ist nicht möglich",
} as const;

export default thicken;

declare module "../types.ts" {
  interface StepMessages {
    thicken: typeof thicken;
  }
}
