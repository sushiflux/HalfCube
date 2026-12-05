// German texts that the two wall step kinds, rib and web, share (steps.wall.*): the dialog, the curve choice and the words of a refused
// preview. The tool, window name and hints of each kind are in its own file (de/rib.ts, de/web.ts).
// English has to match this shape exactly (en/wall.ts is typed against it).

const wall = {
  curves: "Kurven",
  curvesNone: "Keine Kurve gewählt",
  curvesTip: "Offene Kurven von Skizzen oder Kanten von Körpern in der Ansicht anklicken, in beliebiger Reihenfolge. Eine gewählte Kurve noch einmal anklicken nimmt sie wieder heraus.",
  curveChosen: "{sketch} · {curve}",
  pickHint: "Wähle die offenen Kurven oder Kanten, an denen die Wand entlang laufen soll",
  pickHintKey: "Esc",
  curveOtherSketch: "Alle Skizzenkurven müssen aus derselben Skizze sein. Nimm zuerst die gewählten Kurven heraus, wenn du eine andere Skizze nehmen willst.",
  curveClosed: "Diese Kurve oder Kante ist geschlossen. Eine Wand braucht offene Kurven.",
  curveNotUsable: "Das kann keine Wand tragen. Wähle eine Linie, einen Bogen, einen Spline oder einen Kegelschnitt einer Skizze oder eine Kante eines Körpers.",
  curvesLost: "Eine der gewählten Kurven gibt es nicht mehr. Wähle die Kurven neu.",
  noBody: "Es gibt noch keinen Körper, an den die Wand gesetzt werden kann.",
  fieldLabel: "{name} (Einheit: {unit})",
  thickness: "Dicke",
  depth: "Tiefe",
  depthLimit: "Ausdehnung",
  depthLimitText: "Tiefe begrenzen",
  side: "Seite",
  sideSymmetric: "Symmetrisch",
  sideOne: "Eine Seite",
  sideOther: "Andere Seite",
  sideSymmetricTip: "Die Dicke liegt je zur Hälfte auf beiden Seiten.",
  sideOneTipInPlane: "Die Dicke liegt auf der Seite, auf die die Skizzennormale zeigt.",
  sideOtherTipInPlane: "Die Dicke liegt auf der Seite gegen die Skizzennormale.",
  sideOneTipNormal: "Die Dicke liegt links der Kurven, in Laufrichtung der Kurven gesehen.",
  sideOtherTipNormal: "Die Dicke liegt rechts der Kurven, in Laufrichtung der Kurven gesehen.",
  direction: "Richtung",
  directionInPlane: "In der Skizzenebene",
  directionNormal: "Entlang der Normalen",
  hintInPlane: "Die Wand wächst in der Skizzenebene bis zum Körper. Eine Tiefe begrenzt, wie weit sie von den Kurven aus reicht.",
  hintNormal: "Die Wand steht auf den Kurven und wächst entlang der Skizzennormalen bis zum Körper.",
  errorZero: "{name} darf nicht 0 sein.",
  errorPositive: "{name} muss größer als 0 sein.",
  invalidNoCurves: "Wähle zuerst die Kurven, an denen die Wand entlang laufen soll.",
  invalidNoBody: "Wähle den Körper, an den die Wand gesetzt wird.",
  previewFailedTitle: "Vorschau nicht möglich",
  commitFailedTitle: "Wand nicht übernommen",
  previewFailedLead: "Mit diesen Werten gibt es keine Wand. Ändere die Werte, die Kurven oder den Körper.",
  commitFailedLead: "Die Wand wurde nicht übernommen, das Dokument bleibt unverändert.",
  engineTitle: "Die Engine hat die Vorschau nicht berechnet",
  engineText: "Die Engine ist abgestürzt oder hat nicht geantwortet. Sie wird neu gestartet, die Vorschau kommt danach von selbst zurück. Deine Eingaben bleiben erhalten.",
  invalidTitle: "Diese Wand ist nicht möglich",
} as const;

export default wall;

declare module "../types.ts" {
  interface StepMessages {
    wall: typeof wall;
  }
}
