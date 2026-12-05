// German texts that the four primitive step kinds (box, cylinder, sphere, torus) share (steps.primitive.*): the dialog, the plane choice and
// the words of a refused preview. The tool, window name and default name of each kind are in its own file (de/box.ts and so on).
// English has to match this shape exactly (en/primitive.ts is typed against it).

const primitive = {
  plane: "Ebene",
  planeNone: "Keine Ebene gewählt",
  planeTip: "Eine andere Ebene, Konstruktionsebene oder ebene Fläche in der Ansicht anklicken wechselt die Ebene.",
  notAPlane: "Das ist keine Ebene. Wähle eine Ursprungsebene, eine Konstruktionsebene oder eine ebene Fläche.",
  planeLost: "Die gewählte Fläche gibt es nicht mehr. Wähle die Ebene neu.",
  planeAmbiguous: "Ein früherer Schritt hat die gewählte Fläche in Stücke zerlegt. Wähle die Ebene neu.",
  planeNotPlanar:
    "Die gewählte Fläche ist an dieser Stelle der Zeitleiste nicht eben, so lässt sich der Grundkörper nicht darauf aufstellen. Wähle eine ebene Fläche, eine Konstruktionsebene oder eine Ursprungsebene.",
  faceChosen: "Fläche · {body}",
  pickHint: "Wähle die Ebene, Konstruktionsebene oder ebene Fläche, auf der der Körper stehen soll",
  pickHintKey: "Esc",
  faceNotPlanar: "Diese Fläche ist nicht eben. Ein Grundkörper lässt sich nur auf einer ebenen Fläche aufstellen.",
  faceNotBefore: "Diese Fläche gehört zu einem Körper, den dieser oder ein späterer Schritt erst herstellt. Wähle eine Fläche eines Körpers aus einem früheren Schritt.",
  centerX: "Mitte X",
  centerY: "Mitte Y",
  fieldLabel: "{name} (Einheit: {unit})",
  width: "Breite",
  depth: "Tiefe",
  height: "Höhe",
  thickness: "Gesamthöhe",
  diameter: "Durchmesser",
  // Soft hyphens (\u00AD) mark where a long name may break in the 78 px column of the row names; they show only when the word breaks.
  majorDiameter: "Ring\u00ADdurchmesser",
  minorDiameter: "Röhren\u00ADdurchmesser",
  heightMode: "Richtung",
  oneSide: "Eine Seite",
  symmetric: "Symmetrisch",
  hint: "Der Körper steht auf der Ebene; die Mitte zählt in den Koordinaten der Ebene.",
  hintHeight: "Der Körper steht auf der Ebene. Eine negative Höhe geht entgegen der Ebenennormalen.",
  hintSymmetric: "Die Gesamthöhe geht je zur Hälfte auf beide Seiten der Ebene.",
  errorZero: "{name} darf nicht 0 sein.",
  errorPositive: "{name} muss größer als 0 sein.",
  tubeTooWide: "Der Röhrendurchmesser muss kleiner sein als der Ringdurchmesser, sonst bleibt kein Loch im Ring.",
  invalidNoPlane: "Wähle zuerst die Ebene, Konstruktionsebene oder ebene Fläche, auf der der Körper stehen soll.",
  invalidNoTarget: "Wähle den Körper, auf den das wirkt.",
  invalidInUse: "Der Körper „{body}“ wird von {steps} gebraucht. Dieser Schritt kann ihn nicht mehr herstellen.",
  newBodyTip: "Der Grundkörper wird ein eigener, neuer Körper.",
  joinTip: "Der Grundkörper wird mit einem Körper verbunden.",
  cutTip: "Der Grundkörper wird von den gewählten Körpern abgezogen.",
  intersectTip: "Von den gewählten Körpern bleibt nur, was im Grundkörper liegt.",
  previewFailedTitle: "Vorschau nicht möglich",
  commitFailedTitle: "Körper nicht übernommen",
  previewFailedLead: "Mit diesen Werten gibt es keinen Körper. Ändere die Werte oder wähle eine andere Ebene.",
  commitFailedLead: "Der Körper wurde nicht übernommen, das Dokument bleibt unverändert.",
  engineTitle: "Die Engine hat die Vorschau nicht berechnet",
  engineText: "Die Engine ist abgestürzt oder hat nicht geantwortet. Sie wird neu gestartet, die Vorschau kommt danach von selbst zurück. Deine Eingaben bleiben erhalten.",
  invalidTitle: "Dieser Körper ist nicht möglich",
} as const;

export default primitive;

declare module "../types.ts" {
  interface StepMessages {
    primitive: typeof primitive;
  }
}
