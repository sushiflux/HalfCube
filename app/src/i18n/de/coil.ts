// German texts of the step kind "coil" (steps.coil.*): its tool, the dialog with its fields, hints and the words of a refused preview.
// English has to match this shape exactly (en/coil.ts is typed against it).

const coil = {
  title: "Spirale",
  toolLabel: "Spirale",
  toolTip: "Spirale: ein Draht, der als Schraubenlinie oder flache Spirale um eine Achse läuft",
  dialogLabel: "Spirale",
  close: "Fenster „Spirale“ schließen",
  defaultName: "Spirale{n}",
  plane: "Ebene",
  planeNone: "Keine Ebene gewählt",
  planeTip: "Eine andere Ebene oder ebene Fläche in der Ansicht anklicken wechselt die Ebene. Die Achse der Spirale steht senkrecht darauf.",
  planeLost: "Die gewählte Fläche gibt es nicht mehr. Wähle die Ebene neu.",
  planeAmbiguous: "Ein früherer Schritt hat die gewählte Fläche in Stücke zerlegt. Wähle die Ebene neu.",
  planeNotPlanar:
    "Die gewählte Fläche ist an dieser Stelle der Zeitleiste nicht eben, so lässt sich die Spirale nicht darauf aufstellen. Wähle eine ebene Fläche, eine Konstruktionsebene oder eine Ursprungsebene.",
  planeUnsuitable:
    "Auf dieser Fläche lässt sich die Spirale nicht aufstellen: Sie gehört zu einer Gewindenut (Flanke, Grund, Anfang oder Ende), und eine einzelne Fläche davon legt keine Ebene fest. Wähle eine ebene Fläche, eine Konstruktionsebene oder eine Ursprungsebene.",
  faceChosen: "Fläche · {body}",
  faceNotPlanar: "Diese Fläche ist nicht eben. Eine Spirale lässt sich nur auf einer ebenen Fläche aufstellen.",
  faceNotBefore: "Diese Fläche gehört zu einem Körper, den dieser oder ein späterer Schritt erst herstellt. Wähle eine Fläche eines Körpers aus einem früheren Schritt.",
  centerX: "Mitte X",
  centerY: "Mitte Y",
  fieldLabel: "{name} (Einheit: {unit})",
  diameter: "Durchmesser",
  type: "Art",
  revolutions: "Windungen",
  height: "Höhe",
  pitch: "Steigung",
  spiralPitch: "Abstand je Windung",
  angle: "Kegelwinkel",
  reversed: "Gegen die Ebenennormale",
  reversedSpiral: "Eine flache Spirale liegt in der Ebene und hat keine Richtung zur Ebenennormalen.",
  angleSpiral: "Eine flache Spirale liegt in der Ebene: Der Kegelwinkel ist 0°.",
  direction: "Richtung",
  section: "Querschnitt",
  sectionSize: "Drahtstärke",
  typeRevolutionsHeight: "Windungen + Höhe",
  typeRevolutionsPitch: "Windungen + Steigung",
  typeHeightPitch: "Höhe + Steigung",
  typeSpiral: "Flache Spirale",
  sectionCircular: "Kreis",
  sectionSquare: "Quadrat",
  sectionTriangleOutside: "Dreieck außen",
  sectionTriangleInside: "Dreieck innen",
  hint: "Der Draht läuft von der Ebene aus um die Achse. Der Durchmesser gilt bis zur Mitte des Drahts.",
  hintSpiral: "Eine flache Spirale liegt in der Ebene und wächst mit jeder Windung nach außen.",
  hintNarrow: "Der Draht darf die Achse nicht erreichen und sich nicht selbst berühren.",
  errorPositive: "{name} muss größer als 0 sein.",
  errorZero: "{name} darf nicht 0 sein.",
  revolutionsLimit: "Eine Spirale hat höchstens {max} Windungen.",
  angleRange: "Der Kegelwinkel muss zwischen −{max}° und {max}° liegen.",
  noTarget: "Wähle den Körper, auf den das wirkt.",
  invalidNoPlane: "Wähle zuerst die Ebene oder ebene Fläche, auf der die Spirale stehen soll.",
  invalidNoTarget: "Wähle den Körper, auf den das wirkt.",
  invalidInUse: "Der Körper „{body}“ wird von {steps} gebraucht. Dieser Schritt kann ihn nicht mehr herstellen.",
  newBodyTip: "Die Spirale wird ein eigener, neuer Körper.",
  joinTip: "Die Spirale wird mit einem Körper verbunden.",
  cutTip: "Die Spirale wird von den gewählten Körpern abgezogen.",
  intersectTip: "Von den gewählten Körpern bleibt nur, was in der Spirale liegt.",
  previewFailedTitle: "Vorschau nicht möglich",
  commitFailedTitle: "Spirale nicht übernommen",
  previewFailedLead: "Mit diesen Werten gibt es keine Spirale. Ändere die Werte oder wähle eine andere Ebene.",
  commitFailedLead: "Die Spirale wurde nicht übernommen, das Dokument bleibt unverändert.",
  engineTitle: "Die Engine hat die Vorschau nicht berechnet",
  engineText: "Die Engine ist abgestürzt oder hat nicht geantwortet. Sie wird neu gestartet, die Vorschau kommt danach von selbst zurück. Deine Eingaben bleiben erhalten.",
  invalidTitle: "Diese Spirale ist nicht möglich",
} as const;

export default coil;

declare module "../types.ts" {
  interface StepMessages {
    coil: typeof coil;
  }
}
