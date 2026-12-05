// German texts of the step kind "chamfer" (steps.chamfer.*): its tool, dialog, hints and the words of a refused preview. English has to match this
// shape exactly (en/chamfer.ts is typed against it).

const chamfer = {
  title: "Fase",
  toolLabel: "Fase",
  toolTip: "Fase: Kanten eines Körpers abschrägen",
  dialogLabel: "Fase",
  close: "Fenster „Fase“ schließen",
  stepName: "Fase{n}",
  setTitle: "Satz {n}",
  setsLabel: "Sätze von Kanten",
  edges: "Kanten",
  edgesNone: "Keine Kante gewählt",
  edgesTip: "Eine Kante anklicken wählt sie mit allen Kanten, die glatt an sie anschließen: die Fase läuft immer über die ganze Kette. Ein Klick auf eine gewählte Kante oder auf ihre Fase nimmt sie wieder heraus.",
  edgeChosen: "Kante · {body}",
  edgesLost: "Eine gewählte Kante gibt es am Körper an dieser Stelle der Zeitleiste nicht mehr. Wähle die Kanten neu.",
  edgesAmbiguous: "Ein früherer Schritt hat eine gewählte Kante in Stücke zerlegt. Wähle die Kanten neu.",
  edgesUnsuitable: "Eine gewählte Kante lässt sich an dieser Stelle der Zeitleiste nicht fasen. Wähle die Kanten neu.",
  noBody: "Es gibt noch keinen Körper, dessen Kanten sich fasen lassen.",
  kind: "Art",
  kindEqual: "Gleicher Abstand",
  kindTwo: "Zwei Abstände",
  kindAngle: "Abstand und Winkel",
  kindEqualTip: "Der gleiche Abstand von der Kante auf beiden Flächen.",
  kindTwoTip: "Ein Abstand auf der ersten Fläche der Kante, ein anderer auf der zweiten.",
  kindAngleTip: "Ein Abstand auf der ersten Fläche der Kante; die Fasenfläche steht in diesem Winkel zu ihr.",
  distance: "Abstand",
  distance1: "Abstand 1",
  distance2: "Abstand 2",
  angle: "Winkel",
  fieldLabel: "{name} (Einheit: {unit})",
  flip: "Seiten tauschen",
  flipTip: "Die erste Fläche einer Kante bestimmt das Programm nach dem Namen der Fläche; sie bleibt dieselbe, wenn du das Modell davor änderst. Mit diesem Haken misst der erste Abstand auf der anderen Fläche.",
  hintEqual: "Die Fase schneidet auf beiden Flächen den gleichen Abstand von der Kante ab.",
  hintTwo: "Abstand 1 misst auf der ersten Fläche der Kante, Abstand 2 auf der anderen.",
  hintAngle: "Der Abstand misst auf der ersten Fläche der Kante, die Fasenfläche steht im Winkel dazu.",
  errorPositive: "{name} muss größer als 0 sein.",
  errorTooShort: "{name} muss mindestens {min} betragen.",
  errorAngleRange: "{name} muss größer als 0° und kleiner als 90° sein.",
  errorInSet: "Satz {set}: {text}",
  pickHint: "Wähle die Kanten, die du fasen willst",
  pickHintKey: "Esc",
  otherBody: "Diese Kante gehört zu einem anderen Körper. Eine Fase nimmt Kanten eines Körpers.",
  notEdge: "Das ist keine Kante, die sich fasen lässt.",
  madeByStep: "Diese Kante entsteht erst durch die Fase. Wähle eine Kante des Körpers davor.",
  notReady: "Die Kanten werden noch vorbereitet. Gleich geht es weiter.",
  chainNote: "Die Fase läuft über die ganze Kette: {count} Kanten.",
  invalidNoEdges: "Wähle zuerst die Kanten, die du fasen willst.",
  invalidEmptySet: "Satz {set} hat keine Kanten. Wähle seine Kanten oder entferne den Satz.",
  previewFailedTitle: "Vorschau nicht möglich",
  commitFailedTitle: "Fase nicht übernommen",
  previewFailedLead: "Mit diesen Werten gibt es keinen Körper. Ändere die Abstände oder die Kanten.",
  commitFailedLead: "Die Fase wurde nicht übernommen, das Dokument bleibt unverändert.",
  failedInSet: "Betroffen ist Satz {set}.",
  engineTitle: "Die Engine hat die Vorschau nicht berechnet",
  engineText: "Die Engine ist abgestürzt oder hat nicht geantwortet. Sie wird neu gestartet, die Vorschau kommt danach von selbst zurück. Deine Eingaben bleiben erhalten.",
  invalidTitle: "Diese Fase ist nicht möglich",
} as const;

export default chamfer;

declare module "../types.ts" {
  interface StepMessages {
    chamfer: typeof chamfer;
  }
}
