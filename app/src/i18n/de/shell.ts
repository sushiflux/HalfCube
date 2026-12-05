// German texts of the step kind "shell" (steps.shell.*): its tool, dialog, hints and the words of a refused preview. English has to match this shape
// exactly (en/shell.ts is typed against it).

const shell = {
  title: "Schale",
  toolLabel: "Schale",
  toolTip: "Schale: einen Körper aushöhlen, an gewählten Flächen offen",
  dialogLabel: "Schale",
  close: "Fenster „Schale“ schließen",
  stepName: "Schale{n}",
  body: "Körper",
  bodyNone: "Kein Körper gewählt",
  bodyTip: "Der Körper, der ausgehöhlt wird. Ohne offene Fläche wird er ein geschlossener Hohlkörper.",
  noBody: "Es gibt noch keinen Körper, der sich aushöhlen lässt.",
  faces: "Offene Flächen",
  facesNone: "Keine Fläche gewählt",
  facesClosed: "Keine: geschlossener Hohlkörper",
  facesTip: "Eine Fläche des Körpers anklicken entfernt sie, dort bleibt die Schale offen. Ein Klick auf eine Innenwand öffnet auch diese, ein Klick auf eine offene Fläche schließt sie wieder.",
  faceChosen: "Offene Fläche",
  facesLost: "Eine offene Fläche gibt es am Körper an dieser Stelle der Zeitleiste nicht mehr. Wähle die offenen Flächen neu.",
  facesAmbiguous: "Ein früherer Schritt hat eine offene Fläche in Stücke zerlegt. Wähle die offenen Flächen neu.",
  facesUnsuitable: "Eine gewählte Fläche lässt sich an dieser Stelle der Zeitleiste nicht öffnen. Wähle die offenen Flächen neu.",
  thickness: "Wandstärke",
  thicknessTotal: "Gesamte Wandstärke",
  fieldLabel: "{name} (Einheit: {unit})",
  side: "Seite",
  sideInside: "Innen",
  sideOutside: "Außen",
  sideBoth: "Beidseitig",
  sideInsideTip: "Die Wand wächst in den Körper hinein, seine Außenseite bleibt, wo sie ist.",
  sideOutsideTip: "Die Wand wächst aus dem Körper heraus, der Hohlraum ist der bisherige Körper.",
  sideBothTip: "Die Wand geht je zur Hälfte nach innen und nach außen.",
  closedTip: "Ohne offene Fläche wird der Körper ein geschlossener Hohlkörper.",
  errorPositive: "{name} muss größer als 0 sein.",
  errorTooThin: "{name} muss mindestens {min} betragen.",
  pickHint: "Wähle die Flächen, an denen die Schale offen sein soll, oder oben den Körper",
  pickHintKey: "Esc",
  otherBody: "Diese Fläche gehört zu einem anderen Körper. Schließe zuerst die offenen Flächen oder wähle oben den Körper.",
  rimNotFace: "Diese Fläche entsteht erst durch die Schale. Wähle eine Fläche des Körpers.",
  faceLater: "Diese Fläche entsteht erst durch einen späteren Schritt. Wähle eine Fläche, die es vor der Schale schon gibt.",
  invalidNoBody: "Wähle zuerst den Körper oder die Flächen, an denen die Schale offen sein soll.",
  previewFailedTitle: "Vorschau nicht möglich",
  commitFailedTitle: "Schale nicht übernommen",
  previewFailedLead: "Mit diesen Werten gibt es keine Schale. Ändere die Wandstärke, die Seite oder die offenen Flächen.",
  commitFailedLead: "Die Schale wurde nicht übernommen, das Dokument bleibt unverändert.",
  engineTitle: "Die Engine hat die Vorschau nicht berechnet",
  engineText: "Die Engine ist abgestürzt oder hat nicht geantwortet. Sie wird neu gestartet, die Vorschau kommt danach von selbst zurück. Deine Eingaben bleiben erhalten.",
  invalidTitle: "Diese Schale ist nicht möglich",
} as const;

export default shell;

declare module "../types.ts" {
  interface StepMessages {
    shell: typeof shell;
  }
}
