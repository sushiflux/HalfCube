// German texts of the step kind "splitSilhouette" (steps.splitSilhouette.*): its tool, dialog, hints and the words of a refused preview. English has
// to match this shape exactly (en/splitSilhouette.ts is typed against it).

const splitSilhouette = {
  title: "Silhouette teilen",
  toolLabel: "Silhouette teilen",
  toolTip: "Silhouette teilen: Flächen entlang ihrer Umrisslinie teilen, wie sie aus einer Richtung zu sehen ist",
  dialogLabel: "Silhouette teilen",
  close: "Fenster „Silhouette teilen“ schließen",
  stepName: "Silhouette teilen{n}",
  noBody: "Es gibt noch keinen Körper, dessen Flächen sich teilen lassen.",
  scope: "Teilen",
  scopeFaces: "Gewählte Flächen",
  scopeBody: "Ganzer Körper",
  scopeFacesTip: "Nur die gewählten Flächen werden entlang ihrer Umrisslinie geteilt.",
  scopeBodyTip: "Jede Fläche des Körpers, auf der aus dieser Richtung eine Umrisslinie liegt, wird geteilt.",
  faces: "Flächen",
  facesNone: "Keine Fläche gewählt",
  faceChosen: "Fläche · {body}",
  facesTip: "Die Flächen, die entlang ihrer Umrisslinie geteilt werden, alle von einem Körper. Weitere Flächen anklicken fügt sie hinzu; ein Klick auf eine gewählte Fläche nimmt sie wieder heraus.",
  facesLost: "Eine gewählte Fläche ist an dieser Stelle der Zeitleiste nicht mehr da. Wähle die Flächen neu.",
  facesAmbiguous: "Ein früherer Schritt hat eine gewählte Fläche in Stücke zerlegt. Wähle die Flächen neu.",
  faceOtherBody: "Diese Fläche gehört zu einem anderen Körper. Silhouette teilen nimmt Flächen eines Körpers.",
  faceUnknown: "Diese Fläche lässt sich gerade nicht benennen. Warte, bis die Vorschau fertig ist, und klicke sie noch einmal an.",
  body: "Körper",
  bodyNone: "Kein Körper gewählt",
  bodyTip: "Der Körper, dessen Flächen entlang ihrer Umrisslinie geteilt werden.",
  bodyLost: "Ein früherer Schritt, auf dem der gewählte Körper beruht, hat nicht funktioniert. Behebe zuerst diesen Schritt oder wähle neu.",
  bodyNotBefore: "Dieser Körper entsteht erst nach diesem Schritt. Silhouette teilen nimmt Körper, die ein Schritt davor herstellt.",
  bodyWrongKind: "Wähle eine Fläche oder einen Körper; geteilt werden die Flächen des ganzen Körpers.",
  direction: "Blickrichtung",
  directionNone: "Keine Richtung gewählt",
  directionTip: "Die Richtung, aus der der Umriss gesehen wird: eine Ebene (ihre Normale), eine Achse, eine gerade Kante oder eine Skizzenlinie. Geteilt wird genau dort, wo die Fläche quer zu dieser Richtung kippt.",
  directionLost: "Die gewählte Richtung ist an dieser Stelle der Zeitleiste nicht mehr da. Wähle sie neu.",
  directionAmbiguous: "Ein früherer Schritt hat die Fläche der Richtung in Stücke zerlegt. Wähle die Richtung neu.",
  directionUnsuitable: "Die gewählte Richtung taugt an dieser Stelle der Zeitleiste nicht. Wähle eine Ebene, eine Achse, eine gerade Kante oder eine Skizzenlinie.",
  directionWrongKind: "Als Richtung taugen eine Ebene, eine ebene Fläche, eine Achse, eine runde Fläche (ihre Achse), eine gerade Kante oder eine Skizzenlinie.",
  hint: "Geteilt wird entlang der Linie, auf der die Fläche aus dieser Richtung gesehen ihren Umriss hat.",
  hintEmpty: "Wähle die Flächen oder den Körper und die Blickrichtung.",
  pickHintFaces: "Wähle die Flächen, die du entlang ihres Umrisses teilen willst",
  pickHintBody: "Wähle den Körper, dessen Flächen du teilen willst",
  pickHintDirection: "Wähle die Blickrichtung",
  pickHintKey: "Esc",
  invalidDocument: "Mit diesen Angaben lässt sich der Schritt nicht anlegen. Wähle die Flächen und die Richtung neu.",
  previewFailedTitle: "Vorschau nicht möglich",
  commitFailedTitle: "Teilen nicht übernommen",
  previewFailedLead: "Aus dieser Richtung gibt es keine Teilung. Wähle eine andere Richtung oder andere Flächen.",
  commitFailedLead: "Das Teilen wurde nicht übernommen, das Dokument bleibt unverändert.",
  engineTitle: "Die Engine hat die Vorschau nicht berechnet",
  engineText: "Die Engine ist abgestürzt oder hat nicht geantwortet. Sie wird neu gestartet, die Vorschau kommt danach von selbst zurück. Deine Eingaben bleiben erhalten.",
  invalidTitle: "Dieses Teilen ist nicht möglich",
} as const;

export default splitSilhouette;

declare module "../types.ts" {
  interface StepMessages {
    splitSilhouette: typeof splitSilhouette;
  }
}
