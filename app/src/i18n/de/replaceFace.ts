// German texts of the step kind "replaceFace" (steps.replaceFace.*): its tool, dialog, hints and the words of a refused preview. English has to match
// this shape exactly (en/replaceFace.ts is typed against it).

const replaceFace = {
  title: "Fläche ersetzen",
  toolLabel: "Fläche ersetzen",
  toolTip: "Fläche ersetzen: ebene Flächen eines Körpers durch eine Zielfläche ersetzen",
  close: "Fenster „{title}“ schließen",
  stepName: "Fläche ersetzen{n}",
  faces: "Flächen",
  facesNone: "Keine Fläche gewählt",
  facesTip: "Ebene Flächen eines Körpers. Weitere Flächen desselben Körpers anklicken fügt sie hinzu; ein Klick auf eine gewählte Fläche nimmt sie wieder heraus.",
  faceChosen: "Fläche · {body}",
  facesLost: "Eine gewählte Fläche gibt es am Körper an dieser Stelle der Zeitleiste nicht mehr. Wähle die Flächen neu.",
  facesAmbiguous: "Ein früherer Schritt hat eine gewählte Fläche in Stücke zerlegt. Wähle die Flächen neu.",
  facesUnsuitable: "Eine gewählte Fläche lässt sich an dieser Stelle der Zeitleiste nicht ersetzen. Wähle die Flächen neu.",
  target: "Zielfläche",
  targetNone: "Keine Zielfläche gewählt",
  targetTip: "Die Fläche, bis zu der der Körper reicht: eine Fläche eines Körpers (auch gewölbt), eine Ursprungsebene oder eine Konstruktionsebene.",
  targetLost: "Die Zielfläche gibt es an dieser Stelle der Zeitleiste nicht mehr. Wähle die Zielfläche neu.",
  targetAmbiguous: "Ein früherer Schritt hat die Zielfläche in Stücke zerlegt. Wähle die Zielfläche neu.",
  targetUnsuitable: "Die Zielfläche lässt sich an dieser Stelle der Zeitleiste nicht verwenden. Wähle die Zielfläche neu.",
  targetWrongKind: "Als Zielfläche taugen eine Fläche eines Körpers, eine Ursprungsebene oder eine Konstruktionsebene.",
  hint: "Entlang der Flächennormalen reicht der Körper bis zur Zielfläche: Er wächst bis zu ihr oder wird bis zu ihr gekürzt. Die Nachbarflächen laufen gerade weiter.",
  noBody: "Es gibt noch keinen Körper, dessen Flächen sich ersetzen lassen.",
  pickHintFaces: "Wähle die ebenen Flächen, die du ersetzen willst",
  pickHintTarget: "Wähle die Zielfläche",
  pickHintKey: "Esc",
  otherBody: "Diese Fläche gehört zu einem anderen Körper. Ersetzt werden Flächen eines Körpers.",
  faceNotNamed: "Diese Fläche hat noch keinen Namen, weil sie zur Vorschau gehört. Warte, bis die Vorschau fertig ist.",
  invalidNoFaces: "Wähle zuerst die Flächen, die du ersetzen willst.",
  invalidNoTarget: "Wähle zuerst die Zielfläche.",
  invalidDocument: "Diese Auswahl lässt sich so nicht ersetzen. Wähle die Flächen eines Körpers neu.",
  previewFailedTitle: "Vorschau nicht möglich",
  commitFailedTitle: "Ersetzen nicht übernommen",
  previewFailedLead: "Mit dieser Auswahl lässt sich der Körper nicht ändern. Wähle andere Flächen oder eine andere Zielfläche.",
  commitFailedLead: "Das Ersetzen wurde nicht übernommen, das Dokument bleibt unverändert.",
  engineTitle: "Die Engine hat die Vorschau nicht berechnet",
  engineText: "Die Engine ist abgestürzt oder hat nicht geantwortet. Sie wird neu gestartet, die Vorschau kommt danach von selbst zurück. Deine Auswahl bleibt erhalten.",
  invalidTitle: "Dieses Ersetzen ist nicht möglich",
} as const;

export default replaceFace;

declare module "../types.ts" {
  interface StepMessages {
    replaceFace: typeof replaceFace;
  }
}
